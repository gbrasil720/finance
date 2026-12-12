import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useState } from "react";
import { UserError, useAction } from "@/features/company/common";
import { parseCsv, template } from "./csv";
import { api, Modal } from "./shared";
export function Importer({ refresh }: { refresh: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Importar planilha
      </Button>
      {open && <Upload refresh={refresh} close={() => setOpen(false)} />}
    </>
  );
}
function Upload({
  refresh,
  close,
}: {
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const action = useAction();
  const [rows, setRows] = useState<ReturnType<typeof parseCsv>>([]);
  const [result, setResult] =
    useState<Awaited<ReturnType<typeof api.pessoa.importar>>>();
  return (
    <Modal title="Importar planilha" close={close} busy={action.busy}>
      {result ? (
        <div role="status">
          <strong>
            Importadas: {result.importadas} · Duplicadas: {result.duplicadas} ·
            Erros: {result.erros.length}
          </strong>
          <ul>
            {result.erros.map((e) => (
              <li key={e.linha}>
                Linha {e.linha + 1} — {e.motivo}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <p>
            No Excel, escolha “Salvar como CSV”. No Google Sheets, use “Arquivo
            &gt; Fazer download &gt; CSV”.
          </p>
          <p>
            Na coluna tipo, use cliente, fornecedor ou ambos. Mantenha o CPF ou
            CNPJ como texto para preservar zeros à esquerda.
          </p>
          <a
            className="underline"
            download="cadastros.csv"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${template}`)}`}
          >
            Baixar modelo CSV
          </a>
          <Label>
            Arquivo CSV (até 1.000 registros)
            <Input
              type="file"
              accept=".csv,text/csv"
              disabled={action.busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                setRows([]);
                if (file)
                  action.run(async () => {
                    const buffer = await file.arrayBuffer();
                    let text = new TextDecoder().decode(buffer);
                    if (text.includes("�"))
                      text = new TextDecoder("windows-1252").decode(buffer);
                    try {
                      setRows(parseCsv(text));
                    } catch (err) {
                      if (err instanceof Error)
                        throw new UserError(err.message);
                      throw err;
                    }
                  });
              }}
            />
          </Label>
          {!!rows.length && (
            <div className="min-w-0">
              <strong>Prévia · {rows.length} registro(s)</strong>
              {rows.slice(0, 4).map((row, i) => (
                <p className="wrap-anywhere" key={JSON.stringify([i, row])}>
                  {i + 2}.{" "}
                  {[
                    row.nome,
                    row.documento,
                    row.cliente
                      ? row.fornecedor
                        ? "Ambos"
                        : "Cliente"
                      : row.fornecedor
                        ? "Fornecedor"
                        : "Tipo inválido",
                    row.email,
                    row.telefone,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ))}
            </div>
          )}
        </>
      )}
      {action.feedback}
      <div className="line">
        <Button variant="outline" disabled={action.busy} onClick={close}>
          {result ? "Fechar" : "Cancelar"}
        </Button>
        {!result && (
          <Button
            disabled={!rows.length || action.busy}
            onClick={() =>
              action.run(async () => {
                setResult(await api.pessoa.importar({ linhas: rows }));
                await refresh();
              })
            }
          >
            Importar
          </Button>
        )}
      </div>
    </Modal>
  );
}
