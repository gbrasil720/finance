import { describe, expect, test } from "vitest";
import { apurar, totaisPorMes } from "./fiscal";
import {
  camposFaltando,
  type DocSped,
  type EmpresaSped,
  efdContribuicoes,
  efdIcmsIpi,
  type ItemSped,
  latin1,
} from "./sped";

const CNPJ = "11222333000181";
const FORN = "99888777000166";

const empresa: EmpresaSped = {
  nome: "Padaria São João | Ltda",
  cnpj: CNPJ,
  regime: "real",
  uf: "SP",
  inscricaoEstadual: "123456789012",
  codigoMunicipio: "3550308",
  cep: "01001000",
  endereco: "Praça da Sé",
  numero: "1",
  bairro: "Sé",
  contadorNome: "Ana Contadora",
  contadorCpf: "52998224725",
  contadorCrc: "SP123456",
  contadorEmail: "ana@contab.dev",
};

const item = (o: Partial<ItemSped>): ItemSped => ({
  n: 1,
  descricao: "Farinha",
  ncm: "11010010",
  cfop: "5102",
  cst: "00",
  origem: "0",
  codigo: "F1",
  unidade: "KG",
  quantidade: "10.0000",
  valor: 100000,
  baseIcms: 100000,
  aliqIcms: 1800,
  icms: 18000,
  baseIcmsSt: 0,
  icmsSt: 0,
  ipi: 0,
  ...o,
});

const doc = (n: number, o: Partial<DocSped>): DocSped => ({
  chave: `3526111122233300018155001${String(n).padStart(9, "0")}1${String(n).padStart(8, "0")}`,
  modelo: "55",
  serie: "1",
  numero: String(n),
  emissao: "2026-11-10",
  lado: "saida",
  emitenteDocumento: CNPJ,
  emitenteNome: "Padaria",
  destinatarioDocumento: FORN,
  destinatarioNome: "Cliente",
  total: 100000,
  produtos: 100000,
  pis: 0,
  cofins: 0,
  cancelada: false,
  participante: {
    ie: "ISENTO",
    codigoMunicipio: "3550308",
    codigoPais: "01058",
    endereco: "Rua B",
    numero: "2",
    bairro: "Centro",
  },
  itens: [item({})],
  ...o,
});

const docs: DocSped[] = [
  doc(1, {}),
  // Purchase for resale (credit) with the supplier's CFOP 5102.
  doc(2, {
    lado: "entrada",
    emitenteDocumento: FORN,
    emitenteNome: "Moinho",
    destinatarioDocumento: CNPJ,
    total: 40000,
    produtos: 40000,
    itens: [
      item({ valor: 40000, baseIcms: 40000, icms: 4800, aliqIcms: 1200 }),
    ],
  }),
  // Purchase without credit (CFOP 5949): ICMS left out of C170/C190.
  doc(3, {
    lado: "entrada",
    emitenteDocumento: FORN,
    destinatarioDocumento: CNPJ,
    total: 5000,
    produtos: 5000,
    itens: [
      item({
        cfop: "5949",
        codigo: "X",
        valor: 5000,
        baseIcms: 5000,
        icms: 900,
      }),
    ],
  }),
  doc(4, { cancelada: true }),
];

// Same path as the API: item sums by side and CFOP into the apuração.
const linhas = docs
  .filter((d) => !d.cancelada)
  .flatMap((d) =>
    d.itens.map((i) => ({
      mes: "2026-11",
      lado: d.lado,
      cfop: i.cfop,
      valor: i.valor,
      icms: i.icms,
      ipi: i.ipi,
    })),
  );
const meses = totaisPorMes(linhas);
const apuracao = apurar("real", meses, "2026-11");
const linha = (t: string) => {
  const l = apuracao?.find((x) => x.tributo === t);
  if (!l) throw new Error(t);
  return l;
};

const registros = (texto: string) =>
  texto
    .split("\r\n")
    .filter(Boolean)
    .map((l) => l.slice(1, -1).split("|"));

