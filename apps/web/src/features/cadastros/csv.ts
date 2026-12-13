export const template = "nome;documento;tipo;email;telefone\r\n";
export function csvRecords(text: string) {
  const source = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trimEnd();
  const separator = source.split("\n", 1)[0]?.includes(";") ? ";" : ",";
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i <= source.length; i++) {
    const c = source[i] ?? "\n";
    if (c === '"') {
      if (quoted && source[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === separator || c === "\n")) {
      row.push(field.trim());
      field = "";
      if (c === "\n") {
        records.push(row);
        row = [];
      }
    } else field += c;
  }
  if (quoted) throw new Error("Há aspas sem fechamento na planilha.");
  return records;
}
export function parseCsv(text: string) {
  const records = csvRecords(text);
  const headers = records.shift()?.map((h) => h.toLowerCase()) ?? [];
  if (!headers.includes("nome") || !headers.includes("tipo"))
    throw new Error("Inclua as colunas nome e tipo no cabeçalho.");
  if (!records.length || records.length > 1000)
    throw new Error("Selecione um CSV com 1 a 1.000 linhas de dados.");
  return records.map((fields, index) => {
    if (fields.length !== headers.length)
      throw new Error(`Confira a quantidade de colunas na linha ${index + 2}.`);
    const values = Object.fromEntries(
      headers.map((key, i) => [key, fields[i] ?? ""]),
    );
    const tipo = values.tipo?.toLowerCase();
    return {
      nome: values.nome,
      documento:
        values.documento || values["cpf/cnpj"] || values.cpf || values.cnpj,
      email: values.email,
      telefone: values.telefone,
      cliente: tipo === "cliente" || tipo === "ambos",
      fornecedor: tipo === "fornecedor" || tipo === "ambos",
    };
  });
}
