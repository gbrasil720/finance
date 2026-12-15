import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@gestor-financeiro/ui/components/alert";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@gestor-financeiro/ui/components/alert-dialog";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@gestor-financeiro/ui/components/dialog";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Skeleton } from "@gestor-financeiro/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { type Ref, useRef, useState } from "react";
import { toast } from "sonner";
import { client } from "@/utils/orpc";
import { Retry } from "../company/common";
import { Integration } from "../company/icons";
import { currency } from "../tesouraria/shared";
import {
  avisosErp,
  type ErpId,
  type GuiaErp,
  guiasErp,
  type ImagemPasso,
} from "./erp-guias";
import { CopyValue } from "./guide";

const api = client.integracao.erp;
type Connection = Awaited<ReturnType<typeof api.listar>>["conexoes"][number];

function credentials(
  erp: ErpId,
  data: FormData,
): Parameters<typeof api.conectar>[0] {
  const read = (name: string) => String(data.get(name) ?? "");
  const optional = (name: string) => read(name).trim() || undefined;
  switch (erp) {
    case "omie":
      return {
        erp,
        appKey: read("appKey"),
        appSecret: read("appSecret"),
        contaCorrente: read("contaCorrente"),
      };
    case "bling":
      return {
        erp,
        clientId: read("clientId"),
        clientSecret: read("clientSecret"),
        portadorId: optional("portadorId"),
      };
    case "totvs":
      return {
        erp,
        url: read("url"),
        usuario: read("usuario"),
        senha: read("senha"),
      };
    case "sap":
      return {
        erp,
        url: read("url"),
        companyDb: read("companyDb"),
        usuario: read("usuario"),
        senha: read("senha"),
        contaBaixa: optional("contaBaixa"),
      };
  }
}