/** Bloco 9 and the 990 lines must count what the file holds. */
function confereEstrutura(texto: string) {
  expect(texto.endsWith("\r\n")).toBe(true);
  const regs = registros(texto);
  const conta = new Map<string, number>();
  for (const [r] of regs)
    conta.set(r as string, (conta.get(r as string) ?? 0) + 1);
  const r9900 = regs.filter(([r]) => r === "9900");
  expect(new Map(r9900.map(([, reg, n]) => [reg, Number(n)]))).toEqual(conta);
  expect(regs.at(-1)).toEqual(["9999", String(regs.length)]);
  // Each block's X990 counts from X001 (bloco 0 also counts 0000, bloco 9
  // also the 9999 after it).
  for (const [i, [r, n]] of regs.entries()) {
    if (!r?.endsWith("990")) continue;
    const letra = r.slice(0, -3);
    const ini = regs.findIndex(([x]) => x === `${letra}001`);
    expect(Number(n), r).toBe(
      i - ini + 1 + (letra === "0" || letra === "9" ? 1 : 0),
    );
  }
  return regs;
}

describe("EFD ICMS/IPI", () => {
  const texto = efdIcmsIpi(
    empresa,
    "2026-11",
    docs,
    linha("icms"),
    "2026-12-20",
  );
  const regs = confereEstrutura(texto);

  test("header from the company and the period", () => {
    expect(regs[0]).toEqual([
      "0000",
      "020",
      "0",
      "01112026",
      "30112026",
      "Padaria São João   Ltda",
      CNPJ,
      "",
      "SP",
      "123456789012",
      "3550308",
      "",
      "",
      "A",
      "1",
    ]);
    expect(regs.map(([r]) => r).filter((r) => r?.endsWith("001"))).toEqual([
      "0001",
      "B001",
      "C001",
      "D001",
      "E001",
      "G001",
      "H001",
      "K001",
      "1001",
      "9001",
    ]);
  });

  test("own notes go without C170; purchases use entry CFOP and keep credit only when due", () => {
    const c170 = regs.filter(([r]) => r === "C170");
    expect(c170).toHaveLength(2);
    expect(c170[0]?.slice(9, 14)).toEqual([
      "000",
      "1102",
      "",
      "400,00",
      "12,00",
    ]);
    expect(c170[1]?.slice(9, 15)).toEqual([
      "000",
      "1949",
      "",
      "0,00",
      "0,00",
      "0,00",
    ]);
    expect(c170[0]).toHaveLength(38);
    const cancelada = regs.find(
      ([r, , , , , sit]) => r === "C100" && sit === "02",
    );
    expect(cancelada).toHaveLength(29);
    expect(regs.find(([r]) => r === "0150")?.[6]).toBe(""); // ISENTO is not an IE
  });

  test("E110 matches the apuração and C190", () => {
    const e110 = regs.find(([r]) => r === "E110");
    const c190 = regs.filter(([r]) => r === "C190");
    const somaIcms = (pref: string) =>
      c190
        .filter(([, , cfop]) => /^[123]/.test(cfop ?? "") === (pref === "e"))
        .reduce((s, r) => s + Number(r[6]?.replace(",", "")), 0);
    const l = linha("icms");
    expect(l).toMatchObject({ debito: 18000, credito: 4800, aRecolher: 13200 });
    expect(e110?.[1]).toBe("180,00");
    expect(e110?.[5]).toBe("48,00");
    expect(e110?.[12]).toBe("132,00");
    expect(somaIcms("s")).toBe(l.debito);
    expect(somaIcms("e")).toBe(l.credito);
    expect(regs.find(([r]) => r === "E116")?.slice(1, 4)).toEqual([
      "000",
      "132,00",
      "20122026",
    ]);
  });

  test("Latin-1 bytes, one per character", () => {
    const bytes = latin1(texto);
    expect(bytes.length).toBe(texto.length);
    expect(new TextDecoder("latin1").decode(bytes)).toBe(texto);
    expect(bytes.includes(0xe3)).toBe(true); // ã
  });
});

