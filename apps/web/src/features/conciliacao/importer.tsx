import { type LinhaOfx, lerOfx } from "@gestor-financeiro/auth/ofx";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { CircleCheck, Copy, Upload } from "lucide-react";
import { useState } from "react";
import { UserError, useAction } from "../company/common";
import { Modal } from "../company/modal";
import { Money } from "../tesouraria/shared";
import { Mapping, preview, type Sheet, statement } from "./csv";
import { api, type Context, total, useSync } from "./shared";
import "../cadastros/records.css";
export function Importer(props: Context) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Upload />
        Importar extrato
      </Button>
      {open && <FileDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}
function FileDialog(props: Context & { close: () => void }) {
  const action = useAction();
  const sync = useSync(props);
  const [sheet, setSheet] = useState<Sheet>();
  const [ofx, setRows] = useState<LinhaOfx[]>([]);
  const { rows, errors } = sheet ? preview(sheet) : { rows: ofx, errors: [] };
  const [result, setResult] =
    useState<Awaited<ReturnType<typeof api.importar>>>();
  async function read(file: File) {
    const buffer = await file.arrayBuffer();
    let text = new TextDecoder().decode(buffer);
    if (/^(CHARSET:\s*1252|ENCODING:\s*USASCII)/im.test(text))
      text = new TextDecoder("windows-1252").decode(buffer);
    try {
      if (/\.csv$/i.test(file.name))
        return setSheet(
          statement(
            text.includes("�")
              ? new TextDecoder("windows-1252").decode(buffer)
              : text,
          ),
        );
      if (!/\.ofx$/i.test(file.name))
        throw new Error("Selecione um arquivo OFX ou CSV.");
      const lines = lerOfx(text);
      if (lines.length > 5000)
        throw new Error("Importe até 5.000 linhas por vez.");
      setRows(lines);
    } catch (error) {
      if (error instanceof Error) throw new UserError(error.message);
      throw error;
    }
  }
  const incoming = rows.filter((r) => r.valor > 0);
  const outgoing = rows.filter((r) => r.valor < 0);
  return (
    <Modal title="Importar extrato" close={props.close} busy={action.busy}>
      <section className="import-panel grid gap-4">
        {result ? (
          <div
            role="status"
            className="import-counts"
            style={{ gridTemplateColumns: "1fr 1fr" }}
          >
            <div className="import-ok">
              <CircleCheck />
              <strong>{result.importadas}</strong>novas
            </div>
            <div className="import-skip">
              <Copy />
              <strong>{result.duplicadas}</strong>já importadas antes
            </div>
          </div>
        ) : (
          <>
            <Label>
              Arquivo OFX ou CSV · até 5.000 linhas
              <Input
                type="file"
                accept=".ofx,.csv"
                disabled={action.busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  setRows([]);
                  setSheet(undefined);
                  if (file) action.run(() => read(file));
                }}
              />
            </Label>
            {sheet && <Mapping sheet={sheet} change={setSheet} />}
            {errors.length > 0 && (
              <div role="status" className="import-reason">
                {!!rows.length && (
                  <p>
                    Somente as {rows.length} linhas válidas serão importadas.
                  </p>
                )}
                <ul className="import-issues">
                  {errors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              </div>
            )}
            {!!rows.length && (
              <>
                <strong>Prévia do extrato</strong>
                {[incoming, outgoing].map((group) => (
                  <div className="line" key={group === incoming ? "in" : "out"}>
                    <span>
                      {group.length} {group === incoming ? "entrada" : "saída"}
                      {group.length === 1 ? "" : "s"}
                    </span>
                    <Money value={total(group)} flow />
                  </div>
                ))}
              </>
            )}
          </>
        )}
        {action.feedback}
        <div className="line">
          <Button
            variant="outline"
            disabled={action.busy}
            onClick={props.close}
          >
            {result ? "Fechar" : "Cancelar"}
          </Button>
          {!result && (
            <Button
              disabled={action.busy || !rows.length}
              onClick={() =>
                action.run(async () => {
                  setResult(
                    await api.importar({
                      contaId: props.contaId,
                      linhas: rows,
                    }),
                  );
                  await sync();
                })
              }
            >
              Importar
            </Button>
          )}
        </div>
      </section>
    </Modal>
  );
}
