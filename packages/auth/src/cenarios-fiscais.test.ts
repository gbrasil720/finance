import { describe, expect, test } from "vitest";
import {
  apuracaoDe,
  type Cenario,
  cenariosFiscais,
  chaveCom,
  cnpjCom,
  ieSp,
} from "./cenarios-fiscais";
import { isValidCnpj } from "./cnpj";
import { vencimentoPadrao } from "./fiscal";
import { apurarSimples, configPadrao } from "./simples";
import { efdContribuicoes, efdIcmsIpi, pendenciasSped } from "./sped";

const cenarios = cenariosFiscais();
const cenario = (nome: string) => {
  const c = cenarios.find((x) => x.nome === nome);
  if (!c) throw new Error(nome);
  return structuredClone(c);
};
const arquivos = (c: Cenario) => {
  const { totais, linha } = apuracaoDe(c);
  return {
    "icms-ipi": efdIcmsIpi(
      c.empresa,
      c.mes,
      c.docs,
      linha("icms"),
      vencimentoPadrao(c.mes, "icms"),
    ),
    contribuicoes: efdContribuicoes(
      c.empresa,
      c.mes,
      c.docs,
      totais,
      linha("pis"),
      linha("cofins"),
    ),
  };
};
const pisZero = {
  debito: 0,
  credito: 0,
  saldoAnterior: 0,
  retido: 0,
  aRecolher: 0,
  saldoCredor: 0,
};
const comEfd = cenarios.filter((c) => c.empresa.regime !== "simples");

test("fixture helpers make valid identifiers", () => {
  expect(isValidCnpj(cnpjCom("112223330001"))).toBe(true);
  expect(isValidCnpj(cnpjCom("12ABC34501DE"))).toBe(true);
  // Known valid SP IE (110.042.490.114) and NF-e key check digit.
  expect(ieSp("1100424911")).toBe("110042490114");
  expect(
    chaveCom("35", "2026-11-03", "76543210000198", "55", "1", "1001"),
  ).toMatch(/^35261176543210000198550010000010011000010013$/);
});

describe("scenarios through the files", () => {
  // These files passed the Receita's PVA (EFD ICMS/IPI 6.2.1 and
  // EFD-Contribuições 6.2.0) without errors: see scripts/pva. A change here
  // means validating them again there before updating the snapshot.
  test.each(comEfd.map((c) => [c.nome, c] as const))(
    "%s: same files the PVA approved",
    async (nome, c) => {
      for (const [tipo, texto] of Object.entries(arquivos(c))) {
        await expect(texto).toMatchFileSnapshot(`__pva__/${nome}-${tipo}.txt`);
      }
    },
  );

  test.each(comEfd.map((c) => [c.nome, c] as const))(
    "%s: nothing blocks the download",
    (_, c) => {
      const { linha } = apuracaoDe(c);
      for (const arquivo of ["icms-ipi", "contribuicoes"] as const) {
        const p = pendenciasSped(c.empresa, arquivo, c.docs, linha("icms"));
        expect(p.filter((x) => x.tipo === "bloqueio")).toEqual([]);
      }
    },
  );

  test("Simples: no EFD, the DAS takes goods net of returns and services", () => {
    const c = cenario("simples-completo");
    const { totais } = apuracaoDe(c);
    const zero = { ...pisZero, tributo: "pis" as const };
    expect(() =>
      efdContribuicoes(c.empresa, c.mes, c.docs, totais, zero, zero),
    ).toThrow(/Simples/);
    const das = apurarSimples(
      { ...configPadrao, anexoServico: 3 },
      apuracaoDe(c).receitas,
      "2026-11",
    );
    // First month: RBT12 = (1.650 goods + 2.000 services) × 12 = 43.800,
    // faixa 1: 4% (anexo I) and 6% (anexo III).
    expect(das.receitaMes).toBe(365000);
    expect(das.valor).toBe(6600 + 12000);
  });
});

