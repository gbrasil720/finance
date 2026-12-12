import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@gestor-financeiro/ui/components/alert-dialog";
import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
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
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Retry, useAction } from "../company/common";
import { api, iso, Money, useRefresh } from "./shared";

type Entry = Awaited<ReturnType<typeof api.extrato>>["movimentos"][number];
const presets = ["Este mês", "Mês passado", "Últimos 30 dias"] as const;
function period(preset: (typeof presets)[number]) {
  const today = new Date();
  const y = today.getFullYear();
  const m = today.getMonth();
  if (preset === "Últimos 30 dias")
    return { de: iso(new Date(y, m, today.getDate() - 29)), ate: iso(today) };
  const month = preset === "Este mês" ? m : m - 1;
  return {
    de: iso(new Date(y, month, 1)),
    ate: iso(new Date(y, month + 1, 0)),
  };
}
export function Statement({
  company,
  id,
  write,
}: {
  company: string;
  id: string;
  write: boolean;
}) {
  const [range, setRange] = useState(() => period("Este mês"));
  const [entry, setEntry] = useState<Entry>();
  const { de, ate } = range;
  const error =
    !de || !ate
      ? "Preencha as duas datas."
      : de > ate
        ? "A data inicial deve vir antes da final."
        : Date.parse(ate) - Date.parse(de) > 366 * 86400000
          ? "Escolha um período de até um ano."
          : "";
  const query = useQuery({
    queryKey: ["tesouraria", company, id, range],
    queryFn: () => api.extrato({ contaId: id, de, ate }),
    enabled: !error,
  });
  const data = query.data;
  return (
    <>
      <Link className="mb-4 inline-block underline" to="/contas">
        Voltar às contas
      </Link>
      <h1>Extrato{data && ` · ${data.conta.nome}`}</h1>
      <Card className="panel">
        <div className="treasury-actions">
          {presets.map((label) => {
            const next = period(label);
            const selected = de === next.de && ate === next.ate;
            return (
              <Button
                key={label}
                aria-pressed={selected}
                variant={selected ? "default" : "outline"}
                onClick={() => setRange(next)}
              >
                {label}
              </Button>
            );
          })}
        </div>
        <div className="period-fields">
          <Label>
            De
            <Input
              type="date"
              value={de}
              onChange={(e) => setRange({ de: e.target.value, ate })}
            />
          </Label>
          <Label>
            Até
            <Input
              type="date"
              value={ate}
              onChange={(e) => setRange({ de, ate: e.target.value })}
            />
          </Label>
        </div>
        {error ? (
          <p role="alert">{error}</p>
        ) : query.isError ? (
          <Retry />
        ) : !data ? (
          <p>Carregando extrato…</p>
        ) : (
          <>
            <div className="line">
              <span>Saldo anterior</span>
              <Money value={data.saldoAnterior} />
            </div>
            {!data.movimentos.length ? (
              <p>Nenhum movimento neste período.</p>
            ) : (
              <div className="scroll ledger">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data</TableHead>
                      <TableHead>Descrição</TableHead>
                      <TableHead className="text-right">
                        Entrada / saída
                      </TableHead>
                      <TableHead className="text-right">Saldo</TableHead>
                      {write && (
                        <TableHead className="text-right">Ações</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.movimentos.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell>
                          <time dateTime={row.data}>
                            {row.data.split("-").reverse().join("/")}
                          </time>
                        </TableCell>
                        <TableCell>
                          {row.descricao}{" "}
                          {row.transferenciaId && (
                            <Badge variant="secondary">Transferência</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Money value={row.valor} flow />
                        </TableCell>
                        <TableCell className="text-right">
                          <span className="balance-label">Saldo </span>
                          <Money value={row.saldo} />
                        </TableCell>
                        {write && (
                          <TableCell className="text-right">
                            <Button
                              variant="destructive"
                              onClick={() => setEntry(row)}
                            >
                              Excluir
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <div className="line text-lg font-semibold">
              <span>Saldo final</span>
              <Money value={data.saldoFinal} />
            </div>
          </>
        )}
      </Card>
      {write && entry && (
        <Confirmation
          company={company}
          entry={entry}
          close={() => setEntry(undefined)}
        />
      )}
    </>
  );
}
function Confirmation({
  company,
  entry,
  close,
}: {
  company: string;
  entry: Entry;
  close: () => void;
}) {
  const { busy, run, feedback } = useAction();
  const refresh = useRefresh(company);
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <AlertDialogContent className="workspace modal">
        <AlertDialogTitle>
          {entry.transferenciaId
            ? "Excluir transferência?"
            : "Excluir movimento?"}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {entry.descricao} · <Money value={entry.valor} />.{" "}
          {entry.transferenciaId &&
            "A saída da conta de origem e a entrada na conta de destino serão excluídas. "}
          Esta ação não pode ser desfeita.
        </AlertDialogDescription>
        {feedback}
        <div className="line">
          <Button variant="outline" disabled={busy} onClick={close}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api.movimento.excluir({ id: entry.id });
                await refresh();
                close();
              })
            }
          >
            {busy ? "Excluindo…" : "Excluir"}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
