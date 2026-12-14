import { describe, expect, test } from "vitest";
import { ladoNfse, lerNfse } from "./nfse";

const chave = "35503082211222333000181000000000000126110000012345";
export const xmlNfse = (
  o: {
    chave?: string;
    prest?: string;
    toma?: string;
    tpRet?: string;
    cStat?: string;
    vServ?: string;
    vIss?: string;
    dCompet?: string;
    mun?: string;
    subst?: string;
  } = {},
) => `<?xml version="1.0" encoding="UTF-8"?>
<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.00"><infNFSe Id="NFS${o.chave ?? chave}">
<xLocEmi>São Paulo</xLocEmi><nNFSe>77</nNFSe><cLocIncid>${o.mun ?? "3550308"}</cLocIncid><xLocIncid>São Paulo</xLocIncid>
<cStat>${o.cStat ?? "100"}</cStat><dhProc>2026-11-10T10:00:00-03:00</dhProc>
<emit><CNPJ>${o.prest ?? "11222333000181"}</CNPJ><xNome>Padaria &amp; Cia</xNome><enderNac><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><UF>SP</UF></enderNac></emit>
<valores><vBC>${o.vServ ?? "1000.00"}</vBC><pAliqAplic>5.00</pAliqAplic><vISSQN>${o.vIss ?? "50.00"}</vISSQN><vLiq>935.00</vLiq></valores>
<DPS versao="1.00"><infDPS Id="DPS355030821122233300018100900000000000000001">
<tpAmb>1</tpAmb><dhEmi>2026-11-10T09:00:00-03:00</dhEmi><serie>900</serie><nDPS>1</nDPS><dCompet>${o.dCompet ?? "2026-11-05"}</dCompet>
${o.subst ? `<subst><chSubstda>${o.subst}</chSubstda><cMotivo>01</cMotivo></subst>` : ""}<prest><CNPJ>${o.prest ?? "11222333000181"}</CNPJ><regTrib><opSimpNac>1</opSimpNac></regTrib></prest>
<toma><CNPJ>${o.toma ?? "99888777000166"}</CNPJ><xNome>Cliente SA</xNome><end><endNac><cMun>3304557</cMun><CEP>20000000</CEP></endNac><xLgr>Av. B</xLgr><nro>200</nro><xBairro>Lapa</xBairro></end></toma>
<serv><locPrest><cLocPrestacao>3550308</cLocPrestacao></locPrest><cServ><cTribNac>170101</cTribNac><xDescServ>Assessoria</xDescServ></cServ></serv>
<valores><vServPrest><vServ>${o.vServ ?? "1000.00"}</vServ></vServPrest><vDescCondIncond><vDescIncond>100.00</vDescIncond><vDescCond>20.00</vDescCond></vDescCondIncond>
<trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>${o.tpRet ?? "1"}</tpRetISSQN><pAliq>5.00</pAliq></tribMun>
<tribFed><piscofins><CST>01</CST><vPis>6.50</vPis><vCofins>30.00</vCofins><tpRetPisCofins>1</tpRetPisCofins></piscofins><vRetCP>0.00</vRetCP><vRetIRRF>15.00</vRetIRRF><vRetCSLL>10.00</vRetCSLL></tribFed></trib></valores>
</infDPS></DPS></infNFSe></NFSe>`;

export const xmlCancelaNfse = (ch = chave, cod = "101101") =>
  `<evento versao="1.00"><infEvento Id="EVT${ch}${cod}001"><nSeqEvento>1</nSeqEvento><dhProc>2026-11-12T10:00:00-03:00</dhProc><pedRegEvento versao="1.00"><infPedReg Id="PRE${ch}${cod}001"><tpAmb>1</tpAmb><chNFSe>${ch}</chNFSe><nPedRegEvento>1</nPedRegEvento><e${cod}><xDesc>Cancelamento de NFS-e</xDesc><cMotivo>1</cMotivo></e${cod}></infPedReg></pedRegEvento></infEvento></evento>`;

