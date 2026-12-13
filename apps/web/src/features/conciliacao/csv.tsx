import { centavosDe, type LinhaOfx } from "@gestor-financeiro/auth/ofx";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { z } from "zod";
import { csvRecords } from "../cadastros/csv";

const labels = ["Data", "Descrição", "Valor", "Débito", "Crédito"];
const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function statement(text: string) {
  const [headers, ...records] = csvRecords(text);
  if (!headers || !records.length || records.length > 5000)
    throw new Error("Selecione um CSV com cabeçalho e 1 a 5.000 linhas.");
  const columns = labels.map((label) =>
    headers.findIndex((h) => normalize(h) === normalize(label)),
  );
  return { headers, records, columns, split: columns[2] === -1 };
}
export type Sheet = ReturnType<typeof statement>;
const date = z.iso.date();
export function preview({ headers, records, columns, split }: Sheet) {
  const rows: LinhaOfx[] = [];
  const errors: string[] = [];
  const fields = columns.filter((_, i) => i < 2 || (split ? i > 2 : i === 2));
  if (fields.includes(-1) || new Set(fields).size !== fields.length)
    return { rows, errors: ["Escolha uma coluna diferente para cada campo."] };
  records.forEach((row, i) => {
    const [raw = "", descricao = "", amount = "", debit = "", credit = ""] =
      columns.map((c) => row[c]);
    const data = raw.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$2-$1");
    const d = centavosDe(debit || "0");
    const c = centavosDe(credit || "0");
    const valor = split
      ? d === null || c === null || (d && c)
        ? null
        : Math.abs(c) - Math.abs(d)
      : centavosDe(amount);
    const fail = (reason: string) => errors.push(`Linha ${i + 2} · ${reason}`);
    if (row.length !== headers.length) fail("Quantidade de colunas incorreta.");
    else if (!date.safeParse(data).success) fail("Data inválida.");
    else if (!descricao || descricao.length > 200)
      fail("Descrição deve ter de 1 a 200 caracteres.");
    else if (!valor || Math.abs(valor) > 1e12)
      fail(
        split
          ? "Informe apenas um débito ou crédito válido."
          : "Valor inválido ou zerado.",
      );
    else rows.push({ data, descricao, valor, fitid: null });
  });
  return { rows, errors };
}
export function Mapping({
  sheet,
  change,
}: {
  sheet: Sheet;
  change: (s: Sheet) => void;
}) {
  return (
    <>
      <p>
        Use datas em dd/mm/aaaa ou aaaa-mm-dd. Confira as colunas antes de
        importar.
      </p>
      <Label>
        Formato dos valores
        <Select
          aria-label="Formato dos valores"
          value={sheet.split ? "split" : "single"}
          onValueChange={(v) => change({ ...sheet, split: v === "split" })}
        >
          <SelectItem value="single">Valor com sinal</SelectItem>
          <SelectItem value="split">Débito e crédito separados</SelectItem>
        </Select>
      </Label>
      <div className="grid gap-3 sm:grid-cols-2">
        {labels.map((label, i) =>
          i < 2 || (sheet.split ? i > 2 : i === 2) ? (
            <Label className="min-w-0 grid-cols-1" key={label}>
              {label}
              <Select
                aria-label={label}
                value={String(sheet.columns[i])}
                onValueChange={(v) =>
                  change({
                    ...sheet,
                    columns: sheet.columns.map((c, j) =>
                      j === i ? Number(v) : c,
                    ),
                  })
                }
              >
                <SelectItem value="-1">Selecionar coluna</SelectItem>
                {sheet.headers.map((h, j) => (
                  <SelectItem key={`${j}-${h}`} value={String(j)}>
                    {j + 1} · {h}
                  </SelectItem>
                ))}
              </Select>
            </Label>
          ) : null,
        )}
      </div>
    </>
  );
}
