import { describe, expect, test } from "vitest";
import { emitenteDaChave, ladoDaEmpresa, lerNfe, nfeEmitidaPor } from "./nfe";

const chave = "35261211222333000181550010000012341000012345";
export const xmlNfe = (
  o: { emit?: string; dest?: string; tpNF?: string; cStat?: string } = {},
) => `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${chave}" versao="4.00">
<ide><cUF>35</cUF><mod>55</mod><serie>1</serie><nNF>1234</nNF><dhEmi>2026-11-10T10:00:00-03:00</dhEmi><tpNF>${o.tpNF ?? "1"}</tpNF></ide>
<emit><CNPJ>${o.emit ?? "11222333000181"}</CNPJ><xNome>Padaria &amp; Cia</xNome><enderEmit><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><UF>SP</UF><cPais>1058</cPais></enderEmit><IE>123456789012</IE></emit>
<dest><CNPJ>${o.dest ?? "99888777000166"}</CNPJ><xNome>Cliente SA</xNome></dest>
<det nItem="1"><prod><cProd>F1</cProd><xProd>Farinha</xProd><NCM>11010010</NCM><CFOP>5102</CFOP><uCom>KG</uCom><qCom>40.5000</qCom><vProd>1000.00</vProd></prod>
<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><vBC>1000.00</vBC><pICMS>18.0000</pICMS><vICMS>180.00</vICMS></ICMS00></ICMS>
<IPI><IPITrib><vIPI>50.00</vIPI></IPITrib></IPI><PIS><PISAliq><vPIS>6.50</vPIS></PISAliq></PIS><COFINS><COFINSAliq><vCOFINS>30.00</vCOFINS></COFINSAliq></COFINS>
<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>1000.00</vBC><gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>1.00</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>1.00</vIBS><gCBS><pCBS>0.9000</pCBS><vCBS>9.00</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>
<det nItem="2"><prod><xProd>Fermento</xProd><NCM>21021090</NCM><CFOP>5102</CFOP><vProd>200.00</vProd><indTot>0</indTot></prod>
<imposto><ICMS><ICMSSN102><CSOSN>102</CSOSN></ICMSSN102></ICMS></imposto></det>
<total><ICMSTot><vBC>1000.00</vBC><vICMS>180.00</vICMS><vST>0.00</vST><vProd>1200.00</vProd><vIPI>50.00</vIPI><vPIS>6.50</vPIS><vCOFINS>30.00</vCOFINS><vNF>1250.00</vNF></ICMSTot>
<IBSCBSTot><vBCIBSCBS>1000.00</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>1.00</vIBSUF></gIBSUF><gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>1.00</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS><gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>9.00</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot></total>
</infNFe></NFe><protNFe><infProt><cStat>${o.cStat ?? "100"}</cStat></infProt></protNFe></nfeProc>`;

