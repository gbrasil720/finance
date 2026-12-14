// TOTVS Protheus: the company's own REST server (appserver with REST on, e.g.
// https://erp.empresa.com.br:8181/rest), HTTP Basic with a Protheus user.
// Reads through the financial module's table API, GET
// /api/gfin/v1/Tables/<alias> (TDN, "Tables" of the SIGAFIN API: FWP, SE1,
// SE2, SA1, SA2, SA6, SEA), paged with page/pageSize and answering in the
// TOTVS API pattern { items, hasNext }.
//
// ponytail: payments are not sent back. Protheus has no standard REST
// resource for FINA070/FINA080 (baixa); that needs a custom endpoint or the
// EAI on the customer's side. OAuth2 of the Protheus REST is not used yet:
// Basic is what every REST server accepts.
import {
  type Adaptador,
  centavos,
  chave,
  dia,
  type Http,
  ler,
  MAX_PAGINAS,
  type PessoaErp,
  type TituloErp,
} from "./tipos";

export type CredTotvs = { url: string; usuario: string; senha: string };

type Linha = Record<string, unknown>;

const txt = (v: unknown) => String(v ?? "").trim();

// Advances, credits and abatements are not payables/receivables of their own.
const tipoIgnorado = (tipo: string) =>
  ["RA", "PA", "NCC", "NDF"].includes(tipo) || tipo.endsWith("-");

export function totvs(c: CredTotvs, http: Http): Adaptador {
  const base = c.url.replace(/\/+$/, "");
  const auth = `Basic ${Buffer.from(`${c.usuario}:${c.senha}`).toString("base64")}`;

  async function pagina(alias: string, page: number, pageSize: number) {
    const r = await http(
      `${base}/api/gfin/v1/Tables/${alias}?page=${page}&pageSize=${pageSize}&allfields=true`,
      { headers: { Authorization: auth } },
    );
    const b = ler<{ items?: Linha[]; hasNext?: boolean }>(
      r,
      "Protheus",
      (e) => e.errorMessage ?? e.message,
    );
    // Field names come upper-case in SX3 (E1_NUM); normalise to be safe.
    const items = (b?.items ?? []).map((l) =>
      Object.fromEntries(
        Object.entries(l).map(([k, v]) => [k.toUpperCase(), v]),
      ),
    );
    return { items, hasNext: !!b?.hasNext };
  }

  async function todas(alias: string) {
    const linhas: Linha[] = [];
    for (let p = 1; p <= MAX_PAGINAS; p++) {
      const r = await pagina(alias, p, 100);
      linhas.push(...r.items);
      if (!r.hasNext) break;
    }
    return linhas;
  }

  const pessoa =
    (pre: "A1" | "A2", tipo: "c" | "f") =>
    (l: Linha): PessoaErp => ({
      externoId: `totvs:${tipo}:${chave(l[`${pre}_COD`], l[`${pre}_LOJA`])}`,
      nome: txt(l[`${pre}_NOME`]),
      documento: txt(l[`${pre}_CGC`]) || undefined,
      email: txt(l[`${pre}_EMAIL`]) || undefined,
      telefone: txt(l[`${pre}_TEL`]) || undefined,
      cliente: tipo === "c",
      fornecedor: tipo === "f",
    });

  const titulo =
    (pre: "E1" | "E2", natureza: "pagar" | "receber") =>
    (l: Linha): TituloErp => {
      const num = txt(l[`${pre}_NUM`]);
      const pessoa = pre === "E1" ? ["c", "CLIENTE"] : ["f", "FORNECE"];
      return {
        externoId: `totvs:${natureza === "pagar" ? "cp" : "cr"}:${chave(
          l[`${pre}_FILIAL`],
          l[`${pre}_PREFIXO`],
          num,
          l[`${pre}_PARCELA`],
          l[`${pre}_TIPO`],
        )}`,
        natureza,
        descricao: (
          txt(l[`${pre}_HIST`]) ||
          `Título ${txt(l[`${pre}_PREFIXO`])} ${num} ${txt(l[`${pre}_PARCELA`])}`.trim()
        ).slice(0, 200),
        valor: centavos(l[`${pre}_VALOR`]),
        // Real due date (VENCREA) moves weekends to the next business day.
        vencimento: dia(l[`${pre}_VENCREA`] || l[`${pre}_VENCTO`]),
        competencia: dia(l[`${pre}_EMISSAO`]) || undefined,
        pessoa: txt(l[`${pre}_${pessoa[1]}`])
          ? `totvs:${pessoa[0]}:${chave(l[`${pre}_${pessoa[1]}`], l[`${pre}_LOJA`])}`
          : undefined,
        documento: num || undefined,
        // Saldo zero = fully paid (baixado) in Protheus.
        situacao: Number(l[`${pre}_SALDO`] ?? 1) <= 0 ? "pago" : "aberto",
      };
    };

  return {
    async testar() {
      await pagina("SA1", 1, 1);
      return "Conectado ao Protheus";
    },
    async importar() {
      // A1_MSBLQL / A2_MSBLQL "1" = blocked cadastro.
      const ativo = (campo: string) => (l: Linha) => txt(l[campo]) !== "1";
      const sa1 = (await todas("SA1")).filter(ativo("A1_MSBLQL"));
      const sa2 = (await todas("SA2")).filter(ativo("A2_MSBLQL"));
      const se1 = await todas("SE1");
      const se2 = await todas("SE2");
      return {
        pessoas: [...sa1.map(pessoa("A1", "c")), ...sa2.map(pessoa("A2", "f"))],
        titulos: [
          ...se2
            .filter((l) => !tipoIgnorado(txt(l.E2_TIPO)))
            .map(titulo("E2", "pagar")),
          ...se1
            .filter((l) => !tipoIgnorado(txt(l.E1_TIPO)))
            .map(titulo("E1", "receber")),
        ],
      };
    },
  };
}
