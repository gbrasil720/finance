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
import { toast } from "sonner";
import { client } from "@/utils/orpc";
import { Retry, useAction } from "../company/common";
import { Footer, Modal } from "../company/modal";
import { CopyValue } from "./guide";

const webhooks = client.integracao.webhooks;
type Webhook = Awaited<ReturnType<typeof webhooks.listar>>[number];

function WebhookDialog({
  target,
  close,
  refresh,
}: {
  target: Webhook | "new";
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
          <AlertDialogTitle>Remover webhook?</AlertDialogTitle>
          <AlertDialogDescription>
            A URL {target.url} deixará de receber alterações de títulos. Esta
            ação é irreversível.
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
                  await webhooks.remover({ id: target.id });
                  refresh();
                  close();
                })
              }
            >
              Remover webhook
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    );
  return (
    <Modal
      busy={busy}
      close={close}
      title={secret ? "Webhook criado" : "Novo webhook"}
    >
      {secret ? (
        <>
          <p>
            Copie o segredo e guarde-o em um local seguro. Ele não será exibido
            novamente.
          </p>
          <CopyValue value={secret} />
          <Button onClick={close}>Fechar</Button>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const url = String(
              new FormData(event.currentTarget).get("url"),
            ).trim();
            void run(async () => {
              const { segredo } = await webhooks.criar({ url });
              setSecret(segredo);
              refresh();
            });
          }}
        >
          <label>
            URL pública do webhook
            <Input
              name="url"
              type="url"
              required
              placeholder="https://erp.exemplo.com/webhook"
            />
          </label>
          {feedback}
          <Footer busy={busy} label="Criar webhook" />
        </form>
      )}
    </Modal>
  );
}

export function Webhooks({ company }: { company: string }) {
  const query = useQuery({
    queryKey: ["integracao", "webhooks", company],
    queryFn: () => webhooks.listar(),
  });
  const [target, setTarget] = useState<Webhook | "new" | null>(null);
  return (
    <Card className="panel">
      <div className="line">
        <h2>Webhooks</h2>
        <Button onClick={() => setTarget("new")}>Novo webhook</Button>
      </div>
      {query.isPending ? (
        <Skeleton className="h-16" />
      ) : query.isError ? (
        <Retry />
      ) : query.data.length === 0 ? (
        <p>
          Cadastre uma URL para receber alterações de títulos no seu sistema.
        </p>
      ) : (
        query.data.map((hook) => (
          <Endpoint key={hook.id} hook={hook} remove={() => setTarget(hook)} />
        ))
      )}
      {target && (
        <WebhookDialog
          target={target}
          close={() => setTarget(null)}
          refresh={() => void query.refetch()}
        />
      )}
    </Card>
  );
}

function Endpoint({ hook, remove }: { hook: Webhook; remove: () => void }) {
  const { busy, run, feedback } = useAction();
  const failed = hook.falhas > 0;
  const last = hook.ultimaEntregaEm;
  return (
    <div className="line min-w-0 border-t pt-4">
      <div className="min-w-0 flex-[1_1_240px]">
        <div className="truncate font-medium" title={hook.url}>
          {hook.url}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-1 text-xs ${failed ? "bg-red-50 text-red-800" : last ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-600"}`}
          >
            {failed
              ? "Falhando"
              : last
                ? "Funcionando"
                : "Aguardando alterações"}
          </span>
          {last && <p>Última entrega em {last.toLocaleString("pt-BR")}</p>}
        </div>
        {failed && (
          <div className="mt-1 text-sm [overflow-wrap:anywhere] text-red-800">
            {hook.ultimoErro}
          </div>
        )}
        {feedback}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const result = await webhooks.testar({ id: hook.id });
              if (result.ok) toast.success(`Recebido (HTTP ${result.status})`);
              else
                toast.error(
                  result.erro || `Falha na entrega (HTTP ${result.status})`,
                );
            })
          }
        >
          {busy ? "Testando…" : "Testar"}
        </Button>
        <Button variant="outline" disabled={busy} onClick={remove}>
          Remover
        </Button>
      </div>
    </div>
  );
}
