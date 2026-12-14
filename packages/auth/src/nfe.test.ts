import { describe, expect, test } from "vitest";
import { ladoDaEmpresa, lerNfe } from "./nfe";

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
<IPI><IPITrib><vIPI>50.00</vIPI></IPITrib></IPI><PIS><PISAliq><vPIS>6.50</vPIS></PISAliq></PIS><COFINS><COFINSAliq><vCOFINS>30.00</vCOFINS></COFINSAliq></COFINS></imposto></det>
<det nItem="2"><prod><xProd>Fermento</xProd><NCM>21021090</NCM><CFOP>5102</CFOP><vProd>200.00</vProd><indTot>0</indTot></prod>
<imposto><ICMS><ICMSSN102><CSOSN>102</CSOSN></ICMSSN102></ICMS></imposto></det>
<total><ICMSTot><vBC>1000.00</vBC><vICMS>180.00</vICMS><vST>0.00</vST><vProd>1200.00</vProd><vIPI>50.00</vIPI><vPIS>6.50</vPIS><vCOFINS>30.00</vCOFINS><vNF>1250.00</vNF></ICMSTot></total>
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
      }),
      // indTot=0: kept out of the products total.
      expect.objectContaining({
        n: 2,
        cst: "102",
        icms: 0,
        valor: 20000,
        incluiTotal: false,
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
