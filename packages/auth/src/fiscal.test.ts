import { expect, test } from "vitest";
import {
  apurar,
  apurarIss,
  apurarReforma,
  classeCfop,
  totaisPorMes,
  vencimentoPadrao,
} from "./fiscal";

type L = Parameters<typeof totaisPorMes>[0][number];
const item = (
  mes: string,
  lado: L["lado"],
  cfop: string,
  valor: number,
  icms = 0,
  ipi = 0,
): L => ({
  mes,
  lado,
  cfop,
  valor,
  icms,
  ipi,
});
const linha = (out: ReturnType<typeof apurar>, t: string) =>
  out?.find((l) => l.tributo === t);

test("CFOP classes", () => {
  expect(classeCfop("5102", "saida")).toBe("receita");
  expect(classeCfop("6101", "saida")).toBe("receita");
  expect(classeCfop("5152", "saida")).toBe("outro"); // transfer
  expect(classeCfop("5202", "saida")).toBe("devolucao");
  expect(classeCfop("5102", "entrada")).toBe("credito"); // supplier's sale
  expect(classeCfop("5202", "entrada")).toBe("devolucao"); // our sale returned
  expect(classeCfop("5949", "entrada")).toBe("outro"); // remessa
  // CT-e: freight taken is a creditable cost; freight issued is revenue.
  expect(classeCfop("5353", "entrada")).toBe("credito");
  expect(classeCfop("6352", "saida")).toBe("receita");
  // Sales made outside the supplier's establishment are still purchases.
  for (const c of ["5103", "5104", "6105", "6106"]) {
    expect(classeCfop(c, "entrada")).toBe("credito");
  }
});

test("ICMS credit carries to the next month", () => {
  const meses = totaisPorMes([
    item("2026-10", "saida", "5102", 1000, 180),
    item("2026-10", "entrada", "5102", 5000, 900),
    item("2026-11", "saida", "5102", 10000, 1800),
  ]);
  const out = apurar("presumido", meses, "2026-11");
  expect(linha(out, "icms")).toEqual({
    tributo: "icms",
    debito: 1800,
    credito: 0,
    saldoAnterior: 720,
    retido: 0,
    aRecolher: 1080,
    saldoCredor: 0,
  });
  // Presumido: cumulative PIS 0.65% on sales, no credits.
  expect(linha(out, "pis")).toMatchObject({
    debito: 65,
    credito: 0,
    aRecolher: 65,
  });
});

test("only creditable purchases give credits; transfers are not revenue", () => {
  const meses = totaisPorMes([
    item("2026-11", "saida", "5102", 100000, 18000),
    item("2026-11", "saida", "5152", 50000, 9000), // transfer: ICMS debit, no revenue
    item("2026-11", "entrada", "5102", 40000, 7200),
    item("2026-11", "entrada", "5949", 30000, 5400), // remessa: no credit
  ]);
  const out = apurar("real", meses, "2026-11");
  expect(linha(out, "icms")).toMatchObject({ debito: 27000, credito: 7200 });
  expect(linha(out, "cofins")).toMatchObject({
    debito: 7600,
    credito: 3040,
    aRecolher: 4560,
  });
});

test("returns: sales returned cut revenue, purchases returned cut credits", () => {
  const meses = totaisPorMes([
    item("2026-11", "saida", "5102", 100000, 18000),
    item("2026-11", "entrada", "5202", 20000, 3600), // customer returned
    item("2026-11", "entrada", "5102", 50000, 9000),
    item("2026-11", "saida", "5202", 10000, 1800), // we returned to supplier
  ]);
  const out = apurar("real", meses, "2026-11");
  expect(linha(out, "icms")).toMatchObject({ debito: 19800, credito: 12600 });
  // PIS: (100000 − 20000) × 1.65% = 1320; credit (50000 − 10000) × 1.65% = 660.
  expect(linha(out, "pis")).toMatchObject({
    debito: 1320,
    credito: 660,
    aRecolher: 660,
  });
});

test("a return beyond the month's purchases reverses earlier credits", () => {
  const meses = totaisPorMes([
    item("2026-10", "entrada", "5102", 100000),
    item("2026-11", "saida", "5202", 40000), // returned to the supplier
  ]);
  const out = apurar("real", meses, "2026-11");
  // October's credit (1650) carries; November reverses 40000 × 1.65% = 660.
  expect(linha(out, "pis")).toMatchObject({
    debito: 660,
    credito: 0,
    saldoAnterior: 1650,
    aRecolher: 0,
    saldoCredor: 990,
  });
});

test("Simples and empty months", () => {
  expect(apurar("simples", [], "2026-11")).toBeNull();
  expect(apurar("real", [], "2026-11")?.every((l) => l.aRecolher === 0)).toBe(
    true,
  );
});

test("due dates", () => {
  expect(vencimentoPadrao("2026-12", "pis")).toBe("2027-01-25");
  expect(vencimentoPadrao("2026-11", "icms")).toBe("2026-12-20");
});

