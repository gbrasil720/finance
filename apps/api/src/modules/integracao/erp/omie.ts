// Omie: JSON-RPC style API, one POST per call with the company's app_key and
// app_secret in the body. Docs: https://app.omie.com.br/api/v1/geral/clientes/,
// https://app.omie.com.br/api/v1/financas/contapagar/ and
// https://app.omie.com.br/api/v1/financas/contareceber/ (pages of up to 100).
// Payments: LancarPagamento/LancarRecebimento with codigo_baixa_integracao
// (string20, "não pode repetir"), undone by CancelarPagamento/
// CancelarRecebimento with the same code.
//
// Phase 2, from the same docs: each conta carries codigo_categoria (empty
// when split; then categorias[]) and distribuicao[] {cCodDep, cDesDep}
// (departamentos = cost centres), in the list itself. ListarCategorias
// (geral/categorias) names the codes. NF-e issued: ListarNF
// (produtos/nfconsultar, nfCadastro[] with compl.nIdNF/cChaveNFe and
// ide.dCan when cancelled) and ObterNfe (produtos/dfedocs, cXmlNfe).
// Received notes (produtos/recebimentonfe) have no XML: left out.
import {
  type Adaptador,
  type Baixa,
  type BaixaEnviada,
  centavos,
  chave,
  dia,
  diaBr,
  ErroErp,
  type Http,
  idNoErp,
  ler,
  MAX_NFE,
  motivo,
  type Pedido,
  type PessoaErp,
  paginar,
  type TituloErp,
} from "./tipos";

export type CredOmie = {
  appKey: string;
  appSecret: string;
  // Omie's code of the conta corrente for payments; empty = the título's own.
  contaCorrente?: string;
};

const BASE = "https://app.omie.com.br/api/v1";

type Pagina = { pagina?: number; total_de_paginas?: number };

type ClienteOmie = {
  codigo_cliente_omie: number;
  razao_social?: string;
  nome_fantasia?: string;
  cnpj_cpf?: string;
  email?: string;
  telefone1_ddd?: string;
  telefone1_numero?: string;
  inativo?: string;
  tags?: { tag?: string }[];
};

type ContaOmie = {
  codigo_lancamento_omie: number;
  codigo_cliente_fornecedor?: number;
  data_vencimento?: string;
  data_emissao?: string;
  valor_documento?: number;
  numero_documento?: string;
  status_titulo?: string;
  observacao?: string;
  codigo_categoria?: string;
  categorias?: { codigo_categoria?: string }[];
  distribuicao?: { cCodDep?: string; cDesDep?: string }[];
};

type NfOmie = {
  compl?: { nIdNF?: number; cChaveNFe?: string };
  ide?: { dCan?: string };
};

// NF-e of the last 90 days each sync; older ones go by XML upload.
const DIAS_NFE = 90;

