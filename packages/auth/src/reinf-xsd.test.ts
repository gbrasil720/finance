// Every EFD-Reinf event we generate must pass the Receita's own schema
// (reinf-xsd/, see its README). Runs xmllint, which macOS ships and Linux
// has in libxml2-utils.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { cnpjCom } from "./cenarios-fiscais";
import type { RegimeTributario } from "./cnpj";
import {
  type EventoReinf,
  gerarReinf,
  type PagamentoReinf,
  type ServicoReinf,
} from "./reinf";

const XSD = join(import.meta.dirname, "reinf-xsd");
const xmllint = (() => {
  try {
    execFileSync("xmllint", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

/** The event's schema file, by its evento code (R-1000-...xsd). */
const schemaDe = (evento: EventoReinf) => {
  const f = readdirSync(XSD).find((n) => n.startsWith(`${evento}-`));
  if (!f) throw new Error(`Sem XSD para ${evento}`);
  return join(XSD, f);
};

// The schemas require ds:Signature; the app leaves signing to the
// accountant, so the test adds a structurally valid placeholder.
const assinatura = `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/><SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/><Reference URI=""><DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/><DigestValue>AA==</DigestValue></Reference></SignedInfo><SignatureValue>AA==</SignatureValue></Signature>`;

function validar(evento: EventoReinf, xml: string) {
  const dir = mkdtempSync(join(tmpdir(), "reinf-"));
  const arq = join(dir, "evento.xml");
  writeFileSync(arq, xml.replace("</Reinf>", `${assinatura}</Reinf>`));
  try {
    execFileSync(
      "xmllint",
      ["--noout", "--nonet", "--schema", schemaDe(evento), arq],
      { stdio: "pipe" },
    );
    return "";
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? e);
  }
}

const PJ = cnpjCom("998887770001");
const PJ_ALFA = cnpjCom("AB12CD34EF56");
const PF = "52998224725";

const pagamentos = (doc: string): PagamentoReinf[] => [
  {
    titulo: "Consultoria",
    documento: doc,
    data: "2026-11-05",
    bruto: 10_000_00,
    irrf: { base: 10_000_00, valor: 150_00 },
    csrf: { base: 10_000_00, valor: 465_00 },
  },
  {
    titulo: "Autônomo",
    documento: PF,
    data: "2026-11-10",
    bruto: 2_000_00,
    irrf: { base: 2_000_00, valor: 30_00 },
    csrf: null,
  },
];
const servicos = (doc: string): ServicoReinf[] =>
  (["tomado", "prestado"] as const).map((lado) => ({
    lado,
    titulo: "Limpeza",
    documento: doc,
    nota: "123",
    emissao: "2026-11-03",
    bruto: 10_000_00,
    base: 10_000_00,
    valor: 11_00_00,
    aliquota: 1100,
  }));

const casos: [string, RegimeTributario, string, string][] = [
  ["Simples", "simples", cnpjCom("765432100001"), PJ],
  ["Presumido", "presumido", cnpjCom("765432100001"), PJ],
  ["Real", "real", cnpjCom("876543210001"), PJ],
  ["CNPJ alfanumérico", "presumido", cnpjCom("AB12CD340001"), PJ_ALFA],
];

// Locally a machine without xmllint skips; in CI a missing xmllint must not
// pass as green.
test.runIf(process.env.CI)("CI has xmllint (libxml2-utils)", () => {
  expect(
    xmllint,
    "install libxml2-utils: the Reinf XSD tests need xmllint",
  ).toBe(true);
});

describe.skipIf(!xmllint)("EFD-Reinf against the official XSD", () => {
  test.each(casos)("%s: every event is valid", (_, regime, cnpj, parte) => {
    const { eventos, pendencias } = gerarReinf({
      empresa: {
        cnpj,
        regime,
        contadorNome: "Marina Contabilidade",
        contadorCpf: "52998224725",
        contadorEmail: "fiscal@contabil.example",
      },
      mes: "2026-11",
      pagamentos: pagamentos(parte),
      servicos: servicos(parte),
      agora: new Date("2026-12-02T12:00:00Z"),
    });
    expect(pendencias).toEqual([]);
    expect(eventos.map((e) => e.evento).sort()).toEqual([
      "R-1000",
      "R-2010",
      "R-2020",
      "R-2099",
      "R-4010",
      "R-4020",
      "R-4099",
    ]);
    for (const e of eventos)
      expect(validar(e.evento, e.xml), e.arquivo).toBe("");
  });

  test("a rectification (indRetif 2 + nrRecibo) is valid too", () => {
    const arquivo = `R-4020-${PJ}.xml`;
    const { eventos } = gerarReinf({
      empresa: {
        cnpj: cnpjCom("765432100001"),
        regime: "presumido",
        contadorNome: "Marina Contabilidade",
        contadorCpf: "52998224725",
        contadorEmail: null,
      },
      mes: "2026-11",
      pagamentos: pagamentos(PJ).slice(0, 1),
      servicos: [],
      agora: new Date("2026-12-02T12:00:00Z"),
      recibos: { [arquivo]: "12345-02-2026-1234-12345" },
    });
    const e = eventos.find((x) => x.arquivo === arquivo);
    expect(e?.xml).toContain("<indRetif>2</indRetif>");
    if (e) expect(validar(e.evento, e.xml)).toBe("");
  });
});
