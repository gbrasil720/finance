import { describe, expect, test } from "vitest";
import { apurar, totaisPorMes } from "./fiscal";
import {
  camposFaltando,
  ctesSemTrajeto,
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
  contadorCodigoMunicipio: "3550308",
  contaContabilReceita: "3.1.01",
  contaContabilCompras: "1.1.04",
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
  // The PVA wants COD_MUN of the accountant (0100) and, in the Real, COD_CTA.
  const semConta = {
    ...empresa,
    contadorCodigoMunicipio: null,
    contaContabilCompras: null,
  };
  expect(camposFaltando(semConta, "contribuicoes")).toEqual([
    "contadorCodigoMunicipio",
    "contaContabilCompras",
  ]);
  expect(
    camposFaltando({ ...semConta, regime: "presumido" }, "contribuicoes"),
  ).toEqual(["contadorCodigoMunicipio"]);
});

describe("NF-e + CT-e + NFS-e", () => {
  const TRANSP = "55444333000122";
  const cte = (n: number, o: Partial<DocSped>): DocSped =>
    doc(n, {
      modelo: "57",
      total: 50000,
      produtos: 50000,
      transporte: {
        origem: "3550308",
        destino: "3304557",
        tipo: "0",
        frete: "1",
      },
      itens: [
        item({
          descricao: "Frete",
          ncm: "",
          cfop: "5353",
          codigo: "",
          unidade: "",
          quantidade: "1",
          valor: 50000,
          baseIcms: 50000,
          aliqIcms: 1200,
          icms: 6000,
        }),
      ],
      ...o,
    });
  const nfse = (n: number, o: Partial<DocSped>): DocSped =>
    doc(n, {
      modelo: "nfse",
      chave: String(n).padStart(50, "3"),
      serie: "900",
      total: 100000,
      produtos: 0,
      itens: [],
      servico: {
        codigo: "170101",
        descricao: "Assessoria",
        valor: 100000,
        desconto: 10000,
        iss: 4500,
        pisRetido: 650,
        cofinsRetido: 3000,
        emitida: "2026-11-12",
      },
      ...o,
    });
  const todos: DocSped[] = [
    ...docs,
    // Freight the company takes: ICMS and PIS/COFINS credit (Real).
    cte(20, {
      lado: "entrada",
      emitenteDocumento: TRANSP,
      emitenteNome: "Transportes",
      destinatarioDocumento: CNPJ,
    }),
    // Freight it renders itself: revenue and ICMS debit.
    cte(21, {
      total: 20000,
      itens: [
        item({
          cfop: "5353",
          valor: 20000,
          baseIcms: 20000,
          aliqIcms: 1200,
          icms: 2400,
        }),
      ],
    }),
    nfse(30, {}),
    // Service taken: no credit in the apuração, so CST 70.
    nfse(31, {
      lado: "entrada",
      emitenteDocumento: FORN,
      emitenteNome: "Contabilidade",
      destinatarioDocumento: CNPJ,
      servico: {
        codigo: "170201",
        descricao: "Contabil",
        valor: 30000,
        desconto: 0,
        iss: 600,
        pisRetido: 0,
        cofinsRetido: 0,
      },
    }),
    nfse(32, { cancelada: true }),
  ];
  // Same rows as the API: items of NF-e/CT-e, plus one 5933 line per
  // NFS-e prestada net of discounts, with its withholdings.
  const m = totaisPorMes([
    ...todos
      .filter((d) => !d.cancelada && d.modelo !== "nfse")
      .flatMap((d) =>
        d.itens.map((i) => ({
          mes: "2026-11",
          lado: d.lado,
          cfop: i.cfop,
          valor: i.valor,
          icms: i.icms,
          ipi: i.ipi,
        })),
      ),
    {
      mes: "2026-11",
      lado: "saida" as const,
      cfop: "5933",
      valor: 90000,
      icms: 0,
      ipi: 0,
      pisRetido: 650,
      cofinsRetido: 3000,
    },
  ]);
  const ap = apurar("real", m, "2026-11");
  const l = (t: string) => {
    const x = ap?.find((y) => y.tributo === t);
    if (!x) throw new Error(t);
    return x;
  };
  const conta = (regs: string[][], r: string) =>
    regs.filter(([x]) => x === r).length;
  const num = (v: string | undefined) => Number(v?.replace(",", ""));

  test("EFD ICMS/IPI: D100/D190 for CT-e, C + D close with E110", () => {
    const regs = confereEstrutura(
      efdIcmsIpi(empresa, "2026-11", todos, l("icms"), "2026-12-20"),
    );
    expect(conta(regs, "C100")).toBe(4);
    expect(conta(regs, "D100")).toBe(2);
    expect(conta(regs, "D190")).toBe(2);
    expect(conta(regs, "A100")).toBe(0); // NFS-e are ISS
    expect(regs.find(([r]) => r === "D001")?.[1]).toBe("0");
    expect(regs.find(([r]) => r === "D990")?.[1]).toBe("6");
    const d100 = regs.find(([r, op]) => r === "D100" && op === "0");
    expect(d100).toHaveLength(25);
    expect(d100?.slice(1, 6)).toEqual(["0", "1", TRANSP, "57", "00"]);
    expect(d100?.slice(16, 20)).toEqual(["1", "500,00", "500,00", "60,00"]);
    expect(d100?.slice(23)).toEqual(["3550308", "3304557"]);
    expect(regs.some(([r, doc]) => r === "0150" && doc === TRANSP)).toBe(true);
    // Debits: sales (C190) and own freight (D190); credits likewise.
    const icms = (lado: "e" | "s") =>
      regs
        .filter(([r]) => r === "C190" || r === "D190")
        .filter(([, , cfop]) => /^[123]/.test(cfop ?? "") === (lado === "e"))
        .reduce((s, r) => s + num(r[6]), 0);
    expect(l("icms")).toMatchObject({ debito: 20400, credito: 10800 });
    expect(icms("s")).toBe(20400);
    expect(icms("e")).toBe(10800);
    const e110 = regs.find(([r]) => r === "E110");
    expect(num(e110?.[1])).toBe(20400);
    expect(num(e110?.[5])).toBe(10800);
  });

  test("EFD-Contribuições: blocks A and D add up to M105/M210/M200", () => {
    const regs = confereEstrutura(
      efdContribuicoes(
        empresa,
        "2026-11",
        todos,
        m[0] as never,
        l("pis"),
        l("cofins"),
      ),
    );
    for (const [r, n] of [
      ["A010", 1],
      ["A100", 3],
      ["A170", 2],
      ["D010", 1],
      ["D100", 1],
      ["D101", 1],
      ["D105", 1],
      ["D200", 1],
      ["D201", 1],
      ["D205", 1],
    ] as const)
      expect(conta(regs, r), r).toBe(n);
    expect(regs.find(([r]) => r === "A990")?.[1]).toBe("8");
    expect(regs.find(([r]) => r === "D990")?.[1]).toBe("9");
    const a100 = regs.filter(([r]) => r === "A100");
    expect(a100.every((r) => r.length === 21)).toBe(true);
    expect(a100[0]?.slice(1, 5)).toEqual(["1", "0", FORN, "00"]);
    expect(a100[0]?.slice(11, 21)).toEqual([
      "1000,00",
      "1",
      "100,00",
      "900,00",
      "14,85",
      "900,00",
      "68,40",
      "6,50",
      "30,00",
      "45,00",
    ]);
    expect(a100[2]?.[4]).toBe("02");
    const a170 = regs.filter(([r]) => r === "A170");
    expect(a170.map((r) => r[8])).toEqual(["01", "70"]);
    expect(a170[0]).toHaveLength(18);
    // Services in 0200 with the LC 116 item.
    const s0200 = regs.filter(
      ([r, , , , , , tipo]) => r === "0200" && tipo === "09",
    );
    expect(s0200.map((r) => [r[1], r[10]])).toEqual([
      ["S170101", "17.01"],
      [`${FORN.slice(0, 8)}-S170201`, "17.02"],
    ]);

    // Revenue: CST 01 bases of C170, D201 and A170 = M210 VL_REC_BRT.
    const bases = (cst: string) =>
      [
        ...regs.filter(([r]) => r === "C170").map((r) => [r[24], r[25]]),
        ...regs.filter(([r]) => r === "D201").map((r) => [r[1], r[3]]),
        ...regs.filter(([r]) => r === "A170").map((r) => [r[8], r[9]]),
        ...regs.filter(([r]) => r === "D101").map((r) => [r[3], r[5]]),
      ]
        .filter(([c]) => c === cst)
        .reduce((s, [, b]) => s + num(b), 0);
    // 1.000 sale + 200 own freight + 900 service (net of discount).
    expect(bases("01")).toBe(210000);
    // VL_REC_BRT is gross (A170 VL_ITEM 1.000 before its 100 discount);
    // VL_BC_CONT is the net base.
    for (const reg of ["M210", "M610"]) {
      const m210 = regs.find(([r]) => r === reg);
      expect(num(m210?.[2]), reg).toBe(220000);
      expect(num(m210?.[3]), reg).toBe(210000);
    }
    // Credit: 400 purchase + 500 freight taken.
    expect(bases("50")).toBe(90000);
    expect(num(regs.find(([r]) => r === "M105")?.[3])).toBe(90000);
    expect(regs.find(([r]) => r === "D101")?.slice(1, 9)).toEqual([
      "2",
      "500,00",
      "50",
      "01",
      "500,00",
      "1,6500",
      "8,25",
      "1.1.04", // COD_CTA, listed in 0500
    ]);
    expect(regs.filter(([r]) => r === "0500").map((x) => x[5])).toEqual([
      "3.1.01",
      "1.1.04",
    ]);
    // M200: 2.100 x 1,65% = 34,65 - credit 14,85 - withheld 6,50 = 13,30.
    expect(l("pis")).toMatchObject({
      debito: 3465,
      credito: 1485,
      aRecolher: 1330,
    });
    expect(regs.find(([r]) => r === "M200")?.slice(1)).toEqual([
      "34,65",
      "14,85",
      "0,00",
      "19,80",
      "6,50",
      "0,00",
      "13,30",
      "0,00",
      "0,00",
      "0,00",
      "0,00",
      "13,30",
    ]);
  });

  const contrib = (ds: DocSped[], regime: "real" | "presumido" = "real") => {
    const ap2 = apurar(regime, m, "2026-11");
    const x = (t: string) => ap2?.find((y) => y.tributo === t) as never;
    return registros(
      efdContribuicoes(
        { ...empresa, regime },
        "2026-11",
        ds,
        m[0] as never,
        x("pis"),
        x("cofins"),
      ),
    );
  };
  const icmsDe = (ds: DocSped[]) =>
    registros(efdIcmsIpi(empresa, "2026-11", ds, l("icms"), "2026-12-20"));
  const tomado = (n: number, o: Partial<DocSped> = {}) =>
    cte(n, {
      lado: "entrada",
      emitenteDocumento: TRANSP,
      emitenteNome: "Transportes",
      destinatarioDocumento: CNPJ,
      ...o,
    });

  test("CT-e SER has 3 positions, as in the key", () => {
    const r = icmsDe([tomado(40), tomado(41, { serie: "" })]);
    expect(r.filter(([x]) => x === "D100").map((x) => x[6])).toEqual([
      "001",
      "000",
    ]);
    expect(contrib([tomado(40)]).find(([x]) => x === "D100")?.[6]).toBe("001");
    expect(contrib([cte(42, {})]).find(([x]) => x === "D200")?.[3]).toBe("001");
  });

  test("VL_NT is the service out of the base; D190 gives the reduction", () => {
    const reduzido = tomado(43, {
      itens: [
        item({
          cfop: "5353",
          cst: "20",
          valor: 50000,
          baseIcms: 40000,
          aliqIcms: 1200,
          icms: 4800,
        }),
      ],
    });
    const r = icmsDe([reduzido]);
    expect(r.find(([x]) => x === "D100")?.[20]).toBe("100,00");
    expect(r.find(([x]) => x === "D190")?.slice(1, 9)).toEqual([
      "020",
      "1353",
      "12,00",
      "500,00",
      "400,00",
      "48,00",
      "100,00",
      "",
    ]);
    expect(contrib([reduzido]).find(([x]) => x === "D100")?.[20]).toBe(
      "100,00",
    );
  });

  test("cancelled NFS-e keeps no key; Presumido lists no CT-e in D100", () => {
    const r = contrib(todos);
    const cancelada = r.find(([x, , , , sit]) => x === "A100" && sit === "02");
    expect(cancelada?.[8]).toBe("");
    expect(cancelada).toHaveLength(21);
    const p = contrib(todos, "presumido");
    expect(p.filter(([x]) => x === "D100")).toHaveLength(0);
    expect(p.filter(([x]) => x === "D200")).toHaveLength(1);
  });

  test("F600 per fonte pagadora matches VL_RET of M200/M600", () => {
    const r = contrib(todos);
    const f600 = r.filter(([x]) => x === "F600");
    expect(r.find(([x]) => x === "F010")?.[1]).toBe(CNPJ);
    expect(f600).toEqual([
      [
        "F600",
        "03",
        "10112026",
        "1000,00",
        "36,50",
        "5952",
        "0",
        FORN,
        "6,50",
        "30,00",
        "0",
      ],
    ]);
    expect(r.find(([x]) => x === "M200")?.[5]).toBe(f600[0]?.[8]);
    expect(r.find(([x]) => x === "M600")?.[5]).toBe(f600[0]?.[9]);
    expect(contrib(docs).find(([x]) => x === "F001")?.[1]).toBe("1");
  });

  test("freight on the company's own sale: IND_NAT_FRT 0, NAT_BC_CRED 07", () => {
    const venda = tomado(44, {
      transporte: {
        origem: "3550308",
        destino: "3304557",
        tipo: "0",
        frete: "0",
      },
    });
    const r = contrib([...docs, venda]);
    expect(r.find(([x]) => x === "D101")?.slice(1, 6)).toEqual([
      "0",
      "500,00",
      "50",
      "07",
      "500,00",
    ]);
    // M105 by nature: 400 of goods (01) and 500 of sale freight (07).
    expect(r.filter(([x]) => x === "M105").map((x) => [x[1], x[3]])).toEqual([
      ["01", "400,00"],
      ["07", "500,00"],
    ]);
  });

  test("CT-e imported before the route was read are named", () => {
    const antigo = tomado(45, { transporte: null });
    expect(
      ctesSemTrajeto([
        ...todos,
        antigo,
        cte(46, { cancelada: true, transporte: null }),
      ]),
    ).toEqual([antigo]);
  });

  test("A100 DT_DOC is the issue date, DT_EXE_SERV the competência", () => {
    const a100 = contrib(todos).filter(([x]) => x === "A100");
    expect(a100[0]?.slice(9, 11)).toEqual(["12112026", "10112026"]);
    // Imported before the issue date was read: the competência.
    expect(a100[1]?.slice(9, 11)).toEqual(["10112026", "10112026"]);
  });

  test("0190 describes each unit apart from its code", () => {
    for (const r of [contrib(todos), icmsDe(todos)]) {
      const u0190 = r.filter(([x]) => x === "0190");
      expect(u0190.length).toBeGreaterThan(0);
      for (const [, unid, descr] of u0190)
        expect(descr).toBe(`Unidade ${unid}`);
    }
  });

  test("a service code never takes a product's", () => {
    const venda = doc(50, { itens: [item({ codigo: "S170101" })] });
    const r = contrib([venda, nfse(51, {})]);
    const r0200 = r.filter(([x]) => x === "0200").map((x) => [x[1], x[6]]);
    expect(r0200).toEqual([
      ["S170101", "00"],
      ["S170101-S", "09"],
    ]);
    expect(r.find(([x]) => x === "A170")?.[2]).toBe("S170101-S");
  });
});

