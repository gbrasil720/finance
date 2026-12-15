import { type ClasseItem, classesItem } from "@gestor-financeiro/auth/fiscal";
import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Checkbox } from "@gestor-financeiro/ui/components/checkbox";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { client } from "@/utils/orpc";
import { friendlyError, Retry } from "../company/common";
import { Modal } from "../company/modal";
import {
  fonteDe,
  SourceBadge,
  type SourceChoice,
  SourceFilter,
} from "../company/source-badge";
import { Money } from "../tesouraria/shared";
import { Importer } from "./importer";
import type { Period } from "./page";

type Note = Awaited<ReturnType<typeof client.fiscal.listar>>[number];
const filters = { todas: "Todas", entrada: "Entradas", saida: "Saídas" };
function documentType(model: string) {
  return model === "57" ? "CT-e" : model === "65" ? "NFC-e" : "NF-e";
}
const taxes = {
  baseIcms: "Base ICMS",
  icms: "ICMS",
  icmsSt: "ICMS-ST",
  ipi: "IPI",
  pis: "PIS",
  cofins: "Cofins",
  ibsCbsBase: "Base CBS/IBS",
  cbs: "CBS",
  ibs: "IBS",
};
const labels = {
  credito: "Crédito",
  devolucao: "Devolução",
  receita: "Receita",
  outro: "Outro",
} satisfies Record<ClasseItem, string>;