describe("lerNfe", () => {
  test("reads header, totals and items", () => {
    const r = lerNfe(xmlNfe());
    if (r.tipo !== "nfe") throw new Error("tipo");
    expect(r.nfe).toMatchObject({
      chave,
      modelo: "55",
      numero: "1234",
      emissao: "2026-11-10",
      saida: true,
      emitente: { documento: "11222333000181", nome: "Padaria & Cia" },
      total: 125000,
      produtos: 120000,
      icms: 18000,
      ipi: 5000,
      ibs: 100,
      cbs: 900,
    });
    expect(r.nfe.itens).toEqual([
      expect.objectContaining({
        n: 1,
        cst: "00",
        baseIcms: 100000,
        icms: 18000,
        ipi: 5000,
        pis: 650,
        cofins: 3000,
        incluiTotal: true,
        codigo: "F1",
        unidade: "KG",
        quantidade: "40.5000",
        aliqIcms: 1800,
        origem: "0",
        ibsCbsBase: 100000,
        pIbsUf: 0.1,
        pIbsMun: 0,
        pCbs: 0.9,
        ibs: 100,
        cbs: 900,
      }),
      // indTot=0: kept out of the products total.
      expect.objectContaining({
        n: 2,
        cst: "102",
        icms: 0,
        valor: 20000,
        incluiTotal: false,
        ibs: 0,
        cbs: 0,
      }),
    ]);
  });

  test("reads the parties' registration", () => {
    const r = lerNfe(xmlNfe());
    if (r.tipo !== "nfe") throw new Error("tipo");
    expect(r.nfe.emitente.cadastro).toEqual({
      ie: "123456789012",
      uf: "SP",
      codigoMunicipio: "3550308",
      codigoPais: "01058",
      endereco: "Rua A",
      numero: "10",
      bairro: "Centro",
    });
    expect(r.nfe.destinatario.cadastro.codigoPais).toBe("01058");
  });

  test("side for the company", () => {
    const r = lerNfe(xmlNfe());
    if (r.tipo !== "nfe") throw new Error("tipo");
    expect(ladoDaEmpresa(r.nfe, "11222333000181")).toBe("saida");
    expect(ladoDaEmpresa(r.nfe, "99888777000166")).toBe("entrada");
    expect(ladoDaEmpresa(r.nfe, "00000000000191")).toBeNull();
  });

  test("keeps the letters of an alphanumeric CNPJ and key", () => {
    const alfa = "35261212ABC34501DE35550010000012341000012345";
    const r = lerNfe(xmlNfe({ emit: "12ABC34501DE35" }).replace(chave, alfa));
    if (r.tipo !== "nfe") throw new Error("tipo");
    expect(r.nfe.chave).toBe(alfa);
    expect(r.nfe.emitente.documento).toBe("12ABC34501DE35");
    expect(ladoDaEmpresa(r.nfe, "12ABC34501DE35")).toBe("saida");
    const ev = `<procEventoNFe><evento><infEvento><chNFe>${alfa}</chNFe><tpEvento>110111</tpEvento></infEvento></evento><retEvento><infEvento><cStat>135</cStat></infEvento></retEvento></procEventoNFe>`;
    expect(lerNfe(ev)).toEqual({ tipo: "cancelamento", chave: alfa });
  });

  test("rejects unauthorized notes and other files", () => {
    expect(() => lerNfe(xmlNfe({ cStat: "110" }))).toThrow(/autorização/);
    expect(() => lerNfe("<a/>")).toThrow(/não é uma NF-e/);
  });

  test("reads a cancellation event", () => {
    const ev = `<procEventoNFe><evento><infEvento Id="ID110111${chave}01"><chNFe>${chave}</chNFe><tpEvento>110111</tpEvento></infEvento></evento><retEvento><infEvento><cStat>135</cStat></infEvento></retEvento></procEventoNFe>`;
    expect(lerNfe(ev)).toEqual({ tipo: "cancelamento", chave });
  });

  test("hostile files fail fast (no regex backtracking)", () => {
    const inicio = Date.now();
    for (const lixo of [
      `<infNFe Id="NFe${"1".repeat(44)}">${'<det nItem="1"> '.repeat(80_000)}`,
      "<ide>".repeat(200_000),
      `<infEvento${" a".repeat(400_000)}`,
    ]) {
      expect(() => lerNfe(lixo)).toThrow();
    }
    expect(Date.now() - inicio).toBeLessThan(1000);
  });
});

const chaveCte = "35261199888777000166570010000000451000000457";
export const xmlCte = (
  o: { emit?: string; toma?: string; tpCTe?: string; cStat?: string } = {},
) => `<?xml version="1.0" encoding="UTF-8"?>
<cteProc xmlns="http://www.portalfiscal.inf.br/cte" versao="4.00"><CTe><infCte Id="CTe${chaveCte}" versao="4.00">
<ide><cUF>35</cUF><CFOP>5353</CFOP><natOp>Prestação de serviço de transporte</natOp><mod>57</mod><serie>1</serie><nCT>45</nCT><dhEmi>2026-11-12T08:00:00-03:00</dhEmi><tpCTe>${o.tpCTe ?? "0"}</tpCTe><cMunIni>3550308</cMunIni><cMunFim>3304557</cMunFim>
${o.toma === "4" ? "<toma4><toma>4</toma><CNPJ>55444333000122</CNPJ><xNome>Terceiro</xNome></toma4>" : `<toma3><toma>${o.toma ?? "3"}</toma></toma3>`}</ide>
<emit><CNPJ>${o.emit ?? "99888777000166"}</CNPJ><xNome>Transportes &amp; Cia</xNome></emit>
<rem><CNPJ>00000000000191</CNPJ><xNome>Moinho</xNome></rem>
<dest><CNPJ>11222333000181</CNPJ><xNome>Padaria</xNome></dest>
<vPrest><vTPrest>500.00</vTPrest><vRec>500.00</vRec></vPrest>
<imp><ICMS><ICMS00><CST>00</CST><vBC>500.00</vBC><pICMS>12.00</pICMS><vICMS>60.00</vICMS></ICMS00></ICMS>
<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>500.00</vBC><gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>0.50</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.50</vIBS><gCBS><pCBS>0.9000</pCBS><vCBS>4.50</vCBS></gCBS></gIBSCBS></IBSCBS></imp>
</infCte></CTe><protCTe><infProt><cStat>${o.cStat ?? "100"}</cStat></infProt></protCTe></cteProc>`;