test("the accountant's class overrides the CFOP", () => {
  const [m] = totaisPorMes([
    // Supplier's sale (credit by CFOP) used by the company itself.
    { ...item("2026-11", "entrada", "5102", 5000, 900), classe: "outro" },
    // Remessa (outro by CFOP) that is really a purchase for resale.
    { ...item("2026-11", "entrada", "5949", 2000, 360), classe: "credito" },
    { ...item("2026-11", "saida", "5949", 3000, 540), classe: "receita" },
    { ...item("2026-11", "saida", "5102", 1000, 180), classe: null },
  ]);
  expect(m?.entrada).toMatchObject({
    icms: 360,
    ipi: 0,
    base: 2000,
    devolucao: 0,
  });
  expect(m?.saida).toMatchObject({ icms: 720, receita: 4000 });
});

test("CBS/IBS: informative in 2026, debit minus credit carried from 2027", () => {
  const l = (mes: string, lado: L["lado"], cbs: number, ibs: number): L => ({
    ...item(mes, lado, "5102", 0),
    cbs,
    ibs,
  });
  const meses = totaisPorMes([
    l("2026-11", "saida", 900, 100),
    l("2026-11", "entrada", 2700, 300),
    l("2027-01", "entrada", 5000, 0),
    l("2027-02", "saida", 8000, 0),
  ]);
  const nov = apurarReforma(meses, "2026-11");
  expect(nov.informativo).toBe(true);
  expect(nov.linhas[0]).toMatchObject({
    tributo: "cbs",
    aliquota: 0.9,
    debito: 900,
    credito: 2700,
    aRecolher: 0,
    saldoCredor: 1800,
  });
  // 2026 balances do not carry into 2027; 2027 credit does.
  const fev = apurarReforma(meses, "2027-02");
  expect(fev.informativo).toBe(false);
  expect(fev.linhas[0]).toMatchObject({
    aliquota: null,
    debito: 8000,
    saldoAnterior: 5000,
    aRecolher: 3000,
  });
  expect(apurarReforma(meses, "2027-01").linhas[0]?.saldoAnterior).toBe(0);
});

test("services rendered (NFS-e, taken as CFOP x933) enter the PIS/COFINS base", () => {
  const meses = totaisPorMes([
    item("2026-11", "saida", "5102", 10000),
    item("2026-11", "saida", "5933", 20000),
  ]);
  // 0.65% of 30000.
  expect(linha(apurar("presumido", meses, "2026-11"), "pis")).toMatchObject({
    debito: 195,
  });
});

test("ISS by município: own when not withheld, withheld on services taken", () => {
  const s = (
    lado: "entrada" | "saida",
    retencao: string,
    municipio: string,
    iss: number,
  ) => ({
    lado,
    retencao,
    municipio,
    municipioNome: municipio === "3550308" ? "São Paulo" : "Campinas",
    base: iss * 20,
    iss,
  });
  const somas = [
    s("saida", "nao", "3550308", 500),
    s("saida", "nao", "3509502", 100),
    s("saida", "tomador", "3550308", 900), // paid by the client
    s("entrada", "tomador", "3550308", 200), // we withheld it
    s("entrada", "nao", "3550308", 300), // the prestador pays it
    s("entrada", "intermediario", "3550308", 300),
  ];
  expect(apurarIss("presumido", somas)).toEqual([
    {
      tributo: "iss",
      municipio: "3509502",
      municipioNome: "Campinas",
      base: 2000,
      aRecolher: 100,
    },
    {
      tributo: "iss",
      municipio: "3550308",
      municipioNome: "São Paulo",
      base: 10000,
      aRecolher: 500,
    },
    {
      tributo: "iss_retido",
      municipio: "3550308",
      municipioNome: "São Paulo",
      base: 4000,
      aRecolher: 200,
    },
  ]);
  // Simples: own ISS is in the DAS; the withheld one is still due.
  expect(apurarIss("simples", somas).map((l) => l.tributo)).toEqual([
    "iss_retido",
  ]);
  expect(vencimentoPadrao("2026-12", "iss")).toBe("2027-01-10");
});

test("PIS/COFINS withheld by tomadores reduce what is due; excess carries", () => {
  const servico = (mes: string, pis: number, cofins: number): L => ({
    ...item(mes, "saida", "5933", 100000),
    pisRetido: pis,
    cofinsRetido: cofins,
  });
  // 0.65% of 100000 = 650, but 800 was withheld: 150 carries.
  const meses = totaisPorMes([
    servico("2026-10", 800, 3000),
    servico("2026-11", 0, 0),
  ]);
  expect(linha(apurar("presumido", meses, "2026-10"), "pis")).toMatchObject({
    debito: 650,
    retido: 800,
    aRecolher: 0,
    saldoCredor: 150,
  });
  expect(linha(apurar("presumido", meses, "2026-11"), "pis")).toMatchObject({
    saldoAnterior: 150,
    retido: 0,
    aRecolher: 500,
  });
  // COFINS 3% of 100000 = 3000, fully withheld.
  expect(linha(apurar("presumido", meses, "2026-10"), "cofins")).toMatchObject({
    retido: 3000,
    aRecolher: 0,
    saldoCredor: 0,
  });
});
