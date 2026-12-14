// Realistic months for the fiscal files: valid CNPJ, access keys and IE, real
// NCM and IBGE codes, so the files can go through the Receita's PVA as they
// are. Tests and scripts/pva use them; the app does not.

import { apurar, type ClasseItem, totaisPorMes, totaisVazios } from "./fiscal";
import { receitasPorMes } from "./simples";
import type { DocSped, EmpresaSped, ItemSped } from "./sped";

/** CNPJ with its two check digits, numeric or alphanumeric (IN RFB 2.229/2024). */
export function cnpjCom(raiz12: string) {
  const dv = (s: string) => {
    const w = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2].slice(13 - s.length);
    const soma = [...s].reduce(
      (t, c, i) => t + (c.charCodeAt(0) - 48) * (w[i] ?? 0),
      0,
    );
    const r = soma % 11;
    return r < 2 ? "0" : String(11 - r);
  };
  const a = raiz12 + dv(raiz12);
  return a + dv(a);
}

/** Access key of an NF-e/CT-e (MOC 7.0, 5.4): 43 positions + DV mod 11. */
export function chaveCom(
  uf: string,
  emissao: string,
  cnpj: string,
  modelo: string,
  serie: string,
  numero: string,
) {
  const base = `${uf}${emissao.slice(2, 4)}${emissao.slice(5, 7)}${cnpj}${modelo}${serie.padStart(3, "0")}${numero.padStart(9, "0")}1${numero.padStart(8, "0")}`;
  return base + dvMod11(base);
}