/** A real screenshot of the ERP; click to see it at full size. */
function StepImage({ imagem: m }: { imagem: ImagemPasso }) {
  return (
    <Dialog>
      <figure className="mt-2 grid gap-1.5">
        <DialogTrigger
          aria-label={`Ampliar imagem: ${m.legenda}`}
          className="block cursor-zoom-in overflow-hidden rounded-lg border bg-stone-50 transition-colors hover:border-stone-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
        >
          <img
            src={m.src}
            alt={m.alt}
            width={m.largura}
            height={m.altura}
            loading="lazy"
            decoding="async"
            className="mx-auto block h-auto max-h-80 w-auto max-w-full"
          />
        </DialogTrigger>
        <figcaption className="text-xs text-stone-600">{m.legenda}</figcaption>
      </figure>
      <DialogContent className="workspace modal w-[min(94vw,1100px)]! gap-4!">
        <DialogTitle>{m.legenda}</DialogTitle>
        <img
          src={m.src}
          alt={m.alt}
          width={m.largura}
          height={m.altura}
          className="mx-auto block h-auto max-h-[72dvh] w-auto max-w-full rounded-lg border"
        />
        <div className="line">
          <DialogClose render={<Button variant="outline" />}>
            Fechar
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Instructions({
  guide: g,
  scopesRef,
}: {
  guide: GuiaErp;
  scopesRef: Ref<HTMLLIElement>;
}) {
  return (
    <div className="grid min-w-0 content-start gap-4">
      <div>
        <h4 className="font-medium">Como conectar o {g.nome}</h4>
        <p>{g.permissao}</p>
      </div>
      {g.beta && (
        <div className="grid gap-1 rounded-lg border bg-stone-50 p-3 text-sm">
          <p>
            <strong>Beta</strong> · Integração validada pela documentação
            oficial; a primeira conexão é acompanhada pelo time Konto.
          </p>
          <p>
            {g.erp === "sap"
              ? "O envio de baixas começa desligado e precisa da conta para baixas nas credenciais: com ela, confira a primeira importação e ligue o envio no card da conexão."
              : "Por enquanto o Konto só importa do Protheus: as baixas ficam no Protheus."}
          </p>
        </div>
      )}
      <ol className="grid gap-4">
        {g.passos.map((step, i) => (
          <li
            key={step.titulo}
            ref={step.escopos ? scopesRef : undefined}
            tabIndex={step.escopos ? -1 : undefined}
            className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3"
          >
            <span className="grid size-6 place-items-center rounded-full bg-orange-50 text-sm font-medium text-orange-900">
              {i + 1}
            </span>
            <div className="grid gap-1">
              <strong>{step.titulo}</strong>
              {step.texto.map((t) => (
                <p key={t}>{t}</p>
              ))}
              {step.imagem && <StepImage imagem={step.imagem} />}
            </div>
          </li>
        ))}
      </ol>
      <details className="border-t pt-3">
        <summary className="cursor-pointer font-medium">
          Erros frequentes
        </summary>
        {g.erros.map((e) => (
          <div className="mt-3" key={e.erro}>
            <strong>{e.erro}</strong>
            <p>{e.solucao}</p>
          </div>
        ))}
      </details>
      <details>
        <summary className="cursor-pointer font-medium">
          Documentação do {g.nome}
        </summary>
        {g.fontes.map((f) => (
          <a
            className="mt-2 block text-sm underline underline-offset-4"
            key={f.url}
            href={f.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {f.titulo}
          </a>
        ))}
      </details>
    </div>
  );
}

const statuses = {
  pendente: ["Aguardando autorização", "bg-amber-50 text-amber-900"],
  conectada: ["Conectado", "bg-emerald-50 text-emerald-800"],
  erro: ["Com erro", "bg-red-50 text-red-800"],
  off: ["Não conectado", "bg-stone-100 text-stone-700"],
};

function ErpCard({
  guide: g,
  connection: c,
  callback,
  initialOpen,
  refresh,
}: {
  guide: GuiaErp;
  connection?: Connection;
  callback: string;
  initialOpen: boolean;
  refresh: () => Promise<unknown>;
}) {
  const { erp } = g;
  const scopesRef = useRef<HTMLLIElement>(null);
  const { escopos, erro } = avisosErp(erp, c?.ultimoErro);
  const [open, setOpen] = useState(initialOpen);
  const [confirm, setConfirm] = useState(false);
  // The connection the admin reviewed: confirming binds to it, not to
  // whatever the card shows after a poll.
  const [ligar, setLigar] = useState<{ id: string; versao: number } | null>(
    null,
  );
  const [estornada, setEstornada] = useState<
    Connection["aConferir"][number] | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [authorization, setAuthorization] = useState<string | null>(null);
  // Pending after it once synced: Bling revoked the authorization.
  const [label, color] =
    c?.status === "pendente" && c.ultimaSincronizacao
      ? ["Precisa reconectar", statuses.pendente[1]]
      : statuses[c?.status ?? "off"];
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      await refresh();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível concluir a operação.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="grid min-w-0 gap-4 rounded-lg border p-4 [overflow-wrap:anywhere]">
      <div className="line">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="font-medium">{g.nome}</h3>
          <span className={`rounded-full px-2.5 py-1 text-xs ${color}`}>
            {label}
          </span>
          {g.beta && (
            <span className="rounded-full border border-stone-300 px-2.5 py-1 text-xs text-stone-700">
              Beta
            </span>
          )}
        </div>
        <Button
          variant="outline"
          aria-expanded={open}
          disabled={busy}
          onClick={() => setOpen(!open)}
        >
          {open ? "Fechar" : c ? "Gerenciar" : "Configurar"}
        </Button>
      </div>
      {c ? (
        <div className="grid gap-1">
          <p>
            Credencial <code>…{c.final}</code> ·{" "}
            {c.recebeBaixas
              ? "Recebe baixas"
              : c.baixasAguardando
                ? "Envio de baixas desligado"
                : "Não recebe baixas"}
          </p>
          <p>
            Última sincronização:{" "}
            {c.ultimaSincronizacao?.toLocaleString("pt-BR") ??
              "ainda não realizada"}
          </p>
          {c.ultimoResumo && <p>{c.ultimoResumo}</p>}
          {c.sincronizando && (
            <span role="status" className="text-sm font-medium">
              Sincronizando…
            </span>
          )}
          {c.baixasAguardando && (
            <div className="mt-2 grid gap-3 rounded-lg border bg-stone-50 p-3 text-sm">
              <div className="grid gap-1">
                <strong>Confira a importação antes de enviar baixas</strong>
                <p>
                  {c.ultimaSincronizacao
                    ? `Por enquanto o Konto só importa do ${g.nome}. Confira os cadastros e títulos importados (${c.ultimoResumo ?? "resumo acima"}). Quando estiverem certos, ligue o envio: pagamentos e recebimentos registrados no Konto passam a virar baixa no ${g.nome}.`
                    : `Por enquanto o Konto só importa do ${g.nome}. A primeira sincronização começa em até 1 minuto; depois confira o que veio e ligue o envio de baixas.`}
                </p>
              </div>
              {c.ultimaSincronizacao && (
                <div>
                  <Button
                    disabled={busy}
                    onClick={() => setLigar({ id: c.id, versao: c.versao })}
                  >
                    Ligar envio de baixas
                  </Button>
                </div>
              )}
              <AlertDialog
                open={!!ligar}
                onOpenChange={(v) => {
                  if (!busy && !v) setLigar(null);
                }}
              >
                <AlertDialogContent className="workspace modal [overflow-wrap:anywhere]">
                  <AlertDialogTitle>
                    Ligar envio de baixas para o {g.nome}?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    Os pagamentos e recebimentos registrados no Konto desde a
                    conexão viram baixa no {g.nome} na próxima sincronização, em
                    até 1 minuto. Confira antes os títulos importados. A ação
                    fica registrada na auditoria.
                  </AlertDialogDescription>
                  <div className="line">
                    <AlertDialogClose
                      disabled={busy}
                      render={<Button variant="outline" />}
                    >
                      Cancelar
                    </AlertDialogClose>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await api.ligarBaixas({
                            erp: erp as "totvs" | "sap",
                            id: ligar?.id ?? "",
                            versao: ligar?.versao ?? -1,
                          });
                          setLigar(null);
                          toast.success(
                            `Envio de baixas ligado. A próxima sincronização envia as baixas ao ${g.nome}.`,
                          );
                        })
                      }
                    >
                      Ligar envio
                    </Button>
                  </div>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
          {escopos.length > 0 && (
            <Alert className="min-w-0 gap-2 rounded-lg p-3 text-sm wrap-anywhere">
              <AlertTitle>
                {escopos.length === 1 ? "Falta o escopo" : "Faltam os escopos"}{" "}
                {escopos.join(", ")} no aplicativo do Bling
              </AlertTitle>
              <AlertDescription>
                Marque as permissões indicadas e salve no Bling. Depois, volte
                ao Konto e clique em Autorizar de novo.
              </AlertDescription>
              <Button
                variant="outline"
                size="sm"
                className="justify-self-start"
                onClick={() => {
                  setOpen(true);
                  requestAnimationFrame(() => {
                    scopesRef.current?.focus({ preventScroll: true });
                    scopesRef.current?.scrollIntoView({ block: "start" });
                  });
                }}
              >
                Ver passo de escopos
              </Button>
            </Alert>
          )}
          {erro && (
            <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {erro}
            </div>
          )}
          {c.aConferir.length > 0 && (
            <div className="mt-2 grid gap-2 rounded-lg border bg-stone-50 p-3 text-sm">
              <strong>Baixas para estornar no {g.nome}</strong>
              <p>
                O Konto não conseguiu desfazer estas baixas, e o pagamento novo
                de cada título espera por isso. Estorne no {g.nome} e confirme
                aqui.
              </p>
              <ul className="grid gap-2">
                {c.aConferir.map((m) => (
                  <li key={m.id} className="line">
                    <span className="min-w-0">
                      {m.descricao}: baixa de{" "}
                      {m.pagoEm.split("-").reverse().join("/")},{" "}
                      {currency.format(m.valor / 100)}
                      {m.erro && (
                        <span className="block text-stone-600">{m.erro}</span>
                      )}
                    </span>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => setEstornada(m)}
                    >
                      Já estornei
                    </Button>
                  </li>
                ))}
              </ul>
              <AlertDialog
                open={!!estornada}
                onOpenChange={(v) => {
                  if (!busy && !v) setEstornada(null);
                }}
              >
                <AlertDialogContent className="workspace modal [overflow-wrap:anywhere]">
                  <AlertDialogTitle>
                    Confirma que estornou esta baixa no {g.nome}?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {estornada?.descricao}. Se ela ainda estiver no {g.nome}, o
                    título fica com duas baixas lá: a próxima sincronização
                    envia o pagamento atual. A ação fica registrada na
                    auditoria.
                  </AlertDialogDescription>
                  <div className="line">
                    <AlertDialogClose
                      disabled={busy}
                      render={<Button variant="outline" />}
                    >
                      Cancelar
                    </AlertDialogClose>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await api.confirmarEstorno({
                            erp,
                            id: estornada?.id ?? "",
                          });
                          setEstornada(null);
                          toast.success(
                            "Estorno confirmado. A próxima sincronização envia o pagamento atual.",
                          );
                        })
                      }
                    >
                      Confirmar estorno
                    </Button>
                  </div>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
        </div>
      ) : (
        <p>{g.resumo}</p>
      )}
      {open && (
        <>
          {c && (
            <div className="flex flex-wrap gap-2">
              {erp === "bling" &&
                c.status !== "conectada" &&
                (authorization ? (
                  <Button
                    disabled={busy}
                    onClick={() => window.location.assign(authorization)}
                  >
                    Autorizar no Bling
                  </Button>
                ) : (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const result = await api.autorizarBling();
                        window.location.assign(result.autorizarUrl);
                      })
                    }
                  >
                    Autorizar de novo
                  </Button>
                ))}
              {c.status !== "pendente" && (
                <>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const result = await api.testar({ erp });
                        if (result.ok) toast.success(result.mensagem);
                        else toast.error(result.mensagem);
                      })
                    }
                  >
                    Testar conexão
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy || c.sincronizando}
                    onClick={() =>
                      run(async () => {
                        await api.sincronizar({ erp });
                        toast.success(
                          "Sincronização agendada. Pode levar até 30 segundos para começar.",
                        );
                      })
                    }
                  >
                    Sincronizar agora
                  </Button>
                </>
              )}
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => setConfirm(true)}
              >
                Desconectar
              </Button>
              <AlertDialog
                open={confirm}
                onOpenChange={(v) => {
                  if (!busy) setConfirm(v);
                }}
              >
                <AlertDialogContent className="workspace modal [overflow-wrap:anywhere]">
                  <AlertDialogTitle>Desconectar {g.nome}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    O Konto deixará de sincronizar com este ERP. Para
                    reconectar, informe as credenciais novamente.
                  </AlertDialogDescription>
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
                          await api.desconectar({ erp });
                          setAuthorization(null);
                          setConfirm(false);
                          setOpen(false);
                          toast.success("ERP desconectado.");
                        })
                      }
                    >
                      Desconectar
                    </Button>
                  </div>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
          <div className="grid min-w-0 items-start gap-6 border-t pt-5 lg:grid-cols-2">
            <div className="grid min-w-0 gap-4">
              <div>
                <p>
                  <strong>Importa</strong> · {g.traz}
                </p>
                <p>
                  <strong>Baixas</strong> · {g.devolve}
                </p>
              </div>
              {erp === "bling" && (
                <div className="grid min-w-0 gap-2">
                  <p>
                    Cole esta URL no campo “Link de redirecionamento” do app no
                    Bling.
                  </p>
                  <CopyValue value={callback} />
                </div>
              )}
              <form
                className="grid min-w-0 gap-4"
                autoComplete="off"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  void run(async () => {
                    const result = await api.conectar(
                      credentials(erp, new FormData(form)),
                    );
                    form.reset();
                    setAuthorization(result.autorizarUrl);
                    toast.success(
                      result.autorizarUrl
                        ? "Credenciais salvas. Autorize o Konto no Bling."
                        : "ERP conectado.",
                    );
                  });
                }}
              >
                <div>
                  <h4 className="font-medium">Credenciais</h4>
                  {c && (
                    <p>
                      Por segurança, preencha de novo para substituir as
                      credenciais.
                    </p>
                  )}
                </div>
                {g.campos.map((field) => (
                  <label key={field.nome} className="min-w-0">
                    {field.rotulo}
                    {field.opcional && " (opcional)"}
                    <Input
                      type={
                        field.tipo === "senha"
                          ? "password"
                          : field.tipo === "url"
                            ? "url"
                            : "text"
                      }
                      autoComplete={
                        field.tipo === "senha" ? "new-password" : "off"
                      }
                      name={field.nome}
                      placeholder={field.exemplo}
                      required={!field.opcional}
                      disabled={busy}
                    />
                    <span className="hint">{field.ajuda}</span>
                  </label>
                ))}
                <Button type="submit" disabled={busy}>
                  {c ? "Substituir credenciais" : "Conectar"}
                </Button>
              </form>
            </div>
            <Instructions guide={g} scopesRef={scopesRef} />
          </div>
        </>
      )}
    </article>
  );
}

export function Erps({
  company,
  openBling,
}: {
  company: string;
  openBling: boolean;
}) {
  const query = useQuery({
    queryKey: ["integracao", "erp", company],
    queryFn: () => api.listar(),
    refetchInterval: (q) =>
      q.state.data?.conexoes.some((c) => c.sincronizando) ? 5000 : false,
  });
  const data = query.data;
  return (
    <Card className="panel min-w-0">
      <h2 className="flex items-center gap-2">
        <Integration />
        ERPs
      </h2>
      {query.isPending && <Skeleton className="h-24" />}
      {query.isError &&
        ("code" in query.error && query.error.code === "FORBIDDEN" ? (
          <p>Só administradores podem gerenciar ERPs.</p>
        ) : (
          <Retry />
        ))}
      {data &&
        guiasErp.map((g) => (
          <ErpCard
            key={g.erp}
            guide={g}
            initialOpen={openBling && g.erp === "bling"}
            connection={data.conexoes.find((c) => c.erp === g.erp)}
            callback={data.callbackBling}
            refresh={query.refetch}
          />
        ))}
    </Card>
  );
}
