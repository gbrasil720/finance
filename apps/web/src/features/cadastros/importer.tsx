import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@gestor-financeiro/ui/components/table";
import { CircleAlert, CircleCheck, Copy } from "lucide-react";
import { useState } from "react";
import { UserError, useAction } from "@/features/company/common";
import { parseCsv, template } from "./csv";
import { api, formatDocument, Modal } from "./shared";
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
        <section className="import-panel grid gap-4" role="status">
          <div className="import-counts">
            <div className="import-ok">
              <CircleCheck />
              <strong>{result.importadas}</strong>Importadas
            </div>
            <div className="import-skip">
              <Copy />
              <strong>{result.duplicadas}</strong>Já existiam
            </div>
            <div className="import-error">
              <CircleAlert />
              <strong>{result.erros.length}</strong>Erros
            </div>
          </div>
          {result.duplicadas > 0 && (
            <p>
              Linhas já cadastradas foram ignoradas (mesmo CPF/CNPJ ou, sem
              documento, mesmo nome).
            </p>
          )}
          {!result.duplicadas && !result.erros.length && (
            <strong>Todos os cadastros foram importados com sucesso.</strong>
          )}
          {!!result.erros.length && (
            <>
              <strong>Linhas para corrigir</strong>
              <ul className="import-issues">
                {result.erros.map(({ linha, motivo }) => {
                  const row = rows[linha - 1];
                  return (
                    <li key={linha}>
                      <strong>
                        Linha {linha + 1} · {row?.nome || "Sem nome"}
                      </strong>
                      {row?.documento && (
                        <div>{formatDocument(row.documento)}</div>
                      )}
                      <div className="import-reason">{motivo}</div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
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
          {!!rows.length && <Preview rows={rows} />}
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

function Preview({ rows }: { rows: ReturnType<typeof parseCsv> }) {
  // Spreadsheet line numbers: data row index + 2 (header is line 1).
  const invalid = rows.flatMap((row, i) =>
    !row.nome || !(row.cliente || row.fornecedor) ? [i + 2] : [],
  );
  return (
    <section className="import-panel grid gap-2">
      <strong>
        Prévia · {rows.length} {rows.length === 1 ? "registro" : "registros"}
      </strong>
      {invalid.length > 0 && (
        <div className="import-reason" role="status">
          {invalid.length === 1 ? "Linha" : "Linhas"} com nome ausente ou tipo
          inválido: {invalid.join(", ")}. Corrija o CSV e selecione o arquivo
          novamente ou prossiga com a importação parcial.
        </div>
      )}
      <div className="scroll import-preview">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Linha</TableHead>
              <TableHead>Nome</TableHead>
              <TableHead>CPF/CNPJ</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Contato</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, i) => {
              const tipo = row.cliente
                ? row.fornecedor
                  ? "Ambos"
                  : "Cliente"
                : row.fornecedor
                  ? "Fornecedor"
                  : null;
              return (
                <TableRow
                  key={JSON.stringify([i, row.nome])}
                  data-invalid={!row.nome || !tipo}
                >
                  <TableCell data-label="Linha">{i + 2}</TableCell>
                  <TableCell data-label="Nome">
                    {row.nome || (
                      <strong className="import-reason">Nome ausente</strong>
                    )}
                  </TableCell>
                  <TableCell data-label="CPF/CNPJ">
                    {formatDocument(row.documento) || "—"}
                  </TableCell>
                  <TableCell data-label="Tipo">
                    {tipo || (
                      <strong className="import-reason">Tipo inválido</strong>
                    )}
                  </TableCell>
                  <TableCell data-label="Contato">
                    <div>
                      {row.email}
                      {row.email && row.telefone && <br />}
                      {row.telefone || (!row.email && "—")}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