describe("CT-e", () => {
  test("reads the service as one item; the tomador is the other side", () => {
    const r = lerNfe(xmlCte());
    if (r.tipo !== "nfe") throw new Error("tipo");
    expect(r.nfe).toMatchObject({
      chave: chaveCte,
      modelo: "57",
      numero: "45",
      emissao: "2026-11-12",
      emitente: { documento: "99888777000166", nome: "Transportes & Cia" },
      destinatario: { documento: "11222333000181", nome: "Padaria" },
      total: 50000,
      icms: 6000,
      ibs: 50,
      cbs: 450,
      transporte: {
        origem: "3550308",
        destino: "3304557",
        tipo: "0",
        frete: "1",
      },
    });
    expect(r.nfe.itens).toEqual([
      expect.objectContaining({
        cfop: "5353",
        cst: "00",
        valor: 50000,
        baseIcms: 50000,
        icms: 6000,
        pCbs: 0.9,
        cbs: 450,
      }),
    ]);
    // Tomador: entrada. Transportadora: saída. Remetente only: not ours.
    expect(ladoDaEmpresa(r.nfe, "11222333000181")).toBe("entrada");
    expect(ladoDaEmpresa(r.nfe, "99888777000166")).toBe("saida");
    expect(ladoDaEmpresa(r.nfe, "00000000000191")).toBeNull();
  });

  test("toma 0 and toma4 pick the right party", () => {
    const rem = lerNfe(xmlCte({ toma: "0" }));
    const outro = lerNfe(xmlCte({ toma: "4" }));
    if (rem.tipo !== "nfe" || outro.tipo !== "nfe") throw new Error("tipo");
    expect(rem.nfe.destinatario.documento).toBe("00000000000191");
    expect(rem.nfe.transporte?.frete).toBe("0");
    expect(outro.nfe.transporte?.frete).toBe("2");
    expect(outro.nfe.destinatario).toMatchObject({
      documento: "55444333000122",
      nome: "Terceiro",
    });
  });

  test("rejects unauthorized, anulação and cancellation without SEFAZ", () => {
    expect(() => lerNfe(xmlCte({ cStat: "101" }))).toThrow(/autorização/);
    expect(() => lerNfe(xmlCte({ tpCTe: "2" }))).toThrow(/anulação/);
    expect(() => lerNfe(xmlCte({ toma: "9" }))).toThrow(/tomador/);
    const ev = (cStat: string) =>
      `<procEventoCTe><eventoCTe><infEvento><tpEvento>110111</tpEvento><chCTe>${chaveCte}</chCTe></infEvento></eventoCTe><retEventoCTe><infEvento><cStat>${cStat}</cStat></infEvento></retEventoCTe></procEventoCTe>`;
    expect(lerNfe(ev("135"))).toEqual({
      tipo: "cancelamento",
      chave: chaveCte,
    });
    expect(() => lerNfe(ev("217"))).toThrow(/SEFAZ/);
  });

  test("hostile CT-e fails fast", () => {
    const inicio = Date.now();
    expect(() =>
      lerNfe(`<infCte Id="CTe${"1".repeat(44)}">${"<toma4>".repeat(200_000)}`),
    ).toThrow();
    expect(Date.now() - inicio).toBeLessThan(1000);
  });
});

describe("nota emitida pelo CNPJ", () => {
  // Bling's documented example key, check digit included.
  const real = "42260290209032000194550010012900751642381235";

  test("the issuer comes from the key, check digit checked", () => {
    expect(emitenteDaChave(real)).toBe("90209032000194");
    expect(emitenteDaChave(`${real.slice(0, 43)}6`)).toBeNull();
    // One digit of the CNPJ changed: the check digit no longer matches.
    expect(emitenteDaChave(real.replace("90209032", "90209033"))).toBeNull();
    // A NFC-e (modelo 65), valid in itself, and garbage.
    expect(
      emitenteDaChave("35250145752681000182650010000266371238060760"),
    ).toBeNull();
    expect(emitenteDaChave("")).toBeNull();
  });

  const xml = (o: { amb?: string; tpNF?: string; emit?: string } = {}) =>
    xmlNfe({ emit: o.emit ?? "90209032000194", tpNF: o.tpNF })
      .replace(/Id="NFe\w{44}"/, `Id="NFe${real}"`)
      .replace("<ide>", `<ide><tpAmb>${o.amb ?? "1"}</tpAmb>`)
      .replace(
        "<infProt>",
        `<infProt><tpAmb>${o.amb ?? "1"}</tpAmb><chNFe>${real}</chNFe>`,
      );

  test("only saída, production, authorized, of this CNPJ and key", () => {
    const cnpj = "90209032000194";
    expect(nfeEmitidaPor(xml(), real, cnpj)).toBe(true);
    expect(nfeEmitidaPor(xml({ amb: "2" }), real, cnpj)).toBe(false);
    expect(nfeEmitidaPor(xml({ tpNF: "0" }), real, cnpj)).toBe(false);
    expect(nfeEmitidaPor(xml({ emit: "11222333000181" }), real, cnpj)).toBe(
      false,
    );
    expect(nfeEmitidaPor(xml(), real, "11222333000181")).toBe(false);
    // No authorization, no environment, not a NF-e.
    expect(
      nfeEmitidaPor(xml().replace("<cStat>100", "<cStat>110"), real, cnpj),
    ).toBe(false);
    expect(
      nfeEmitidaPor(xml().replaceAll("<tpAmb>1</tpAmb>", ""), real, cnpj),
    ).toBe(false);
    expect(nfeEmitidaPor("<x/>", real, cnpj)).toBe(false);
  });
});