describe("EFD-Contribuições", () => {
  const texto = efdContribuicoes(
    empresa,
    "2026-11",
    docs,
    meses[0] as never,
    linha("pis"),
    linha("cofins"),
  );
  const regs = confereEstrutura(texto);
  const reg = (r: string) => regs.find(([x]) => x === r);

  test("M200/M600 match the apuração", () => {
    const pis = linha("pis");
    const cofins = linha("cofins");
    // Real: 1,65% on 1.000,00 sold minus 1,65% on 400,00 bought.
    expect(pis).toMatchObject({ debito: 1650, credito: 660, aRecolher: 990 });
    expect(reg("M200")?.slice(1)).toEqual([
      "16,50",
      "6,60",
      "0,00",
      "9,90",
      "0,00",
      "0,00",
      "9,90",
      "0,00",
      "0,00",
      "0,00",
      "0,00",
      "9,90",
    ]);
    expect(cofins.aRecolher).toBe(4560);
    expect(reg("M600")?.[12]).toBe("45,60");
    expect(reg("M100")?.[7]).toBe("6,60");
    expect(reg("M205")?.slice(1)).toEqual(["08", "691201", "9,90"]);
    expect(reg("M210")?.[15]).toBe("16,50");
  });

  test("C170 carries the PIS/COFINS CST of each item", () => {
    const c170 = regs.filter(([r]) => r === "C170");
    expect(c170.map((r) => r[24])).toEqual(["01", "50", "98"]);
    expect(c170[0]).toHaveLength(37);
    expect(reg("0110")?.slice(1)).toEqual(["1", "1", "1", ""]);
  });

  test("Presumido is cumulative and Simples has no file", () => {
    const presumido = { ...empresa, regime: "presumido" as const };
    const ap = apurar("presumido", meses, "2026-11");
    const p = ap?.find((l) => l.tributo === "pis");
    const c = ap?.find((l) => l.tributo === "cofins");
    if (!p || !c) throw new Error("apuração");
    const r = registros(
      efdContribuicoes(presumido, "2026-11", docs, meses[0] as never, p, c),
    );
    expect(r.find(([x]) => x === "M200")?.slice(8)).toEqual([
      "6,50",
      "0,00",
      "0,00",
      "6,50",
      "6,50",
    ]);
    expect(r.find(([x]) => x === "M210")?.[1]).toBe("51");
    expect(() =>
      efdContribuicoes(
        { ...empresa, regime: "simples" },
        "2026-11",
        docs,
        meses[0] as never,
        p,
        c,
      ),
    ).toThrow(/Simples/);
  });
});

test("rate of notes imported before pICMS was read comes from base and value", () => {
  const antiga = doc(9, { itens: [item({ aliqIcms: 0 })] });
  const r = registros(
    efdIcmsIpi(empresa, "2026-11", [antiga], linha("icms"), "2026-12-20"),
  );
  expect(r.find(([x]) => x === "C190")?.[3]).toBe("18,00");
});

test("values from the XML cannot add fields or lines", () => {
  const forjada = doc(8, {
    serie: "1|\r\n|E116|000",
    itens: [item({ ncm: "1101|X" })],
  });
  const texto = efdIcmsIpi(
    empresa,
    "2026-11",
    [forjada],
    linha("icms"),
    "2026-12-20",
  );
  const r = registros(texto);
  expect(r.find(([x]) => x === "C100")).toHaveLength(29);
  expect(r.filter(([x]) => x === "E116")).toHaveLength(1);
});

test("the accountant's reclassification wins over the CFOP", () => {
  // 5949 reclassified as a creditable purchase: ICMS and PIS credit kept.
  const d = doc(7, {
    lado: "entrada",
    emitenteDocumento: FORN,
    destinatarioDocumento: CNPJ,
    itens: [item({ cfop: "5949", classe: "credito" })],
  });
  const icms = registros(
    efdIcmsIpi(empresa, "2026-11", [d], linha("icms"), "2026-12-20"),
  );
  expect(icms.find(([x]) => x === "C170")?.[14]).toBe("180,00");
  const contrib = registros(
    efdContribuicoes(
      empresa,
      "2026-11",
      [d],
      meses[0] as never,
      linha("pis"),
      linha("cofins"),
    ),
  );
  expect(contrib.find(([x]) => x === "C170")?.slice(24, 26)).toEqual([
    "50",
    "1000,00",
  ]);
});

test("missing company fields", () => {
  const vazia = {
    ...empresa,
    inscricaoEstadual: "ISENTO",
    codigoMunicipio: null,
  };
  expect(camposFaltando(vazia, "icms-ipi")).toEqual([
    "codigoMunicipio",
    "inscricaoEstadual",
  ]);
  expect(camposFaltando(vazia, "contribuicoes")).toEqual(["codigoMunicipio"]);
});