/** Module 11 check digit, weights 2..9 from the right. */
function dvMod11(base: string) {
  let soma = 0;
  let peso = 2;
  for (let i = base.length - 1; i >= 0; i--) {
    soma += (base.charCodeAt(i) - 48) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const r = soma % 11;
  return String(r < 2 ? 0 : 11 - r);
}

/** SP state registration (12 digits, DV at positions 9 and 12). */
export function ieSp(base10: string) {
  const d = (s: string, pesos: number[]) =>
    String(
      ([...s].reduce((t, c, i) => t + Number(c) * (pesos[i] ?? 0), 0) % 11) %
        10,
    );
  const p8 = base10.slice(0, 8);
  const com9 = p8 + d(p8, [1, 3, 4, 5, 6, 7, 8, 10]);
  const com11 = com9 + base10.slice(8, 10);
  return com11 + d(com11, [3, 2, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
}

const SAO_PAULO = "3550308";
const CAMPINAS = "3509502";
const RIO = "3304557";

export const CONTADOR = {
  contadorNome: "Marina Contabilidade",
  contadorCpf: "52998224725",
  contadorCrc: "1SP123456O8",
  contadorEmail: "fiscal@contabil.example",
  contadorCodigoMunicipio: "3550308",
  contaContabilReceita: null,
  contaContabilCompras: null,
};

const empresa = (
  nome: string,
  raiz: string,
  regime: EmpresaSped["regime"],
): EmpresaSped => ({
  nome,
  cnpj: cnpjCom(raiz),
  regime,
  uf: "SP",
  inscricaoEstadual: ieSp("1100424911"),
  codigoMunicipio: SAO_PAULO,
  cep: "01310100",
  endereco: "Avenida Paulista",
  numero: "1000",
  bairro: "Bela Vista",
  ...CONTADOR,
});

// Parties: two suppliers, a customer, a carrier, a service provider and a
// customer whose CNPJ has letters (from jul/2026).
export const PARTES = {
  moinho: {
    cnpj: cnpjCom("112223330001"),
    nome: "Moinho Paulista Ltda",
    mun: CAMPINAS,
  },
  cliente: {
    cnpj: cnpjCom("223334440001"),
    nome: "Mercado Bom Preco Ltda",
    mun: SAO_PAULO,
  },
  transportadora: {
    cnpj: cnpjCom("334445550001"),
    nome: "Rapido Transportes Ltda",
    mun: CAMPINAS,
  },
  consultoria: {
    cnpj: cnpjCom("445556660001"),
    nome: "Contabil Consultoria Ltda",
    mun: SAO_PAULO,
  },
  tomador: {
    cnpj: cnpjCom("556667770001"),
    nome: "Industria Carioca SA",
    mun: RIO,
  },
  alfa: {
    cnpj: cnpjCom("12ABC34501DE"),
    nome: "Distribuidora Alfa Ltda",
    mun: SAO_PAULO,
  },
} as const;
type Parte = (typeof PARTES)[keyof typeof PARTES];

const participante = (p: Parte) => ({
  ie: "",
  codigoMunicipio: p.mun,
  codigoPais: "01058",
  endereco: "Rua das Flores",
  numero: "100",
  bairro: "Centro",
});

let seq = 0;
const item = (o: Partial<ItemSped> = {}): ItemSped => ({
  n: 1,
  // Biscuits: PIS/COFINS at the regular rate (farinha and pão francês are
  // alíquota zero, Lei 10.925/04 art. 1, and would need CST 06/73).
  descricao: "Biscoito recheado",
  ncm: "19053100",
  cfop: "5102",
  cst: "00",
  origem: "0",
  codigo: "BIS01",
  unidade: "KG",
  quantidade: "100.0000",
  valor: 50000,
  baseIcms: 50000,
  aliqIcms: 1800,
  icms: 9000,
  baseIcmsSt: 0,
  icmsSt: 0,
  ipi: 0,
  ...o,
});

/** An NF-e (55) between the company and a party, with its key. */
function nfe(
  e: EmpresaSped,
  o: {
    lado: "entrada" | "saida";
    emitente: "empresa" | Parte;
    parte: Parte;
    emissao: string;
    itens: ItemSped[];
    cancelada?: boolean;
    numero?: string;
  },
): DocSped {
  const numero = o.numero ?? String(1000 + ++seq);
  const emit = o.emitente === "empresa" ? e.cnpj : o.emitente.cnpj;
  const total = o.itens.reduce((t, i) => t + i.valor + i.icmsSt + i.ipi, 0);
  const proprio = o.emitente === "empresa";
  return {
    chave: chaveCom("35", o.emissao, emit, "55", "1", numero),
    modelo: "55",
    serie: "1",
    numero,
    emissao: o.emissao,
    lado: o.lado,
    emitenteDocumento: emit,
    emitenteNome: proprio ? e.nome : o.parte.nome,
    destinatarioDocumento: proprio ? o.parte.cnpj : e.cnpj,
    destinatarioNome: proprio ? o.parte.nome : e.nome,
    total,
    produtos: o.itens.reduce((t, i) => t + i.valor, 0),
    pis: 0,
    cofins: 0,
    cancelada: o.cancelada ?? false,
    participante: participante(o.parte),
    itens: o.itens.map((i, n) => ({ ...i, n: n + 1 })),
  };
}

/** A CT-e (57): tomado from the carrier or issued by the company. */
function cte(
  e: EmpresaSped,
  o: {
    emitente: "empresa" | Parte;
    parte: Parte;
    emissao: string;
    valor: number;
    frete: "0" | "1" | "2";
    cfop: string;
  },
): DocSped {
  const numero = String(500 + ++seq);
  const proprio = o.emitente === "empresa";
  const emit = proprio ? e.cnpj : o.parte.cnpj;
  const icms = Math.round(o.valor * 0.12);
  return {
    chave: chaveCom("35", o.emissao, emit, "57", "1", numero),
    modelo: "57",
    serie: "1",
    numero,
    emissao: o.emissao,
    lado: proprio ? "saida" : "entrada",
    emitenteDocumento: emit,
    emitenteNome: proprio ? e.nome : o.parte.nome,
    destinatarioDocumento: proprio ? o.parte.cnpj : e.cnpj,
    destinatarioNome: proprio ? o.parte.nome : e.nome,
    total: o.valor,
    produtos: 0,
    pis: 0,
    cofins: 0,
    cancelada: false,
    participante: participante(o.parte),
    itens: [
      item({
        descricao: "Frete",
        ncm: "",
        cfop: o.cfop,
        codigo: "",
        unidade: "UN",
        quantidade: "1",
        valor: o.valor,
        baseIcms: o.valor,
        aliqIcms: 1200,
        icms,
      }),
    ],
    transporte: {
      origem: CAMPINAS,
      destino: SAO_PAULO,
      tipo: "0",
      frete: o.frete,
    },
  };
}

/** An NFS-e (Padrão Nacional): prestada (saída) or tomada (entrada). */
function nfse(
  e: EmpresaSped,
  o: {
    lado: "entrada" | "saida";
    parte: Parte;
    emissao: string;
    valor: number;
    iss: number;
    pisRetido?: number;
    cofinsRetido?: number;
    codigo: string;
    descricao: string;
  },
): DocSped {
  const numero = String(++seq);
  const prestada = o.lado === "saida";
  return {
    // Padrão Nacional key: cMun, ambiente, tpInsc, CNPJ, nNFSe, AAMM, código, DV.
    chave: (() => {
      const b = `${SAO_PAULO}12${prestada ? e.cnpj : o.parte.cnpj}${numero.padStart(13, "0")}${o.emissao.slice(2, 4)}${o.emissao.slice(5, 7)}${numero.padStart(9, "0")}`;
      return b + dvMod11(b);
    })(),
    modelo: "nfse",
    serie: "",
    numero,
    emissao: o.emissao,
    lado: o.lado,
    emitenteDocumento: prestada ? e.cnpj : o.parte.cnpj,
    emitenteNome: prestada ? e.nome : o.parte.nome,
    destinatarioDocumento: prestada ? o.parte.cnpj : e.cnpj,
    destinatarioNome: prestada ? o.parte.nome : e.nome,
    total: o.valor,
    produtos: 0,
    pis: 0,
    cofins: 0,
    cancelada: false,
    participante: participante(o.parte),
    itens: [],
    servico: {
      codigo: o.codigo,
      descricao: o.descricao,
      valor: o.valor,
      desconto: 0,
      iss: o.iss,
      pisRetido: o.pisRetido ?? 0,
      cofinsRetido: o.cofinsRetido ?? 0,
      emitida: o.emissao,
    },
  };
}

export type Cenario = {
  nome: string;
  descricao: string;
  empresa: EmpresaSped;
  mes: string;
  docs: DocSped[];
};

/** The scenarios every file must pass: each regime, document and edge case. */
export function cenariosFiscais(): Cenario[] {
  seq = 0;
  const presumido = empresa(
    "Padaria Exemplo Ltda",
    "765432100001",
    "presumido",
  );
  const real = {
    ...empresa("Atacado Exemplo SA", "876543210001", "real"),
    contaContabilReceita: "3.1.01",
    contaContabilCompras: "1.1.04",
  };
  const alfa = empresa("Comercio Alfa Ltda", "AB12CD340001", "presumido");
  const simples = empresa("Doceria Simples Ltda", "654321000001", "simples");
  const p = PARTES;
  const venda = (
    e: EmpresaSped,
    dia: string,
    parte: Parte = p.cliente,
    o = {},
  ) =>
    nfe(e, {
      lado: "saida",
      emitente: "empresa",
      parte,
      emissao: dia,
      itens: [
        item({
          descricao: "Bolo de chocolate",
          ncm: "19059090",
          codigo: "BOLO01",
          ...o,
        }),
      ],
    });
  const compra = (e: EmpresaSped, dia: string, o = {}) =>
    nfe(e, {
      lado: "entrada",
      emitente: p.moinho,
      parte: p.moinho,
      emissao: dia,
      itens: [
        item({
          valor: 30000,
          baseIcms: 30000,
          icms: 3600,
          aliqIcms: 1200,
          ...o,
        }),
      ],
    });

  return [
    {
      nome: "presumido-completo",
      descricao:
        "Presumido: venda, compra, devolução de venda, nota cancelada, CT-e tomado, NFS-e prestada e tomada com retenções",
      empresa: presumido,
      mes: "2026-11",
      docs: [
        venda(presumido, "2026-11-03"),
        venda(presumido, "2026-11-04", p.cliente, {
          quantidade: "250.0000",
          valor: 125000,
          baseIcms: 125000,
          icms: 22500,
        }),
        { ...venda(presumido, "2026-11-05"), cancelada: true },
        compra(presumido, "2026-11-06"),
        // The customer returns part of a sale with its own NF-e (CFOP 5202).
        nfe(presumido, {
          lado: "entrada",
          emitente: p.cliente,
          parte: p.cliente,
          emissao: "2026-11-10",
          itens: [
            item({
              descricao: "Bolo de chocolate",
              ncm: "19059090",
              codigo: "BOLO01",
              cfop: "5202",
              valor: 10000,
              baseIcms: 10000,
              icms: 1800,
            }),
          ],
        }),
        cte(presumido, {
          emitente: p.transportadora,
          parte: p.transportadora,
          emissao: "2026-11-06",
          valor: 15000,
          frete: "1",
          cfop: "5353",
        }),
        nfse(presumido, {
          lado: "saida",
          parte: p.tomador,
          emissao: "2026-11-20",
          valor: 200000,
          iss: 10000,
          pisRetido: 1300,
          cofinsRetido: 6000,
          codigo: "170101",
          descricao: "Consultoria em panificacao",
        }),
        nfse(presumido, {
          lado: "entrada",
          parte: p.consultoria,
          emissao: "2026-11-25",
          valor: 80000,
          iss: 4000,
          codigo: "170201",
          descricao: "Contabilidade",
        }),
      ],
    },
    {
      nome: "real-completo",
      descricao:
        "Real: venda, compra com crédito, devolução de compra, CT-e emitido e CT-e tomado na venda (CIF), NFS-e prestada com retenção",
      empresa: real,
      mes: "2026-11",
      docs: [
        venda(real, "2026-11-02", p.cliente, {
          quantidade: "1000.0000",
          valor: 500000,
          baseIcms: 500000,
          icms: 90000,
        }),
        compra(real, "2026-11-03", {
          quantidade: "600.0000",
          valor: 180000,
          baseIcms: 180000,
          icms: 21600,
        }),
        // The company returns part of a purchase (CFOP 5202, saída).
        nfe(real, {
          lado: "saida",
          emitente: "empresa",
          parte: p.moinho,
          emissao: "2026-11-12",
          itens: [
            item({
              cfop: "5202",
              valor: 20000,
              baseIcms: 20000,
              icms: 2400,
              aliqIcms: 1200,
            }),
          ],
        }),
        cte(real, {
          emitente: "empresa",
          parte: p.cliente,
          emissao: "2026-11-15",
          valor: 40000,
          frete: "0",
          cfop: "5353",
        }),
        cte(real, {
          emitente: p.transportadora,
          parte: p.transportadora,
          emissao: "2026-11-16",
          valor: 25000,
          frete: "0",
          cfop: "5353",
        }),
        nfse(real, {
          lado: "saida",
          parte: p.tomador,
          emissao: "2026-11-18",
          valor: 100000,
          iss: 5000,
          pisRetido: 650,
          cofinsRetido: 3000,
          codigo: "170101",
          descricao: "Consultoria",
        }),
      ],
    },
    {
      nome: "cnpj-alfanumerico",
      descricao: "Empresa e cliente com CNPJ alfanumérico",
      empresa: alfa,
      mes: "2026-11",
      docs: [
        venda(alfa, "2026-11-05", p.alfa),
        nfe(alfa, {
          lado: "entrada",
          emitente: p.alfa,
          parte: p.alfa,
          emissao: "2026-11-07",
          itens: [
            item({ valor: 30000, baseIcms: 30000, icms: 3600, aliqIcms: 1200 }),
          ],
        }),
      ],
    },
    {
      nome: "simples-completo",
      descricao:
        "Simples: vendas, devolução de venda e NFS-e prestada e tomada (DAS, sem EFD)",
      empresa: simples,
      mes: "2026-11",
      docs: [
        venda(simples, "2026-11-03", p.cliente, {
          baseIcms: 0,
          icms: 0,
          aliqIcms: 0,
          cst: "102",
        }),
        venda(simples, "2026-11-04", p.cliente, {
          quantidade: "250.0000",
          valor: 125000,
          baseIcms: 0,
          icms: 0,
          aliqIcms: 0,
          cst: "102",
        }),
        nfe(simples, {
          lado: "entrada",
          emitente: p.cliente,
          parte: p.cliente,
          emissao: "2026-11-10",
          itens: [
            item({
              descricao: "Bolo de chocolate",
              ncm: "19059090",
              codigo: "BOLO01",
              cfop: "5202",
              valor: 10000,
              baseIcms: 0,
              icms: 0,
            }),
          ],
        }),
        nfse(simples, {
          lado: "saida",
          parte: p.tomador,
          emissao: "2026-11-20",
          valor: 200000,
          iss: 6000,
          codigo: "170101",
          descricao: "Consultoria em confeitaria",
        }),
        nfse(simples, {
          lado: "entrada",
          parte: p.consultoria,
          emissao: "2026-11-25",
          valor: 80000,
          iss: 4000,
          codigo: "170201",
          descricao: "Contabilidade",
        }),
      ],
    },
    {
      nome: "sem-movimento",
      descricao: "Presumido sem nenhuma nota no mês",
      empresa: presumido,
      mes: "2026-10",
      docs: [],
    },
  ];
}

/**
 * The month's totals and apuração lines as the API builds them
 * (totaisEApuracao): items of valid documents, plus each NFS-e prestada as one
 * service revenue line (CFOP 5933), net of unconditional discounts.
 */
export function apuracaoDe(c: Cenario) {
  const validos = c.docs.filter((d) => !d.cancelada);
  const linhas = [
    ...validos.flatMap((d) =>
      d.itens.map((i) => ({
        mes: d.emissao.slice(0, 7),
        lado: d.lado,
        cfop: i.cfop,
        classe: (i.classe ?? null) as ClasseItem | null,
        valor: (i.incluiTotalAjuste ?? i.incluiTotal ?? true) ? i.valor : 0,
        icms: i.icms,
        ipi: i.ipi,
      })),
    ),
    ...validos
      .filter((d) => d.modelo === "nfse" && d.lado === "saida" && d.servico)
      .map((d) => ({
        mes: d.emissao.slice(0, 7),
        lado: "saida" as const,
        cfop: "5933",
        valor: (d.servico?.valor ?? 0) - (d.servico?.desconto ?? 0),
        icms: 0,
        ipi: 0,
        pisRetido: d.servico?.pisRetido ?? 0,
        cofinsRetido: d.servico?.cofinsRetido ?? 0,
      })),
  ];
  const meses = totaisPorMes(linhas);
  const totais = meses.find((m) => m.mes === c.mes) ?? totaisVazios(c.mes);
  const apuracao = apurar(c.empresa.regime, meses, c.mes);
  const linha = (t: string) => {
    const l = apuracao?.find((x) => x.tributo === t);
    if (!l) throw new Error(`Sem apuração de ${t}`);
    return l;
  };
  return { totais, linha, receitas: receitasPorMes(linhas) };
}
