import type { Recurso } from "@gestor-financeiro/auth/planos";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@gestor-financeiro/ui/components/alert-dialog";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { client } from "@/utils/orpc";
import { Retry, useAction } from "../company/common";
import { Fiscal } from "../company/icons";
import { currency } from "../tesouraria/shared";
import { daysLeft } from "./model";
import { useSubscription } from "./status";

const names: Record<Recurso, string> = {
  conciliacao: "Conciliação bancária",
  orcamento: "Orçamento",
  dre: "DRE e relatórios",
  aprovacao: "Aprovação de pagamentos",
  google: "Google Sheets e Looker Studio",
  api: "API e integração com ERP",
  fiscal: "Fiscal e tributário (add-on)",
};
const labels = {
  ativa: "Ativa",
  expirada: "Teste encerrado",
  cancelada: "Cancelada",
  inadimplente: "Pagamento pendente",
  teste: "Em teste",
};
const pill = "rounded-full bg-stone-100 px-3 py-1 text-xs font-medium";
export function SubscriptionPage({
  company,
  admin,
}: {
  company: string;
  admin: boolean;
}) {
  const { data, isError, refetch } = useSubscription();
  const action = useAction();
  const key = `checkout:${company}`;
  const [target, setTarget] = useState(() => sessionStorage.getItem(key));
  // The webhook can take longer than the polling window: keep waiting quietly.
  const [late, setLate] = useState(false);
  const confirmed =
    target === "fiscal"
      ? data?.fiscal.ativo
      : data?.status === "ativa" && data.plano === target;
  function dismiss() {
    sessionStorage.removeItem(key);
    setTarget(null);
    setLate(false);
  }
  useEffect(() => {
    if (!target) return;
    if (confirmed) {
      sessionStorage.removeItem(key);
      setTarget(null);
      setLate(false);
      return;
    }
    if (late) return;
    const timer = setTimeout(() => setLate(true), 30000);
    const interval = setInterval(() => refetch({ cancelRefetch: false }), 3000);
    return () => {
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, [confirmed, key, late, refetch, target]);
  if (!data) return isError ? <Retry /> : <p>Carregando assinatura…</p>;
  const { fiscal } = data;
  const until =
    fiscal.ate && fiscal.ate.getTime() > Date.now() ? fiscal.ate : null;
  const trial = data.status === "teste";
  const days = daysLeft(data.ate);
  const pending = !!target && !confirmed;
  return (
    <>
      <h1>Assinatura e planos</h1>
      <Card className="panel">
        <div className="line">
          <div className="flex flex-wrap items-center gap-3">
            <h2>{data.nome}</h2>
            <span className={pill}>
              {data.status === "teste"
                ? `${days} ${days === 1 ? "dia restante" : "dias restantes"}`
                : labels[data.status]}
            </span>
          </div>
          {admin && data.portal && (
            <Button
              variant="outline"
              disabled={action.busy}
              onClick={() =>
                action.run(async () => {
                  location.assign((await client.assinatura.portal()).url);
                })
              }
            >
              Gerenciar pagamento
            </Button>
          )}
        </div>
        {data.bloqueada ? (
          <p>
            Empresa em modo leitura. Você pode consultar os dados. Assine um
            plano para voltar a editar.
          </p>
        ) : data.status === "inadimplente" ? (
          <p>
            A cobrança no cartão falhou. A AbacatePay está tentando novamente.{" "}
            {admin &&
              data.portal &&
              "Use Gerenciar pagamento para atualizar o cartão."}
          </p>
        ) : data.status === "cancelada" && data.ate ? (
          <p>Acesso disponível até {data.ate.toLocaleDateString("pt-BR")}.</p>
        ) : null}
        <dl className="grid gap-4 border-t pt-4 sm:grid-cols-2">
          {(["usuarios", "contas"] as const).map((k) => (
            <div key={k} className="flex justify-between gap-4 text-sm">
              <dt>{k === "usuarios" ? "Usuários" : "Contas bancárias"}</dt>
              <dd className="font-medium tabular-nums">
                {data.uso[k]} / {data.limites[k] ?? "ilimitado"}
              </dd>
            </div>
          ))}
        </dl>
        {pending && !late && <p role="status">Confirmando pagamento…</p>}
        {pending && late && (
          <div role="status" className="flex flex-wrap items-center gap-3">
            <p>
              O pagamento ainda não foi confirmado. Isso pode levar alguns
              minutos.
            </p>
            <Button variant="outline" onClick={() => refetch()}>
              Verificar de novo
            </Button>
            <Button variant="ghost" onClick={dismiss}>
              Dispensar
            </Button>
          </div>
        )}
        {!admin && <p>Peça a um administrador para gerenciar a assinatura.</p>}
      </Card>
      <Card id="fiscal" className="panel scroll-mt-20">
        <div className="line">
          <div className="flex flex-wrap items-center gap-2">
            <h2>Add-on Fiscal e tributário</h2>
            {(fiscal.ativo || until) && (
              <span className={pill}>
                {fiscal.ativo ? "Ativo" : "Cancelado"}
              </span>
            )}
          </div>
          <span>
            <strong>{currency.format(fiscal.preco / 100)}</strong> / mês
          </span>
        </div>
        <p>
          Importe NF-e, estime ICMS, IPI, PIS e COFINS por mês e lance guias em
          contas a pagar.
        </p>
        {fiscal.ativo ? (
          admin && (
            <CancelFiscal
              company={company}
              until={fiscal.ate}
              disabled={action.busy}
            />
          )
        ) : (
          <>
            {until && <p>Liberado até {until.toLocaleDateString("pt-BR")}.</p>}
            {trial && <p>O módulo fiscal já está incluído no teste.</p>}
            {!fiscal.aVenda && (
              <p>O add-on ainda não está disponível para contratação.</p>
            )}
            {trial || !data.plano || data.bloqueada ? (
              <p>Escolha um plano antes de contratar o add-on.</p>
            ) : (
              fiscal.aVenda &&
              admin && (
                <Button
                  className="self-start"
                  disabled={action.busy || pending}
                  onClick={() =>
                    action.run(async () => {
                      const { url } = await client.assinatura.assinarFiscal();
                      sessionStorage.setItem(key, "fiscal");
                      location.assign(url);
                    })
                  }
                >
                  Contratar add-on
                </Button>
              )
            )}
          </>
        )}
      </Card>
      {action.feedback}
      {!data.planos.length ? (
        <p className="mt-6">Planos indisponíveis no momento.</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,245px),1fr))] gap-x-4">
          {data.planos.map((p) => {
            const current = p.id === data.plano;
            return (
              <Card key={p.id} className="panel">
                <div className="line">
                  <h2>{p.nome}</h2>
                  {current && <span className={pill}>Plano atual</span>}
                </div>
                <div>
                  <strong className="text-2xl font-semibold tracking-tight">
                    {currency.format(p.preco / 100)}
                  </strong>{" "}
                  / mês
                </div>
                <ul className="space-y-2 border-t pt-4 text-sm">
                  <li>
                    {p.usuarios === null
                      ? "Usuários ilimitados"
                      : `${p.usuarios} usuários`}
                  </li>
                  <li>
                    {p.contas === null
                      ? "Contas bancárias ilimitadas"
                      : `${p.contas} contas bancárias`}
                  </li>
                  {p.recursos.map((r) => (
                    <li key={r}>{names[r]}</li>
                  ))}
                </ul>
                {admin &&
                  (!current ||
                    data.bloqueada ||
                    data.status === "cancelada") && (
                    <Button
                      className="mt-auto w-full"
                      disabled={action.busy || pending}
                      onClick={() =>
                        action.run(async () => {
                          const { url } = await client.assinatura.assinar({
                            plano: p.id,
                          });
                          sessionStorage.setItem(key, p.id);
                          location.assign(url);
                        })
                      }
                    >
                      {data.plano && !current && !data.bloqueada
                        ? "Mudar para este plano"
                        : "Assinar"}
                    </Button>
                  )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

function CancelFiscal({
  company,
  until,
  disabled,
}: {
  company: string;
  until: Date | null;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const queries = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => client.assinatura.cancelarFiscal(),
    onSuccess: () => {
      setOpen(false);
      toast.success("Add-on fiscal cancelado.");
    },
    onError: (error) => {
      if (error.message === "O add-on fiscal não está ativo") {
        setOpen(false);
        toast.info(error.message);
      }
    },
    onSettled: () =>
      queries.invalidateQueries({ queryKey: ["assinatura", company] }),
  });

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (cancel.isPending) return;
        cancel.reset();
        setOpen(next);
      }}
    >
      <AlertDialogTrigger
        render={
          <Button
            variant="secondary"
            className="self-start"
            disabled={disabled || cancel.isPending}
          />
        }
      >
        Cancelar add-on
      </AlertDialogTrigger>
      <AlertDialogContent className="workspace modal [overflow-wrap:anywhere]">
        <AlertDialogTitle className="flex items-center gap-2">
          <Fiscal />
          Cancelar add-on fiscal?
        </AlertDialogTitle>
        <AlertDialogDescription>
          A cobrança para agora.
          {until &&
            ` O fiscal continua liberado até ${until.toLocaleDateString("pt-BR")}.`}
        </AlertDialogDescription>
        {cancel.error && (
          <p role="alert">Não foi possível cancelar o add-on. Tente de novo.</p>
        )}
        <div className="line">
          <AlertDialogClose
            disabled={cancel.isPending}
            render={<Button variant="outline" />}
          >
            Manter add-on
          </AlertDialogClose>
          <Button
            variant="destructive"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            Cancelar add-on
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
