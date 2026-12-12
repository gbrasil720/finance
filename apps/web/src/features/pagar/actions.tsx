import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@gestor-financeiro/ui/components/alert-dialog";
import { Button } from "@gestor-financeiro/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@gestor-financeiro/ui/components/dropdown-menu";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Retry, useAction } from "../company/common";
import { Footer, Modal } from "../company/modal";
import {
  type DialogProps,
  iso,
  Money,
  api as treasury,
} from "../tesouraria/shared";
import { api, type Bill, type Props, total, useRefresh } from "./shared";
export type Operation = {
  kind: "Pagar" | "Aprovar" | "Estornar" | "Cancelar";
  rows: Bill[];
};
export function isOpen(row: Bill) {
  return row.status !== "paga" && row.status !== "cancelada";
}
export function Menu({
  row,
  rights,
  edit,
  start,
}: {
  row: Bill;
  rights: Props;
  edit: () => void;
  start: (op: Operation) => void;
}) {
  const open = isOpen(row);
  const pending = row.status === "aprovacao";
  const actions: Operation["kind"][] = [];
  if (open && rights.write && !pending) actions.push("Pagar");
  if (pending && rights.approve) actions.push("Aprovar");
  if (open && rights.edit) actions.push("Cancelar");
  if (row.status === "paga" && rights.edit) actions.push("Estornar");
  if (!actions.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" aria-label={`Ações de ${row.descricao}`} />
        }
      >
        •••
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {open && rights.edit && (
          <DropdownMenuItem onClick={edit}>Editar</DropdownMenuItem>
        )}
        {actions.map((kind) => (
          <DropdownMenuItem
            key={kind}
            onClick={() => start({ kind, rows: [row] })}
          >
            {kind}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
export function ActionDialog({
  company,
  close,
  operation,
}: { operation: Operation } & DialogProps) {
  const { kind, rows } = operation;
  const { busy, run, feedback } = useAction();
  const refresh = useRefresh(company);
  const [account, select] = useState("");
  const query = useQuery({
    queryKey: ["tesouraria", company, "contas"],
    queryFn: () => treasury.conta.listar({ incluirInativos: true }),
    enabled: kind === "Pagar",
  });
  const accounts = query.data?.filter((a) => a.ativo) ?? [];
  const planned = rows[0]?.contaFinanceiraId;
  const suggested = accounts.find(
    (a) =>
      a.id === planned && rows.every((r) => r.contaFinanceiraId === planned),
  );
  const contaFinanceiraId = account || suggested?.id || accounts[0]?.id;
  const ids = rows.map((r) => r.id);
  const summary = (
    <strong className="pay-description">
      {rows.length === 1 ? rows[0]?.descricao : `${rows.length} contas`} ·{" "}
      <Money value={total(rows)} />
    </strong>
  );
  async function finish() {
    await refresh();
    close();
  }
  if (kind === "Pagar")
    return (
      <Modal title="Pagar contas" close={close} busy={busy}>
        {summary}
        {query.isError ? (
          <Retry />
        ) : query.isPending ? (
          <p>Carregando contas…</p>
        ) : !contaFinanceiraId ? (
          <>
            <p>Cadastre uma conta bancária ativa para pagar.</p>
            <Button variant="outline" onClick={close}>
              Voltar
            </Button>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const data = String(
                new FormData(event.currentTarget).get("data"),
              );
              run(async () => {
                await api.pagar({ ids, contaFinanceiraId, data });
                await finish();
              });
            }}
          >
            <Label>
              Conta financeira
              <Select
                aria-label="Conta financeira"
                value={contaFinanceiraId}
                onValueChange={select}
              >
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.nome}
                  </SelectItem>
                ))}
              </Select>
            </Label>
            <Label>
              Data do pagamento
              <Input required name="data" type="date" defaultValue={iso()} />
            </Label>
            {feedback}
            <Footer label="Pagar" busy={busy} />
          </form>
        )}
      </Modal>
    );
  const first = rows[0];
  if (!first) return null;
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <AlertDialogContent className="workspace modal">
        <AlertDialogTitle>
          {kind}{" "}
          {kind === "Estornar"
            ? "pagamento"
            : rows.length === 1
              ? "conta"
              : "contas"}
          ?
        </AlertDialogTitle>
        <AlertDialogDescription className="pay-description">
          {summary}
          <br />
          {kind === "Estornar"
            ? "A saída será estornada e a conta voltará a ficar aberta."
            : kind === "Cancelar"
              ? "A conta sairá da agenda de pagamentos."
              : "A aprovação libera o pagamento."}
        </AlertDialogDescription>
        {feedback}
        <div className="line">
          <Button variant="outline" disabled={busy} onClick={close}>
            Voltar
          </Button>
          <Button
            disabled={busy}
            variant={kind === "Aprovar" ? "default" : "destructive"}
            onClick={() =>
              run(async () => {
                if (kind === "Aprovar") await api.aprovar({ ids });
                else if (kind === "Cancelar")
                  await api.cancelar({ id: first.id });
                else await api.estornar({ id: first.id });
                await finish();
              })
            }
          >
            {kind}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
