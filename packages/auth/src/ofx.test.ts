import { describe, expect, test } from "vitest";
import { centavosDe, lerOfx } from "./ofx";

test("centavosDe parses Brazilian and dotted amounts", () => {
  expect(centavosDe("-1.234,56")).toBe(-123456);
  expect(centavosDe("1234.5")).toBe(123450);
  expect(centavosDe("1,234.56")).toBe(123456);
  expect(centavosDe("12")).toBe(1200);
  expect(centavosDe("abc")).toBeNull();
});

describe("lerOfx", () => {
  test("SGML 1.x without closing tags", () => {
    const ofx = `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261205120000[-3:BRT]
<TRNAMT>-45.90
<FITID>A1
<MEMO>TARIFA PACOTE SERVICOS
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261206
<TRNAMT>1840,00
<FITID>A2
<NAME>PIX RECEBIDO
<MEMO>CAFE AURORA &amp; CIA
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    expect(lerOfx(ofx)).toEqual([
      {
        data: "2026-12-05",
        valor: -4590,
        descricao: "TARIFA PACOTE SERVICOS",
        fitid: "A1",
      },
      {
        data: "2026-12-06",
        valor: 184000,
        descricao: "PIX RECEBIDO - CAFE AURORA & CIA",
        fitid: "A2",
      },
    ]);
  });

  test("XML 2.x with closing tags", () => {
    const ofx = `<?xml version="1.0"?><OFX><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261210</DTPOSTED><TRNAMT>-312.00</TRNAMT><FITID>X9</FITID><MEMO>BOLETO TRIGO BOM</MEMO></STMTTRN></OFX>`;
    expect(lerOfx(ofx)).toEqual([
      {
        data: "2026-12-10",
        valor: -31200,
        descricao: "BOLETO TRIGO BOM",
        fitid: "X9",
      },
    ]);
  });

  test("rejects files without transactions", () => {
    expect(() => lerOfx("<OFX></OFX>")).toThrow(/Nenhum lançamento/);
  });
});