describe("lerNfse", () => {
  test("reads service, ISS and federal withholdings", () => {
    const r = lerNfse(xmlNfse());
    if (r?.tipo !== "nfse") throw new Error("tipo");
    expect(r.nfse).toEqual({
      chave,
      numero: "77",
      serie: "900",
      competencia: "2026-11-05",
      emissao: "2026-11-10",
      prestador: {
        documento: "11222333000181",
        nome: "Padaria & Cia",
        cadastro: expect.objectContaining({
          codigoMunicipio: "3550308",
          endereco: "Rua A",
          uf: "SP",
        }),
      },
      tomador: {
        documento: "99888777000166",
        nome: "Cliente SA",
        cadastro: expect.objectContaining({
          codigoMunicipio: "3304557",
          endereco: "Av. B",
          numero: "200",
          bairro: "Lapa",
        }),
      },
      codigo: "170101",
      descricao: "Assessoria",
      municipio: "3550308",
      municipioNome: "São Paulo",
      valor: 100000,
      desconto: 10000, // only the unconditional one
      base: 100000,
      aliquota: 500,
      iss: 5000,
      retencao: "nao",
      irrf: 1500,
      csll: 1000,
      inss: 0,
      pis: 650,
      cofins: 3000,
      substituida: null,
    });
    expect(ladoNfse(r.nfse, "11222333000181")).toBe("saida");
    expect(ladoNfse(r.nfse, "99888777000166")).toBe("entrada");
    expect(ladoNfse(r.nfse, "00000000000191")).toBeNull();
  });

  test("no cLocIncid: falls back to cLocPrestacao; refused when ISS has neither", () => {
    const semIncid = xmlNfse().replace(/<cLocIncid>\d+<\/cLocIncid>/, "");
    const r = lerNfse(semIncid);
    expect(r?.tipo === "nfse" && r.nfse.municipio).toBe("3550308");
    const semNenhum = semIncid.replace(
      /<cLocPrestacao>\d+<\/cLocPrestacao>/,
      "",
    );
    expect(() => lerNfse(semNenhum)).toThrow(/sem município/);
    // No ISS (e.g. exempt): nothing to assess, the note is kept.
    expect(lerNfse(semNenhum.replace("<vISSQN>50.00</vISSQN>", ""))?.tipo).toBe(
      "nfse",
    );
  });

  test("a substitute NFS-e names the one it replaces", () => {
    const original = "1".repeat(50);
    const r = lerNfse(xmlNfse({ cStat: "101", subst: original }));
    expect(r?.tipo === "nfse" && r.nfse.substituida).toBe(original);
    expect(() => lerNfse(xmlNfse({ subst: "123" }))).toThrow(/substituída/);
  });

  test("alphanumeric CNPJ in the key and the parties", () => {
    const alfa = "355030822A1B2C3D4000193000000000000126110000012345";
    const r = lerNfse(
      xmlNfse({ chave: alfa, prest: "A1B2C3D4000193", toma: "12ABC34501DE35" }),
    );
    if (r?.tipo !== "nfse") throw new Error("tipo");
    expect(r.nfse.chave).toBe(alfa);
    expect(r.nfse.prestador.documento).toBe("A1B2C3D4000193");
    expect(r.nfse.tomador.documento).toBe("12ABC34501DE35");
    expect(ladoNfse(r.nfse, "12ABC34501DE35")).toBe("entrada");
    expect(lerNfse(xmlCancelaNfse(alfa))).toMatchObject({
      chave: alfa,
    });
  });

  test("withholding by the tomador", () => {
    const r = lerNfse(xmlNfse({ tpRet: "2" }));
    expect(r?.tipo === "nfse" && r.nfse.retencao).toBe("tomador");
  });

  test("not an NFS-e: null, so the NF-e reader runs", () => {
    expect(lerNfse("<nfeProc><infNFe/></nfeProc>")).toBeNull();
    expect(
      lerNfse(
        "<procEventoNFe><evento><infEvento><chNFe>1</chNFe></infEvento></evento></procEventoNFe>",
      ),
    ).toBeNull();
  });

  test("rejects unauthorized notes and bad keys", () => {
    expect(() => lerNfse(xmlNfse({ cStat: "999" }))).toThrow(/autorização/);
    expect(() => lerNfse(xmlNfse({ chave: "123" }))).toThrow(/Chave/);
    expect(() => lerNfse(xmlNfse({ mun: "SP" }))).toThrow(/Município/);
  });

  test("cancellation events", () => {
    expect(lerNfse(xmlCancelaNfse())).toEqual({ tipo: "cancelamento", chave });
    expect(lerNfse(xmlCancelaNfse(chave, "105102"))).toEqual({
      tipo: "cancelamento",
      chave,
    });
    expect(() => lerNfse(xmlCancelaNfse(chave, "202201"))).toThrow(
      /não é cancelamento/,
    );
    // A bare request, not registered by the Sefin.
    expect(() =>
      lerNfse(
        `<pedRegEvento><infPedReg><chNFSe>${chave}</chNFSe><e101101/></infPedReg></pedRegEvento>`,
      ),
    ).toThrow(/registro/);
  });

  test("hostile files fail fast (no regex backtracking)", () => {
    const inicio = Date.now();
    for (const lixo of [
      `<infNFSe Id="NFS${"1".repeat(50)}">${"<DPS> ".repeat(80_000)}`,
      "<infNFSe>".repeat(200_000),
      `<infPedReg${" a".repeat(400_000)}`,
      `<infNFSe Id="NFS${"1".repeat(50)}"><cStat>100</cStat><DPS><infDPS><dCompet>2026-11-01</dCompet>${"<valores><tribMun>".repeat(100_000)}</infDPS></DPS></infNFSe>`,
    ]) {
      // Either refused or not an NFS-e; never a note, never slow.
      let r: unknown = null;
      try {
        r = lerNfse(lixo);
      } catch {}
      expect(r).toBeNull();
    }
    expect(Date.now() - inicio).toBeLessThan(1000);
  });
});