describe("pendenciasSped", () => {
  const presumido = () => cenario("presumido-completo");
  const tipos = (c: Cenario, arquivo: "icms-ipi" | "contribuicoes") =>
    pendenciasSped(c.empresa, arquivo, c.docs, apuracaoDe(c).linha("icms"));

  test("company data missing blocks with the fields' names", () => {
    const c = presumido();
    c.empresa.contadorCodigoMunicipio = null;
    const [p] = tipos(c, "contribuicoes");
    expect(p).toEqual({
      tipo: "bloqueio",
      mensagem:
        'Complete o cadastro da empresa: Município do contador (IBGE). Preencha em Configurações > Empresa, seções "Dados fiscais (SPED)" e "Contador"',
      acao: "empresa",
    });
  });

  test("a party without município blocks (0150 COD_MUN)", () => {
    const c = presumido();
    const d = c.docs[0];
    const parte = (x: (typeof c.docs)[number]) =>
      x.emitenteDocumento === c.empresa.cnpj
        ? x.destinatarioDocumento
        : x.emitenteDocumento;
    for (const x of c.docs)
      if (x.participante && d && parte(x) === parte(d))
        x.participante.codigoMunicipio = "";
    expect(tipos(c, "icms-ipi")).toEqual([
      expect.objectContaining({
        tipo: "bloqueio",
        acao: "notas",
        mensagem: expect.stringContaining(`NF-e ${d?.numero}`),
      }),
    ]);
  });

  test("a party with a wrong CNPJ check digit blocks (0150 CNPJ)", () => {
    const c = presumido();
    const compra = c.docs.find(
      (d) => d.lado === "entrada" && d.modelo === "55",
    );
    if (compra) compra.emitenteDocumento = "99888777000166";
    expect(tipos(c, "icms-ipi")).toEqual([
      expect.objectContaining({
        tipo: "bloqueio",
        acao: "notas",
        mensagem: expect.stringContaining("CNPJ/CPF inválido"),
      }),
    ]);
  });

  test("an NFS-e party (no country in the XML) without município blocks", () => {
    const c = presumido();
    const nfse = c.docs.find((d) => d.modelo === "nfse");
    const doc = nfse?.emitenteDocumento;
    for (const d of c.docs)
      if (
        d.participante &&
        [d.emitenteDocumento, d.destinatarioDocumento].includes(doc ?? "")
      ) {
        d.participante.codigoPais = "";
        d.participante.codigoMunicipio = "";
      }
    expect(tipos(c, "contribuicoes")).toEqual([
      expect.objectContaining({
        tipo: "bloqueio",
        mensagem: expect.stringContaining("NFS-e"),
      }),
    ]);
  });

  test("a município with a wrong IBGE check digit blocks", () => {
    const c = presumido();
    for (const d of c.docs)
      if (d.participante) d.participante.codigoMunicipio = "3550300";
    expect(tipos(c, "contribuicoes")).toEqual([
      expect.objectContaining({
        tipo: "bloqueio",
        mensagem: expect.stringContaining("sem município válido"),
      }),
    ]);
  });

  test("a party is checked on the document its 0150 uses", () => {
    const c = presumido();
    const compra = c.docs.find(
      (d) => d.lado === "entrada" && d.modelo === "55" && !d.cancelada,
    );
    if (!compra?.participante) throw new Error("cenário sem compra");
    // Same supplier again, first in the list, without município.
    const repetida = {
      ...compra,
      chave: compra.chave,
      participante: { ...compra.participante, codigoMunicipio: "" },
    };
    c.docs.unshift(repetida);
    expect(tipos(c, "contribuicoes")).toEqual([]);
    const { totais, linha } = apuracaoDe(c);
    const arquivo = efdContribuicoes(
      c.empresa,
      c.mes,
      c.docs,
      totais,
      linha("pis"),
      linha("cofins"),
    );
    const r0150 = arquivo
      .split("\r\n")
      .find((l) => l.startsWith(`|0150|${compra.emitenteDocumento}|`));
    expect(r0150?.split("|")[8]).toBe(compra.participante.codigoMunicipio);
  });

  test("one account for revenue and purchases: a single 0500, and a warning", () => {
    const c = cenario("real-completo");
    c.empresa.contaContabilCompras = c.empresa.contaContabilReceita;
    const { totais, linha } = apuracaoDe(c);
    const arquivo = efdContribuicoes(
      c.empresa,
      c.mes,
      c.docs,
      totais,
      linha("pis"),
      linha("cofins"),
    );
    expect(
      arquivo.split("\r\n").filter((l) => l.startsWith("|0500|")),
    ).toHaveLength(1);
    expect(tipos(c, "contribuicoes")).toEqual([
      expect.objectContaining({ tipo: "aviso", acao: "contador" }),
    ]);
  });

  test("an access key with a wrong check digit blocks (C100 CHV_NFE)", () => {
    const c = presumido();
    const nota = c.docs.find((d) => d.modelo === "55" && !d.cancelada);
    if (nota)
      nota.chave = `${nota.chave.slice(0, 43)}${(Number(nota.chave[43]) + 1) % 10}`;
    expect(tipos(c, "icms-ipi")).toEqual([
      expect.objectContaining({
        tipo: "bloqueio",
        mensagem: expect.stringContaining("Chave de acesso inválida"),
      }),
    ]);
  });

  test("an item without quantity blocks (C170 QTD)", () => {
    const c = presumido();
    const compra = c.docs.find(
      (d) => d.lado === "entrada" && d.modelo === "55",
    );
    if (compra?.itens[0]) compra.itens[0].quantidade = "0";
    expect(tipos(c, "contribuicoes")).toEqual([
      expect.objectContaining({
        tipo: "bloqueio",
        mensagem: expect.stringContaining("Item sem quantidade"),
      }),
    ]);
  });

  test("an item without NCM warns", () => {
    const c = presumido();
    const compra = c.docs.find(
      (d) => d.lado === "entrada" && d.modelo === "55",
    );
    if (compra?.itens[0]) compra.itens[0].ncm = "";
    const p = tipos(c, "contribuicoes");
    expect(p.map((x) => x.tipo)).toEqual(["aviso"]);
    expect(p[0]?.mensagem).toContain(`NF-e ${compra?.numero} item 1`);
  });

  test("ICMS apuração that does not close with the notes blocks", () => {
    const c = presumido();
    const { linha } = apuracaoDe(c);
    const icms = { ...linha("icms"), debito: linha("icms").debito + 1 };
    const p = pendenciasSped(c.empresa, "icms-ipi", c.docs, icms);
    expect(p).toEqual([
      expect.objectContaining({
        tipo: "bloqueio",
        mensagem: expect.stringContaining("não fecha com as notas"),
      }),
    ]);
  });

  test("a UF without a mapped COD_REC warns when there is ICMS to pay", () => {
    const c = presumido();
    c.empresa.uf = "MG";
    const p = tipos(c, "icms-ipi");
    expect(p).toEqual([
      expect.objectContaining({ tipo: "aviso", acao: "contador" }),
    ]);
    expect(p[0]?.mensagem).toContain("E116");
  });

  test("RR has no COD_REC; other UFs than SP get a 'confira' warning", () => {
    const c = presumido();
    c.empresa.uf = "RR";
    expect(tipos(c, "icms-ipi")[0]?.mensagem).toContain(
      "Sem código de receita do ICMS para RR",
    );
    c.empresa.uf = "RJ";
    expect(tipos(c, "icms-ipi")).toEqual([
      expect.objectContaining({
        tipo: "aviso",
        mensagem: expect.stringContaining("confira o COD_REC no PVA"),
      }),
    ]);
    c.empresa.uf = "SP";
    expect(tipos(c, "icms-ipi")).toEqual([]);
  });

  test("an empty month warns: it goes as sem movimento", () => {
    const c = cenario("sem-movimento");
    expect(tipos(c, "contribuicoes")).toEqual([
      expect.objectContaining({
        tipo: "aviso",
        mensagem: expect.stringContaining("0120"),
      }),
    ]);
  });
});
