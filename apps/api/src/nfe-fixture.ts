/** Test fixture: a minimal authorized NF-e (procNFe) and its access key. */
export function nfeDeTeste(
  cnpj: string,
  o: { tpAmb?: string; tpNF?: string; numero?: number } = {},
) {
  const base = `352612${cnpj}55001${String(o.numero ?? 1).padStart(9, "0")}100000042`;
  const soma = [...base]
    .reverse()
    .reduce((s, d, i) => s + Number(d) * (2 + (i % 8)), 0);
  const resto = soma % 11;
  const chave = `${base}${resto < 2 ? 0 : 11 - resto}`;
  const tpAmb = o.tpAmb ?? "1";
  const xml = `<nfeProc versao="4.00"><NFe><infNFe Id="NFe${chave}" versao="4.00"><ide><mod>55</mod><serie>1</serie><nNF>1</nNF><dhEmi>2026-12-10T10:00:00-03:00</dhEmi><tpNF>${o.tpNF ?? "1"}</tpNF><tpAmb>${tpAmb}</tpAmb></ide><emit><CNPJ>${cnpj}</CNPJ><xNome>Empresa</xNome></emit><dest><CNPJ>99888777000166</CNPJ><xNome>Cliente</xNome></dest><det nItem="1"><prod><xProd>Item</xProd><vProd>10.00</vProd></prod></det><total><ICMSTot><vProd>10.00</vProd><vNF>10.00</vNF></ICMSTot></total></infNFe></NFe><protNFe><infProt><tpAmb>${tpAmb}</tpAmb><chNFe>${chave}</chNFe><cStat>100</cStat></infProt></protNFe></nfeProc>`;
  return { chave, xml };
}
