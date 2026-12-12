// Client-safe OFX reader (SGML 1.x and XML 2.x), used by the web importer.

export type LinhaOfx = {
  data: string; // YYYY-MM-DD
  valor: number; // centavos, negative = saída
  descricao: string;
  fitid: string | null;
};

/** "-1.234,56", "1234.5", "-12" → centavos, without floating point. */
export function centavosDe(texto: string): number | null {
  const t = texto.trim().replace(/\s/g, "");
  const m = /^([+-]?)(\d{1,3}(?:[.,]\d{3})*|\d+)(?:[.,](\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const [, sinal, inteiro = "", frac = ""] = m;
  const n =
    Number(inteiro.replace(/[.,]/g, "")) * 100 + Number(frac.padEnd(2, "0"));
  return sinal === "-" ? -n : n;
}

const campo = (bloco: string, tag: string) =>
  new RegExp(`<${tag}>([^<\\r\\n]*)`, "i").exec(bloco)?.[1]?.trim() ?? "";

const decodificar = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** Reads the transactions of an OFX statement. Throws when it finds none. */
export function lerOfx(texto: string) {
  const blocos = texto.split(/<STMTTRN>/i).slice(1);
  const linhas: LinhaOfx[] = [];
  for (const b of blocos) {
    const bloco = b.split(/<\/STMTTRN>/i)[0] ?? "";
    const dt = /^(\d{4})(\d{2})(\d{2})/.exec(campo(bloco, "DTPOSTED"));
    const valor = centavosDe(campo(bloco, "TRNAMT"));
    if (!dt || valor === null || valor === 0) continue;
    const memo = campo(bloco, "MEMO");
    const nome = campo(bloco, "NAME");
    linhas.push({
      data: `${dt[1]}-${dt[2]}-${dt[3]}`,
      valor,
      descricao: decodificar(
        [nome, memo].filter(Boolean).join(" - ") || "Sem descrição",
      ).slice(0, 200),
      fitid: campo(bloco, "FITID").slice(0, 100) || null,
    });
  }
  if (!linhas.length)
    throw new Error("Nenhum lançamento encontrado no arquivo OFX");
  return linhas;
}