describe("CNPJ alfanumérico (NT 2026.001, leiaute 021)", () => {
  const ALFA = "12ABC34501DE35";
  const FORN_ALFA = "A1B2C3D4000193";
  const e = { ...empresa, cnpj: ALFA };
  const alfa = [
    doc(1, { emitenteDocumento: ALFA, emissao: "2027-01-10" }),
    doc(2, {
      lado: "entrada",
      emissao: "2027-01-10",
      emitenteDocumento: FORN_ALFA,
      destinatarioDocumento: ALFA,
    }),
  ];

  test("EFD ICMS/IPI 2027 is leiaute 021 and writes the CNPJ as it is", () => {
    const regs = confereEstrutura(
      efdIcmsIpi(e, "2027-01", alfa, linha("icms"), "2027-02-20"),
    );
    expect(regs[0]?.slice(0, 2)).toEqual(["0000", "021"]);
    expect(regs[0]?.[6]).toBe(ALFA);
    expect(
      regs.find(([r, , , , doc]) => r === "0150" && doc === FORN_ALFA),
    ).toBeTruthy();
    // Supplier item code: CNPJ root + cProd.
    expect(regs.find(([r]) => r === "C170")?.[2]).toBe("A1B2C3D4-F1");
  });

  test("EFD-Contribuições header carries the alphanumeric CNPJ", () => {
    const regs = confereEstrutura(
      efdContribuicoes(
        e,
        "2027-01",
        alfa,
        meses[0] as never,
        linha("pis"),
        linha("cofins"),
      ),
    );
    expect(regs[0]).toContain(ALFA);
  });
});