export function omie(c: CredOmie, http: Http): Adaptador {
  async function chamar<T>(caminho: string, call: string, param: object) {
    const r = await http(`${BASE}/${caminho}/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        call,
        app_key: c.appKey,
        app_secret: c.appSecret,
        param: [param],
      }),
    });
    // Omie answers errors as HTTP 500 with a SOAP-like fault.
    const falha = r.status >= 400 ? r.texto : "";
    if (/Não existem registros/i.test(falha)) return null;
    if (/consumo|bloquead|REDUNDANT/i.test(falha) || r.status === 429) {
      throw new ErroErp(
        "O Omie limitou as consultas desta chave. A próxima tentativa é automática em 30 minutos.",
      );
    }
    if (/app_key|app_secret|chave de acesso/i.test(falha)) {
      throw new ErroErp(
        "O Omie recusou a App Key ou o App Secret. Copie os dois de novo no Portal do Desenvolvedor Omie.",
      );
    }
    try {
      return ler<T>(
        r,
        "Omie",
        (b) =>
          b.faultstring ??
          (b.omie_fail as { description?: string } | undefined)?.description,
      );
    } catch (e) {
      // A 500 carrying Omie's own fault is its documented "no"; a bare 5xx
      // (gateway) proves nothing and stays uncertain.
      if (
        e instanceof ErroErp &&
        e.incerto &&
        /faultstring|omie_fail/.test(falha)
      )
        throw new ErroErp(e.message);
      throw e;
    }
  }

  // Contas come newest-changed first, so a cut at MAX_PAGINAS drops the
  // oldest history, not this week's títulos.
  const listar = <T>(
    caminho: string,
    call: string,
    campo: string,
    truncados: string[],
    extra: object = {},
  ) =>
    paginar<T>(nomeLista[campo] ?? campo, truncados, async (pagina) => {
      // Omie refuses tags a call does not know: the extra filters are each
      // call's own.
      const r = await chamar<Pagina & Record<string, T[]>>(caminho, call, {
        pagina,
        registros_por_pagina: 100,
        ...extra,
      });
      if (!r) return { itens: [], proxima: false };
      return {
        itens: r[campo] ?? [],
        proxima: pagina < (r.total_de_paginas ?? 1),
      };
    });
  const nomeLista: Record<string, string> = {
    clientes_cadastro: "clientes e fornecedores",
    conta_pagar_cadastro: "contas a pagar",
    conta_receber_cadastro: "contas a receber",
    categoria_cadastro: "categorias",
    nfCadastro: "notas fiscais",
  };
  const contas = {
    apenas_importado_api: "N",
    exibir_obs: "S",
    ordenar_por: "DATA_ALTERACAO",
    ordem_descrescente: "S",
  };

  const pessoaDe = (x: ClienteOmie): PessoaErp => {
    const tags = (x.tags ?? []).map((t) => t.tag?.toLowerCase());
    return {
      externoId: `omie:${chave(x.codigo_cliente_omie)}`,
      nome: (x.razao_social || x.nome_fantasia || "").trim(),
      documento: x.cnpj_cpf || undefined,
      email: x.email || undefined,
      telefone:
        [x.telefone1_ddd, x.telefone1_numero].filter(Boolean).join(" ") ||
        undefined,
      cliente: tags.includes("cliente"),
      fornecedor: tags.includes("fornecedor"),
    };
  };

  const tituloDe =
    (natureza: "pagar" | "receber", categorias?: Map<string, string>) =>
    (x: ContaOmie): TituloErp => {
      const st = (x.status_titulo ?? "").toUpperCase();
      // Split across categories or departments: Konto keeps one of each,
      // so a split leaves it empty rather than picking one.
      const cats = x.codigo_categoria
        ? [x.codigo_categoria]
        : (x.categorias ?? []).map((k) => k.codigo_categoria);
      const deps = x.distribuicao ?? [];
      return {
        externoId: `omie:${natureza === "pagar" ? "cp" : "cr"}:${chave(x.codigo_lancamento_omie)}`,
        natureza,
        descricao: (
          x.observacao?.trim() ||
          `${natureza === "pagar" ? "Conta a pagar" : "Conta a receber"} Omie ${x.numero_documento || x.codigo_lancamento_omie}`
        ).slice(0, 200),
        valor: centavos(x.valor_documento),
        vencimento: dia(x.data_vencimento),
        competencia: dia(x.data_emissao) || undefined,
        pessoa: x.codigo_cliente_fornecedor
          ? `omie:${chave(x.codigo_cliente_fornecedor)}`
          : undefined,
        documento: x.numero_documento || undefined,
        categoria:
          cats.length === 1 ? categorias?.get(String(cats[0])) : undefined,
        centroCusto:
          deps.length === 1 ? deps[0]?.cDesDep?.trim() || undefined : undefined,
        // ponytail: PAGTO PARCIAL stays open for the full amount; the
        // remainder is not split out.
        situacao:
          st === "CANCELADO"
            ? "cancelado"
            : ["PAGO", "RECEBIDO", "LIQUIDADO"].includes(st)
              ? "pago"
              : "aberto",
      };
    };

  /**
   * NF-e issued in the last DIAS_NFE days: XML of those Konto lacks,
   * cancelled ones by key.
   */
  async function nfes(pedido: Pedido, truncados: string[], avisos: string[]) {
    const hoje = new Date();
    const de = new Date(hoje.getTime() - DIAS_NFE * 86_400_000);
    const br = (d: Date) => diaBr(d.toISOString().slice(0, 10));
    const lista = await listar<NfOmie>(
      "produtos/nfconsultar",
      "ListarNF",
      "nfCadastro",
      truncados,
      { dEmiInicial: br(de), dEmiFinal: br(hoje), tpNF: "1" },
    );
    const notas: string[] = [];
    const canceladas: string[] = [];
    let falhas = 0;
    let baixadas = 0;
    for (const n of lista) {
      const chave = String(n.compl?.cChaveNFe ?? "");
      if (n.ide?.dCan?.trim()) {
        if (/^\d{44}$/.test(chave)) canceladas.push(chave);
        continue;
      }
      if (!n.compl?.nIdNF || pedido.chaves?.has(chave)) continue;
      if (baixadas++ >= MAX_NFE) continue;
      // One note that fails is skipped, not the sync.
      const r = await chamar<{ cXmlNfe?: string }>(
        "produtos/dfedocs",
        "ObterNfe",
        { nIdNfe: n.compl.nIdNF },
      ).catch(() => {
        falhas++;
        return null;
      });
      const xml = r?.cXmlNfe?.trim();
      if (xml?.startsWith("<")) notas.push(xml);
    }
    if (baixadas > MAX_NFE)
      avisos.push(
        `NF-e lidas: ${MAX_NFE} de ${baixadas}; as demais vêm nas próximas sincronizações`,
      );
    if (falhas)
      avisos.push(`${falhas} NF-e do Omie não lida(s) nesta sincronização`);
    return { notas, canceladas };
  }

  return {
    async testar() {
      await chamar("geral/clientes", "ListarClientes", {
        pagina: 1,
        registros_por_pagina: 1,
        apenas_importado_api: "N",
      });
      return "Conectado ao Omie";
    },

    // One Omie app key per company: the account's company comes first.
    async cnpj() {
      const r = await chamar<{ empresas_cadastro?: { cnpj?: string }[] }>(
        "geral/empresas",
        "ListarEmpresas",
        { pagina: 1, registros_por_pagina: 1, apenas_importado_api: "N" },
      );
      const cnpj = String(r?.empresas_cadastro?.[0]?.cnpj ?? "").replace(
        /\D/g,
        "",
      );
      return cnpj.length === 14 ? cnpj : null;
    },

    async importar(pedido?: Pedido) {
      const truncados: string[] = [];
      const avisos: string[] = [];
      // Optional data: a failure is a warning, never a failed sync.
      const opcional = async <T>(nome: string, fn: () => Promise<T>) => {
        try {
          return await fn();
        } catch (e) {
          avisos.push(`${nome} não lidas: ${motivo(e)}`);
          return undefined;
        }
      };
      const clientes = await listar<ClienteOmie>(
        "geral/clientes",
        "ListarClientes",
        "clientes_cadastro",
        truncados,
        { apenas_importado_api: "N" },
      );
      const categorias = pedido
        ? await opcional("Categorias", async () => {
            const lista = await listar<{ codigo?: string; descricao?: string }>(
              "geral/categorias",
              "ListarCategorias",
              "categoria_cadastro",
              truncados,
            );
            return new Map(
              lista.map((k) => [String(k.codigo), (k.descricao ?? "").trim()]),
            );
          })
        : undefined;
      const notas = pedido?.notas
        ? await opcional("Notas fiscais", () => nfes(pedido, truncados, avisos))
        : undefined;
      const pagar = await listar<ContaOmie>(
        "financas/contapagar",
        "ListarContasPagar",
        "conta_pagar_cadastro",
        truncados,
        contas,
      );
      const receber = await listar<ContaOmie>(
        "financas/contareceber",
        "ListarContasReceber",
        "conta_receber_cadastro",
        truncados,
        contas,
      );
      return {
        pessoas: clientes.filter((x) => x.inativo !== "S").map(pessoaDe),
        titulos: [
          ...pagar.map(tituloDe("pagar", categorias)),
          ...receber.map(tituloDe("receber", categorias)),
        ],
        truncados,
        notas: notas?.notas,
        canceladas: notas?.canceladas,
        avisos,
      };
    },

    idempotente: true,

    async baixar(b: Baixa) {
      const id = Number(
        idNoErp(b, "omie", { pagar: "cp", receber: "cr" }, { numero: true }),
      );
      const pagar = b.natureza === "pagar";
      const r = await chamar<Resultado>(
        pagar ? "financas/contapagar" : "financas/contareceber",
        pagar ? "LancarPagamento" : "LancarRecebimento",
        {
          codigo_lancamento: id,
          // Omie refuses a repeated integration code: a resend cannot pay twice.
          codigo_baixa_integracao: b.codigo,
          valor: b.valor / 100,
          data: diaBr(b.data),
          observacao: "Baixa registrada no Konto",
          ...(c.contaCorrente
            ? { codigo_conta_corrente: Number(c.contaCorrente) }
            : {}),
        },
      );
      conferir(r);
      return { baixaId: r?.codigo_baixa ? String(r.codigo_baixa) : null };
    },

    async estornar(b: BaixaEnviada) {
      const pagar = b.natureza === "pagar";
      conferir(
        await chamar<Resultado>(
          pagar ? "financas/contapagar" : "financas/contareceber",
          pagar ? "CancelarPagamento" : "CancelarRecebimento",
          { codigo_baixa_integracao: b.codigo },
        ),
      );
    },
  };
}

type Resultado = {
  codigo_baixa?: number;
  codigo_status?: string;
  descricao_status?: string;
} | null;

/** Only an explicit codigo_status "0" confirms a payment or a reversal. */
function conferir(r: Resultado) {
  if (r?.codigo_status === undefined || r.codigo_status === null) {
    throw new ErroErp(
      "O Omie respondeu sem confirmar a operação: não dá para saber se ela foi feita.",
      undefined,
      true,
    );
  }
  if (String(r.codigo_status) !== "0") {
    throw new ErroErp(`Omie: ${r.descricao_status ?? r.codigo_status}`);
  }
}
