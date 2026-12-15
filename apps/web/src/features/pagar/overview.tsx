import {
  guiaRetencao,
  tributosRetencao,
} from "@gestor-financeiro/auth/retencoes";
import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Checkbox } from "@gestor-financeiro/ui/components/checkbox";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  fonteDe,
  SourceBadge,
  type SourceChoice,
  SourceFilter,
} from "@/features/company/source-badge";
import { client } from "@/utils/orpc";
import { Retry } from "../company/common";
import { iso, Money } from "../tesouraria/shared";
import { ActionDialog, isOpen, Menu, type Operation } from "./actions";
import { BillForm } from "./form";
import { Portfolio } from "./portfolio";
import { ApprovalLimit } from "./settings";
import {
  type Bill,
  billConfig,
  type Natureza,
  type Props,
  total,
} from "./shared";
import "./pagar.css";

const filters = {
  abertas: "Abertas",
  pagas: "Pagas",
  canceladas: "Canceladas",
  todas: "Todas",
};
const badges = (receiving: boolean) => {
  return {
    vencida: <Badge variant="destructive">Vencida</Badge>,
    hoje: (
      <Badge variant="secondary" className="bg-amber-100 text-amber-900">
        Vence hoje
      </Badge>
    ),
    a_vencer: <Badge variant="secondary">A vencer</Badge>,
    aprovacao: <Badge variant="outline">Aguardando aprovação</Badge>,
    paga: (
      <Badge variant="secondary" className="bg-emerald-100 text-emerald-800">
        {receiving ? "Recebida" : "Paga"}
      </Badge>
    ),
    cancelada: (
      <Badge variant="secondary" className="text-muted-foreground">
        Cancelada
      </Badge>
    ),
  };
};
// Rendered before the data arrives, at its final size, so the filters below
// don't jump down when the totals land.
function Summary({
  rows,
  natureza,
}: {
  rows: Bill[] | undefined;
  natureza: Natureza;
}) {
  const date = new Date();
  const today = iso(date);
  date.setDate(date.getDate() + 7);
  const end = iso(date);
  const all = rows ?? [];
  const groups: [string, Bill[]][] = [
    ["Vencidas", all.filter((r) => r.vencimento < today)],
    ["Vencem hoje", all.filter((r) => r.vencimento === today)],
    [
      "Próximos 7 dias",
      all.filter((r) => r.vencimento > today && r.vencimento <= end),
    ],
    natureza === "receber"
      ? ["Total a receber", all]
      : ["Aguardando aprovação", all.filter((r) => r.status === "aprovacao")],
  ];
  return (
    <div className="pay-summary">
      {groups.map(([label, bills]) => (
        <Card className="panel" key={label}>
          <div className="line">
            {label}
            <Badge variant="outline">{rows ? bills.length : "–"}</Badge>
          </div>
          <strong className="text-xl">
            {rows ? <Money value={total(bills)} /> : "–"}
          </strong>
        </Card>
      ))}
    </div>
  );
}
function Credits({ company }: { company: string }) {
  const ano = new Date().getFullYear();
  const { data } = useQuery({
    queryKey: ["receber", company, "retencoes", ano],
    queryFn: () => client.receber.retencoes({ ano }),
  });
  if (!data?.length) return null;
  return (
    <Card className="panel pay-filters">
      <h2>Créditos de retenções · {ano}</h2>
      <p className="text-muted-foreground text-sm">
        Informativo: retido pelos clientes nos recebimentos do mês. Não abate a
        apuração do módulo Fiscal, que já desconta o PIS/COFINS retido nas
        NFS-e.
      </p>
      {data.map((row) => (
        <div
          key={row.mes}
          className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm"
        >
          <time dateTime={row.mes}>
            {row.mes.split("-").reverse().join("/")}
          </time>
          {tributosRetencao.map(
            (t) =>
              row[t] > 0 && (
                <span key={t}>
                  {t.toUpperCase()} <Money value={row[t]} />
                </span>
              ),
          )}
          <strong className="ml-auto">
            Total <Money value={row.total} />
          </strong>
        </div>
      ))}
    </Card>
  );
}

