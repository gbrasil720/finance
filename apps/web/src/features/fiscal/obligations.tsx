import {
  ambientesReinf,
  avisosReinf,
  RECIBO_REINF,
  retificaveisReinf,
} from "@gestor-financeiro/auth/reinf";
import type { PendenciaSped } from "@gestor-financeiro/auth/sped";
import { Alert } from "@gestor-financeiro/ui/components/alert";
import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { Table } from "@gestor-financeiro/ui/components/table";
import { ORPCError } from "@orpc/client";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { client } from "@/utils/orpc";
import { formatDocument } from "../cadastros/shared";
import { friendlyError, Retry } from "../company/common";
import { Download } from "../company/icons";
import { Money } from "../tesouraria/shared";
import { NatureFix } from "./nature-fix";
import type { Period } from "./page";

const files = {
  "icms-ipi": "EFD ICMS/IPI",
  contribuicoes: "EFD-Contribuições",
};

type SpedProps = Pick<Period, "company" | "mes"> & { onNotes: () => void };

function SpedIssues({
  items,
  tipo,
  onNotes,
}: {
  items: PendenciaSped[];
  tipo: PendenciaSped["tipo"];
  onNotes: () => void;
}) {
  const issues = items.filter((item) => item.tipo === tipo);
  if (!issues.length) return null;
  const blocked = tipo === "bloqueio";
  return (
    <Alert
      variant={blocked ? "destructive" : "default"}
      // A warning does not block: neutral, like the other notes of the page.
      role={blocked ? "alert" : "note"}
      className="min-w-0 gap-2 [overflow-wrap:anywhere]"
    >
      <strong>
        {blocked ? "Corrija antes de baixar" : "Avisos para revisão"}
      </strong>
      <ul className="min-w-0 list-disc space-y-2 pl-4">
        {issues.map(({ mensagem, acao }) => (
          <li key={mensagem}>
            {mensagem}{" "}
            {acao === "empresa" ? (
              <Link className="underline" to="/configuracoes/empresa">
                Dados da empresa
              </Link>
            ) : acao === "notas" ? (
              <Link
                className="underline"
                to="/fiscal"
                hash="documentos"
                onClick={onNotes}
              >
                Documentos fiscais
              </Link>
            ) : (
              <Badge variant="secondary">Para o contador</Badge>
            )}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

function SpedFile({
  company,
  mes,
  arquivo,
  onNotes,
}: SpedProps & { arquivo: keyof typeof files }) {
  const cache = useQueryClient();
  const queryKey = ["fiscal", company, "spedPendencias", mes, arquivo];
  const check = useQuery({
    queryKey,
    refetchOnMount: "always",
    queryFn: () => client.fiscal.spedPendencias({ mes, arquivo }),
  });
  const items = check.data ?? [];
  const blocked = items.some((item) => item.tipo === "bloqueio");
  const { mutate, error, isPending } = useMutation({
    mutationFn: async () => {
      const file = await client.fiscal.sped({ mes, arquivo });
      download(file);
    },
    onError: (error) => {
      const issues = error instanceof ORPCError && error.data?.pendencias;
      if (Array.isArray(issues) && issues.length) {
        cache.setQueryData(queryKey, [
          ...issues,
          ...items.filter((item) => item.tipo === "aviso"),
        ]);
      }
    },
  });
  return (
    <div className="grid min-w-0 gap-2">
      <SpedIssues items={items} tipo="bloqueio" onNotes={onNotes} />
      <SpedIssues items={items} tipo="aviso" onNotes={onNotes} />
      {check.isError && (
        <Alert>
          Não foi possível verificar as pendências.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => check.refetch()}
          >
            Tentar novamente
          </button>
        </Alert>
      )}
      <Button
        variant="outline"
        disabled={isPending || blocked || check.isPending}
        aria-busy={isPending}
        onClick={() => mutate()}
      >
        <Download />
        {isPending ? "Gerando…" : files[arquivo]}
      </Button>
      {error &&
        !(error instanceof ORPCError && error.data?.pendencias?.length) && (
          <Alert variant="destructive">
            {friendlyError(error) ?? "Não foi possível gerar o arquivo."}
            {error instanceof ORPCError &&
              Array.isArray(error.data?.faltam) && (
                <Link className="block underline" to="/configuracoes/empresa">
                  Dados da empresa
                </Link>
              )}
          </Alert>
        )}
    </div>
  );
}

function Sped({ company, mes, onNotes }: SpedProps) {
  const { data, isError } = useQuery({
    queryKey: ["fiscal", company, "apuracao", mes],
    queryFn: () => client.fiscal.apuracao({ mes }),
  });
  if (isError) return <Retry />;
  if (!data) return <p>Carregando obrigações…</p>;
  if (data.regime === "simples" || data.regime === "mei")
    return (
      <Card className="panel empty">
        <p>
          Empresas do Simples Nacional e MEI não entregam estes arquivos do
          SPED.
        </p>
      </Card>
    );
  return (
    <Card className="panel">
      <h2>Arquivos do SPED</h2>
      <div className="grid min-w-0 items-start gap-3 md:grid-cols-2">
        <SpedFile
          company={company}
          onNotes={onNotes}
          mes={mes}
          arquivo="icms-ipi"
        />
        <SpedFile
          company={company}
          onNotes={onNotes}
          mes={mes}
          arquivo="contribuicoes"
        />
      </div>
      <p>
        Valide cada arquivo no PVA da Receita Federal antes de transmitir. O
        Konto não assina nem transmite os arquivos.
      </p>
    </Card>
  );
}

function download(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}

function Reinf({ company, mes }: Pick<Period, "company" | "mes">) {
  const [ambiente, setAmbiente] = useState<1 | 2>(2);
  const [receipts, setReceipts] = useState<
    Record<1 | 2, Record<string, string>>
  >({ 1: {}, 2: {} });
  const drafts = receipts[ambiente];
  const recibos: Record<string, string> = {};
  let invalid = false;
  for (const [arquivo, value] of Object.entries(drafts)) {
    const receipt = value.trim();
    if (!receipt) continue;
    if (RECIBO_REINF.test(receipt)) recibos[arquivo] = receipt;
    else invalid = true;
  }
  const input = { mes, ambiente, recibos };
  const { data, isError, isPlaceholderData } = useQuery({
    queryKey: ["fiscal", company, "reinf", mes, ambiente, recibos],
    queryFn: () => client.fiscal.reinf(input),
    placeholderData: keepPreviousData,
  });
  const { mutate, error, isPending, reset } = useMutation({
    mutationFn: async () => download(await client.fiscal.reinfArquivo(input)),
  });
  if (isError) return <Retry />;
  if (!data) return <p>Carregando EFD-Reinf…</p>;
  const issues: string[] =
    error instanceof ORPCError && Array.isArray(error.data?.pendencias)
      ? error.data.pendencias
      : [];
  const pending = [...new Set([...data.pendencias, ...issues])];
  const empty = !data.eventos.length && !pending.length;
  return (
    <Card className="panel min-w-0">
      <div className="cash-line flex-wrap justify-between">
        <h2>EFD-Reinf</h2>
        {!empty && (
          <Button
            variant="outline"
            disabled={
              invalid ||
              isPlaceholderData ||
              isPending ||
              !!data.pendencias.length ||
              !data.eventos.length
            }
            aria-busy={isPending}
            onClick={() => mutate()}
          >
            <Download />
            {isPending ? "Gerando…" : "Baixar XMLs (.zip)"}
          </Button>
        )}
      </div>
      <Label className="grid min-w-0 gap-1 [&_button]:max-w-full [&_button]:min-w-0">
        Ambiente
        <Select
          aria-label="Ambiente da EFD-Reinf"
          disabled={isPending}
          value={String(ambiente)}
          onValueChange={(value) => {
            reset();
            setAmbiente(value === "1" ? 1 : 2);
          }}
        >
          {Object.entries(ambientesReinf).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </Select>
      </Label>
      <Alert
        className="min-w-0 wrap-anywhere"
        variant={ambiente === 1 ? "destructive" : "default"}
        role={ambiente === 1 ? "alert" : "note"}
      >
        {ambiente === 1 && <strong>Produção selecionada</strong>}O arquivo
        assinado fixa o ambiente. Gere para produção só depois de um envio de
        teste bem-sucedido, porque produção cria um registro fiscal real.
      </Alert>
      {empty && <p>Nenhuma retenção nesta competência</p>}
      {!!pending.length && (
        <Alert variant="destructive" className="wrap-anywhere">
          <strong>Pendências para gerar os XMLs</strong>
          <ul className="list-disc pl-4">
            {pending.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {pending.some((item) => /contador/i.test(item)) && (
            <Link className="underline" to="/configuracoes/empresa">
              Completar dados do contador
            </Link>
          )}
        </Alert>
      )}
      {error && !issues.length && (
        <Alert variant="destructive">
          {friendlyError(error) ?? "Não foi possível gerar o arquivo."}
        </Alert>
      )}
      {data.avisos.map((item) => (
        <Alert className="wrap-anywhere" key={item}>
          {item}
        </Alert>
      ))}
      <NatureFix company={company} items={data.corrigir} />
      {!!data.eventos.length && (
        <div className="budget-scroll min-w-0">
          <Table aria-label="Eventos e retenções da EFD-Reinf">
            <thead>
              <tr>
                <th>Evento</th>
                <th>Contraparte</th>
                <th>Documentos</th>
                <th>Valor bruto</th>
                <th>IRRF</th>
                <th>CSRF</th>
                <th>INSS</th>
              </tr>
            </thead>
            <tbody>
              {data.eventos.map((e) => {
                const value = drafts[e.arquivo] ?? "";
                const rectifying = !!recibos[e.arquivo];
                const hasError = !!value.trim() && !rectifying;
                return (
                  <tr key={e.arquivo}>
                    <th scope="row" colSpan={e.contraparte ? 1 : 7}>
                      <strong>{e.evento}</strong> · {e.nome}
                      {retificaveisReinf.includes(e.evento) && (
                        <Label className="mt-2 grid gap-1">
                          Nº do recibo (retificação)
                          <Input
                            disabled={isPending}
                            placeholder="Opcional"
                            value={value}
                            aria-invalid={hasError}
                            aria-describedby={hasError ? e.arquivo : undefined}
                            onChange={(event) => {
                              reset();
                              setReceipts({
                                ...receipts,
                                [ambiente]: {
                                  ...drafts,
                                  [e.arquivo]: event.target.value,
                                },
                              });
                            }}
                          />
                          {hasError && (
                            <span
                              id={e.arquivo}
                              className="text-destructive"
                              role="alert"
                            >
                              Recibo inválido. Use o formato 1-23-4567-8901-2.
                            </span>
                          )}
                          {rectifying && (
                            <strong>Será enviado como retificação</strong>
                          )}
                        </Label>
                      )}
                    </th>
                    {e.contraparte && (
                      <>
                        <td>{formatDocument(e.contraparte)}</td>
                        <td>{e.documentos}</td>
                        <td>
                          <Money value={e.bruto} />
                        </td>
                        <td>
                          <Money value={e.irrf} />
                        </td>
                        <td>
                          <Money value={e.csrf} />
                        </td>
                        <td>
                          <Money value={e.inss} />
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
      {!empty && (
        <Alert className="min-w-0 gap-2 wrap-anywhere" role="note">
          <div>
            <strong>
              Os XMLs não são assinados nem transmitidos pelo Konto.
            </strong>{" "}
            O contador deve assiná-los com o certificado A1 da empresa e
            transmiti-los à Receita Federal.
          </div>
          <strong>Confira antes de assinar</strong>
          <ul className="list-disc space-y-1 pl-4">
            {avisosReinf.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Alert>
      )}
    </Card>
  );
}

export function Obligations(props: SpedProps) {
  return (
    <>
      <Sped {...props} />
      <Reinf key={`${props.company}-${props.mes}`} {...props} />
    </>
  );
}
