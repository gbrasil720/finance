import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@gestor-financeiro/ui/components/alert-dialog";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Skeleton } from "@gestor-financeiro/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { client } from "@/utils/orpc";
import { Retry, useAction } from "../company/common";
import { Footer, Modal } from "../company/modal";
import { CopyValue } from "./guide";

const keys = client.integracao.chaves;
type Key = Awaited<ReturnType<typeof keys.listar>>[number];

function KeyDialog({
  target,
  close,
  refresh,
}: {
  target: Key | "new";
  close: () => void;
  refresh: () => void;
}) {
  const { busy, run, feedback } = useAction();
  const [secret, setSecret] = useState("");
  if (target !== "new")
    return (
      <AlertDialog
        open
        onOpenChange={(open) => {
          if (!open && !busy) close();
        }}
      >
        <AlertDialogContent className="workspace modal [overflow-wrap:anywhere]">
          <AlertDialogTitle>Revogar chave?</AlertDialogTitle>
          <AlertDialogDescription>
            O ERP perderá imediatamente o acesso com a chave “{target.nome}” (
            {target.prefixo}…). Esta ação é irreversível.
          </AlertDialogDescription>
          {feedback}
          <div className="line">
            <AlertDialogClose
              disabled={busy}
              render={<Button variant="outline" />}
            >
              Cancelar
            </AlertDialogClose>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await keys.revogar({ id: target.id });
                  refresh();
                  close();
                })
              }
            >
              Revogar chave
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    );
  return (
    <Modal
      busy={busy}
      close={close}
      title={secret ? "Chave criada" : "Nova chave de API"}
    >
      {secret ? (
        <>
          <p>
            Copie a chave e guarde-a em um local seguro. Ela não será exibida
            novamente.
          </p>
          <CopyValue value={secret} />
          <Button onClick={close}>Fechar</Button>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const nome = String(
              new FormData(event.currentTarget).get("nome"),
            ).trim();
            void run(async () => {
              const { chave } = await keys.criar({ nome });
              setSecret(chave);
              refresh();
            });
          }}
        >
          <label>
            Nome da chave
            <Input
              name="nome"
              required
              pattern=".*\S.*"
              maxLength={80}
              placeholder="Ex.: ERP da matriz"
            />
          </label>
          {feedback}
          <Footer busy={busy} label="Criar chave" />
        </form>
      )}
    </Modal>
  );
}

export function Keys({ company }: { company: string }) {
  const query = useQuery({
    queryKey: ["integracao", "chaves", company],
    queryFn: () => keys.listar(),
  });
  const [target, setTarget] = useState<Key | "new" | null>(null);
  return (
    <Card className="panel">
      <div className="line">
        <h2>Chaves de API</h2>
        <Button onClick={() => setTarget("new")}>Nova chave</Button>
      </div>
      {query.isPending ? (
        <Skeleton className="h-16" />
      ) : query.isError ? (
        <Retry />
      ) : query.data.length === 0 ? (
        <p>Crie uma chave para conectar seu ERP.</p>
      ) : (
        query.data.map((k) => (
          <div className="line [overflow-wrap:anywhere]" key={k.id}>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <b>{k.nome}</b>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs ${k.revogadaEm ? "bg-stone-100 text-stone-600" : "bg-emerald-50 text-emerald-800"}`}
                >
                  {k.revogadaEm ? "Revogada" : "Ativa"}
                </span>
              </div>
              <p>
                <code>{k.prefixo}…</code> · Criada em{" "}
                {k.createdAt.toLocaleDateString("pt-BR")} ·{" "}
                {k.usadaEm
                  ? `Último uso em ${k.usadaEm.toLocaleString("pt-BR")}`
                  : "Nunca usada"}
              </p>
            </div>
            {!k.revogadaEm && (
              <Button variant="outline" onClick={() => setTarget(k)}>
                Revogar
              </Button>
            )}
          </div>
        ))
      )}
      {target && (
        <KeyDialog
          target={target}
          close={() => setTarget(null)}
          refresh={() => void query.refetch()}
        />
      )}
    </Card>
  );
}