export function Bills(props: Props) {
  const { company, natureza } = props;
  const { api, action, role } = billConfig[natureza];
  const receiving = natureza === "receber";
  const statuses = badges(receiving);
  const [portfolio, showPortfolio] = useState(false);
  const [source, setSource] = useState<SourceChoice>("all");
  const [current, setCurrent] = useState<Bill | null>();
  const [situacao, filter] = useState<keyof typeof filters>("abertas");
  const [de, from] = useState("");
  const [ate, to] = useState("");
  const [busca, search] = useState("");
  function list(status: keyof typeof filters) {
    const input = { situacao: status, de, ate, busca };
    return {
      queryKey: [natureza, company, "lista", input],
      queryFn: () => api.listar(input),
      enabled: !invalid && !portfolio,
    };
  }
  const invalid = !!ate && de > ate;
  const open = useQuery(list("abertas"));
  const query = useQuery(list(situacao));
  const [operation, start] = useState<Operation>();
  const [ids, select] = useState<string[]>([]);
  const matches = (item: Bill) => source === "all" || fonteDe(item) === source;
  const visible = query.data?.filter(matches) ?? [];
  const selected = visible.filter((row) => ids.includes(row.id) && isOpen(row));
  const pending = selected.filter((row) => row.status === "aprovacao");
  const days = new Map<string, Bill[]>();
  for (const bill of visible) {
    const group = days.get(bill.vencimento) ?? [];
    group.push(bill);
    days.set(bill.vencimento, group);
  }
  return (
    <>
      <div className="line">
        <h1>Contas a {natureza}</h1>
        {operation && (
          <ActionDialog
            company={company}
            natureza={natureza}
            operation={operation}
            close={() => {
              start(undefined);
              select([]);
            }}
          />
        )}
        <div className="flex flex-wrap gap-2">
          {receiving && (
            <Button
              variant="outline"
              onClick={() => {
                select([]);
                showPortfolio(!portfolio);
              }}
            >
              {portfolio ? "Ver contas" : "Carteira"}
            </Button>
          )}
          {!receiving && (
            <ApprovalLimit company={company} admin={props.admin} />
          )}
          {props.write && (
            <Button onClick={() => setCurrent(null)}>Nova conta</Button>
          )}
        </div>
        {current !== undefined && (
          <BillForm
            company={company}
            natureza={natureza}
            bill={current ?? undefined}
            close={() => setCurrent(undefined)}
          />
        )}
      </div>
      {portfolio ? (
        <Portfolio {...props} />
      ) : (
        <>
          <Summary natureza={natureza} rows={open.data?.filter(matches)} />
          {receiving && <Credits company={company} />}
          <Card className="panel pay-filters">
            <div className="flex flex-wrap gap-2">
              {(Object.keys(filters) as (keyof typeof filters)[]).map((key) => (
                <Button
                  key={key}
                  aria-pressed={key === situacao}
                  variant={key === situacao ? "default" : "outline"}
                  onClick={() => {
                    select([]);
                    filter(key);
                  }}
                >
                  {receiving && key === "pagas" ? "Recebidas" : filters[key]}
                </Button>
              ))}
            </div>
            <div className="pay-fields">
              <Label>
                Buscar
                <Input
                  type="search"
                  placeholder={`Descrição, ${role} ou documento`}
                  maxLength={100}
                  value={busca}
                  onChange={(e) => {
                    select([]);
                    search(e.target.value);
                  }}
                />
              </Label>
              <Label>
                De
                <Input
                  type="date"
                  value={de}
                  onChange={(e) => {
                    select([]);
                    from(e.target.value);
                  }}
                />
              </Label>
              <Label>
                Até
                <Input
                  type="date"
                  value={ate}
                  onChange={(e) => {
                    select([]);
                    to(e.target.value);
                  }}
                />
              </Label>
            </div>
            <SourceFilter
              items={query.data ?? []}
              value={source}
              onChange={(next) => {
                select([]);
                setSource(next);
              }}
            />
          </Card>
          {invalid ? (
            <p role="alert">
              A data inicial deve ser anterior ou igual à final.
            </p>
          ) : query.isError || open.isError ? (
            <Retry />
          ) : query.isPending || open.isPending ? (
            <p>Carregando contas…</p>
          ) : (
            <>
              {(query.data.length === 1000 || open.data.length === 1000) && (
                <p>
                  Resultados limitados a 1.000 contas por consulta. Refine os
                  filtros para conferir os totais.
                </p>
              )}
              {!days.size && (
                <Card className="panel empty">
                  <h2>Nenhuma conta encontrada</h2>
                  <p>Experimente outra situação ou altere os filtros.</p>
                </Card>
              )}
              {Array.from(days, ([day, rows]) => (
                <section key={day} className="pay-day">
                  <div className="line">
                    <h2>
                      <time dateTime={day}>
                        {day.split("-").reverse().join("/")}
                      </time>
                    </h2>
                    <strong>
                      <Money value={total(rows)} />
                    </strong>
                  </div>
                  {rows.map((row) => (
                    <Card className="panel pay-row" key={row.id}>
                      {isOpen(row) &&
                        (row.status === "aprovacao"
                          ? props.approve
                          : props.write) && (
                          <Checkbox
                            aria-label={`Selecionar ${row.descricao}`}
                            checked={ids.includes(row.id)}
                            disabled={
                              ids.length >= 200 && !ids.includes(row.id)
                            }
                            onCheckedChange={(checked) =>
                              select((prev) =>
                                checked
                                  ? [...prev, row.id]
                                  : prev.filter((id) => id !== row.id),
                              )
                            }
                          />
                        )}
                      <div className="pay-info">
                        <strong>
                          {row.descricao}
                          {row.parcelas > 1 &&
                            ` · Parcela ${row.parcela}/${row.parcelas}`}
                        </strong>{" "}
                        <SourceBadge item={row} />
                        <p>
                          {[
                            row.pessoa,
                            row.categoria,
                            row.documento &&
                              (!receiving && /^\d{44,48}$/.test(row.documento)
                                ? `Boleto …${row.documento.slice(-6)}`
                                : `Doc. ${row.documento}`),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        {row.origem && (
                          <p>
                            {row.origem.tributo.toUpperCase()} retido de{" "}
                            {row.origem.descricao}
                          </p>
                        )}
                        {row.retencoes.length > 0 && (
                          <p>
                            Bruto <Money value={row.bruto} />
                          </p>
                        )}
                        {row.retencoes.map(
                          ({
                            tributo,
                            valor,
                            dispensada,
                            acumular,
                            darf,
                            guia,
                          }) => (
                            <p key={tributo}>
                              {tributo.toUpperCase()}{" "}
                              {guia &&
                                `· ${guia.documento ?? guiaRetencao[tributo]} · `}
                              {dispensada ? (
                                "dispensada"
                              ) : (
                                <Money value={guia?.valor ?? valor} />
                              )}
                              {acumular &&
                                ` · acumular com o próximo DARF ${darf ?? "do mesmo código"}`}
                              {guia && (
                                <>
                                  {" "}
                                  · Venc.{" "}
                                  <time dateTime={guia.vencimento}>
                                    {guia.vencimento
                                      .split("-")
                                      .reverse()
                                      .join("/")}
                                  </time>{" "}
                                  ·{" "}
                                  {guia.canceladoEm
                                    ? "Cancelada"
                                    : guia.pagoEm
                                      ? "Paga"
                                      : "Aberta"}
                                </>
                              )}
                            </p>
                          ),
                        )}
                      </div>
                      {statuses[row.status]}
                      <strong>
                        {row.retencoes.length > 0 && "Líquido "}
                        <Money value={row.valor} />
                      </strong>
                      <Menu
                        rights={props}
                        row={row}
                        edit={() => setCurrent(row)}
                        start={start}
                      />
                    </Card>
                  ))}
                </section>
              ))}
              {selected.length > 0 && (
                <Card className="panel pay-bar">
                  <strong>
                    {selected.length}{" "}
                    {selected.length === 1 ? "selecionada" : "selecionadas"} ·{" "}
                    <Money value={total(selected)} />
                  </strong>
                  {selected.length === 200 && <span>Limite de 200 contas</span>}
                  <Button variant="ghost" onClick={() => select([])}>
                    Limpar
                  </Button>
                  {props.approve && pending.length > 0 && (
                    <Button
                      variant="outline"
                      onClick={() => start({ kind: "Aprovar", rows: pending })}
                    >
                      Aprovar ({pending.length})
                    </Button>
                  )}
                  {props.write && (
                    <Button
                      disabled={!!pending.length}
                      onClick={() => start({ kind: action, rows: selected })}
                    >
                      {action}
                    </Button>
                  )}
                </Card>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