const federal = {
  irrfRetido: "IRRF",
  csllRetido: "CSLL",
  inssRetido: "INSS",
  pisRetido: "PIS",
  cofinsRetido: "COFINS",
} as const;
function service(note: Note) {
  return (
    [note.servicoCodigo, note.servicoDescricao].filter(Boolean).join(" · ") ||
    "Serviço sem descrição"
  );
}
function withholding(note: Note) {
  switch (note.retencaoIss) {
    case "tomador":
      return "Sim, pelo tomador";
    case "intermediario":
      return "Sim, pelo intermediário";
    case "nao":
      return "Não";
    default:
      return "Não informado";
  }
}
function ServiceDetails({ note, close }: { note: Note; close: () => void }) {
  const retained = (Object.keys(federal) as (keyof typeof federal)[]).filter(
    (key) => note[key] > 0,
  );
  return (
    <Modal title={`NFS-e nº ${note.numero}`} busy={false} close={close}>
      <div className="min-w-0 text-sm wrap-anywhere">
        <strong>{service(note)}</strong>
        <p>
          Prestador · {note.emitenteNome} ({note.emitenteDocumento})
        </p>
        <p>
          Tomador · {note.destinatarioNome || "Não informado"}{" "}
          {note.destinatarioDocumento}
        </p>
        <p>Competência · {note.emissao.split("-").reverse().join("/")}</p>
        <p>
          Município de incidência · {note.municipioIncidenciaNome}{" "}
          {note.municipioIncidencia}
        </p>
        <p>Chave · {note.chave}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt>Base do ISS</dt>
          <dd>
            <Money value={note.baseIss} />
          </dd>
        </div>
        <div>
          <dt>Alíquota</dt>
          <dd>{(note.aliquotaIss / 100).toFixed(2).replace(".", ",")}%</dd>
        </div>
        <div>
          <dt>ISS</dt>
          <dd>
            <Money value={note.iss} />
          </dd>
        </div>
        <div>
          <dt>ISS retido</dt>
          <dd>{withholding(note)}</dd>
        </div>
        {retained.length > 0 && (
          <>
            <dt className="col-span-full font-semibold">Retenções federais</dt>
            <dd className="col-span-full">
              {retained.map((key) => (
                <div key={key} className="cash-line">
                  <span>{federal[key]}</span>
                  <Money value={note[key]} />
                </div>
              ))}
            </dd>
          </>
        )}
      </dl>
      <strong>
        Valor do serviço · <Money value={note.servicos} />
      </strong>
    </Modal>
  );
}
function Items({
  edit,
  company,
  note,
  close,
}: {
  edit: boolean;
  company: string;
  note: Note;
  close: () => void;
}) {
  const cache = useQueryClient();
  const itemsKey = ["fiscal", company, "itens", note.id];
  const save = useMutation({
    mutationFn: (input: Parameters<typeof client.fiscal.reclassificar>[0]) =>
      client.fiscal.reclassificar(input),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: itemsKey }),
        cache.invalidateQueries({ queryKey: ["fiscal", company, "apuracao"] }),
      ]);
    },
    onError: (error) =>
      toast.error(friendlyError(error) ?? "Não foi possível ajustar o item."),
  });
  const options =
    note.lado === "entrada" ? classesItem.entrada : classesItem.saida;
  const adjustment = (value: string | null) =>
    options.find((option) => option === value) ?? null;
  const disabled = !edit || !!note.canceladaEm || save.isPending;
  const { data, isError } = useQuery({
    queryKey: itemsKey,
    queryFn: () => client.fiscal.itens({ id: note.id }),
  });
  return (
    <Modal
      title={`${documentType(note.modelo)} nº ${note.numero} · Série ${note.serie}`}
      busy={save.isPending}
      close={close}
    >
      <div className="min-w-0 text-sm wrap-anywhere">
        <p>
          Emitente · {note.emitenteNome} ({note.emitenteDocumento})
        </p>
        <p>
          {note.modelo === "57" ? "Tomador" : "Destinatário"} ·{" "}
          {note.destinatarioNome} ({note.destinatarioDocumento})
        </p>
        <p>Chave · {note.chave}</p>
      </div>
      {isError ? (
        <Retry />
      ) : !data ? (
        <p>Carregando itens…</p>
      ) : !data.length ? (
        <p>Este documento não tem itens.</p>
      ) : (
        <ol
          aria-label="Itens do documento"
          className="min-w-0 divide-y border-y text-sm wrap-anywhere"
        >
          {data.map((item) => (
            <li key={item.id} className="grid min-w-0 gap-3 py-4">
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <strong className="min-w-0 flex-[1_1_150px]">
                    {item.n}. {item.descricao}
                  </strong>
                  <Money value={item.valor} />
                </div>
                <p className="mt-1 text-xs text-stone-600">
                  NCM {item.ncm} · CFOP {item.cfop} · CST {item.cst}
                </p>
              </div>
              <div className="grid min-w-0 gap-2">
                <div className="flex items-center justify-between">
                  Classe
                  {(item.classe !== null ||
                    item.incluiTotalAjuste !== null) && (
                    <Badge variant="secondary">Ajustado</Badge>
                  )}
                </div>
                <Select
                  aria-label={`Classe do item ${item.n}`}
                  disabled={disabled}
                  value={item.classe ?? item.sugerida}
                  onValueChange={(value) =>
                    save.mutate({
                      id: item.id,
                      classe:
                        value === item.sugerida ? null : adjustment(value),
                      incluiTotal: item.incluiTotalAjuste,
                    })
                  }
                >
                  {options.map((value) => (
                    <SelectItem key={value} value={value}>
                      {labels[value]}
                      {value === item.sugerida ? " (padrão do CFOP)" : ""}
                    </SelectItem>
                  ))}
                </Select>
                <label className="grid-cols-[auto_1fr] items-center py-1">
                  <Checkbox
                    disabled={disabled}
                    checked={item.incluiTotalAjuste ?? item.incluiTotal}
                    onCheckedChange={(checked) =>
                      save.mutate({
                        id: item.id,
                        classe: adjustment(item.classe),
                        incluiTotal:
                          checked === item.incluiTotal ? null : checked,
                      })
                    }
                  />
                  Entra no total de produtos
                </label>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-3">
                {(Object.keys(taxes) as (keyof typeof taxes)[]).map((key) => (
                  <div key={key}>
                    <dt className="text-stone-600">{taxes[key]}</dt>
                    <dd>
                      <Money value={item[key]} />
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ol>
      )}
      <strong>
        Total do documento · <Money value={note.total} />
      </strong>
    </Modal>
  );
}
export function Notes({
  company,
  mes,
  write,
  edit,
}: Period & { edit: boolean }) {
  const [source, setSource] = useState<SourceChoice>("all");
  const [filter, setFilter] = useState("todas");
  const [note, select] = useState<Note>();
  const { data, isError } = useQuery({
    queryKey: ["fiscal", company, "notas", mes],
    queryFn: () => client.fiscal.listar({ mes }),
  });
  const bySide =
    data?.filter((n) => filter === "todas" || n.lado === filter) ?? [];
  const visible = bySide.filter(
    (n) => source === "all" || fonteDe(n) === source,
  );
  return (
    <>
      {write && <Importer company={company} />}
      {isError ? (
        <Retry />
      ) : !data ? (
        <p>Carregando documentos…</p>
      ) : (
        <>
          {data.length === 1000 && (
            <p className="cash-alert">
              A lista e os totais consideram apenas os 1.000 documentos mais
              recentes do mês.
            </p>
          )}
          <div className="cash-kpis">
            {(["entrada", "saida"] as const).map((side) => (
              <Card key={side} className="panel">
                <small>{filters[side]} do mês</small>
                <strong>
                  <Money
                    value={data.reduce(
                      (sum, n) =>
                        n.lado === side && !n.canceladaEm ? sum + n.total : sum,
                      0,
                    )}
                  />
                </strong>
              </Card>
            ))}
          </div>
          <Card className="panel">
            <div className="cash-line">
              <h2>Documentos fiscais</h2>
              <div className="cash-options">
                {Object.entries(filters).map(([value, label]) => (
                  <Button
                    key={value}
                    variant="ghost"
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            <SourceFilter items={bySide} value={source} onChange={setSource} />
            {visible.length ? (
              <div className="divide-y">
                {visible.map((n) => (
                  <Button
                    variant="ghost"
                    key={n.id}
                    type="button"
                    onClick={() => select(n)}
                    className="flex h-auto w-full cursor-pointer flex-wrap items-center gap-3 py-4 text-left wrap-anywhere whitespace-normal hover:bg-stone-50"
                  >
                    <span className="min-w-0 flex-[1_1_180px]">
                      <strong
                        className={
                          n.canceladaEm ? "text-stone-500 line-through" : ""
                        }
                      >
                        {n.modelo === "nfse" ? (
                          <span className="rounded-full bg-stone-100 px-2 py-1 text-xs">
                            NFS-e
                          </span>
                        ) : (
                          documentType(n.modelo)
                        )}{" "}
                        {n.numero} ·{" "}
                        {n.lado === "entrada"
                          ? n.emitenteNome
                          : n.modelo === "57"
                            ? `Tomador: ${n.destinatarioNome}`
                            : n.destinatarioNome}
                      </strong>
                      <span className="block text-sm text-stone-600">
                        {n.modelo === "nfse" && "Competência "}
                        {n.emissao.split("-").reverse().join("/")} ·{" "}
                        {n.modelo === "nfse"
                          ? n.lado === "saida"
                            ? "Serviço prestado"
                            : "Serviço tomado"
                          : n.lado === "entrada"
                            ? "Entrada"
                            : "Saída"}
                      </span>
                      {n.modelo === "nfse" && (
                        <>
                          <span className="line-clamp-2 text-sm">
                            {service(n)}
                          </span>
                          <span className="block text-sm text-stone-600">
                            {n.municipioIncidenciaNome ||
                              n.municipioIncidencia ||
                              "Município não informado"}{" "}
                            · ISS <Money value={n.iss} /> · ISS retido:{" "}
                            {withholding(n)}
                          </span>
                        </>
                      )}
                    </span>
                    <SourceBadge item={n} />
                    {n.canceladaEm && (
                      <span className="rounded-full bg-stone-100 px-2 py-1 text-xs">
                        Cancelada
                      </span>
                    )}
                    <span
                      className={
                        n.canceladaEm ? "text-stone-500 line-through" : ""
                      }
                    >
                      <Money value={n.total} />
                    </span>
                  </Button>
                ))}
              </div>
            ) : (
              <p>
                {data.length
                  ? "Nenhum documento com este filtro."
                  : "Nenhum documento emitido neste mês foi importado."}
              </p>
            )}
          </Card>
        </>
      )}
      {note?.modelo === "nfse" ? (
        <ServiceDetails note={note} close={() => select(undefined)} />
      ) : (
        note && (
          <Items
            edit={edit}
            company={company}
            note={note}
            close={() => select(undefined)}
          />
        )
      )}
    </>
  );
}
