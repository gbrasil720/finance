import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { Table } from "@gestor-financeiro/ui/components/table";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { client } from "@/utils/orpc";
import { Retry, useAction } from "../company/common";
import { Footer, Modal } from "../company/modal";
import { cents, currency, Money } from "../tesouraria/shared";
import { budget, compare, type Item, months, spread, sum } from "./model";
import "../fluxo/cash.css";
import "./budget.css";

const number = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const format = (value: number) => number.format(value / 100);
const percent = (value: number | null) =>
  value === null
    ? "—"
    : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
function parse(raw: string) {
  try {
    const value = cents(raw.trim() || "0");
    return value >= 0 ? value : null;
  } catch {
    return null;
  }
}
type Draft = Record<string, { contaId: string; mes: number; raw: string }>;
type Row = ReturnType<typeof budget>["rows"][number];
export function BudgetPage({
  company,
  write,
}: {
  company: string;
  write: boolean;
}) {
  const now = new Date();
  const [ano, year] = useState(now.getFullYear());
  const [month, selectMonth] = useState(now.getMonth() + 1);
  const [scope, choose] = useState("all");
  const [review, setReview] = useState(false);
  const [ytd, setYtd] = useState(false);
  const [draft, setDraft] = useState<Draft>({});
  const [copy, setCopy] = useState(false);
  const [fill, setFill] = useState<Row>();
  const action = useAction();
  const cache = useQueryClient();
  const centers = useQuery({
    queryKey: ["budget-centers", company],
    queryFn: () =>
      client.cadastros.centroCusto.listar({ incluirInativos: true }),
  });
  const centroCustoId = scope === "general" ? null : scope;
  const query = useQuery({
    queryKey: ["orcamento", company, ano, scope],
    queryFn: () =>
      client.orcamento.listar(
        scope === "all" ? { ano } : { ano, centroCustoId },
      ),
  });
  if ((!centers.data && centers.isError) || (!query.data && query.isError))
    return <Retry />;
  const editable = write && scope !== "all";
  const items: Item[] = [];
  let invalid = false;
  for (const { contaId, mes, raw } of Object.values(draft)) {
    const valor = parse(raw);
    if (valor === null) invalid = true;
    else items.push({ contaId, mes, valor });
  }
  const dirty = invalid || items.length > 0;
  const locked = dirty || action.busy;
  const { rows, total } = budget(
    query.data ?? { contas: [], orcado: [], realizado: [] },
    items,
  );
  const accumulated = compare(total, month, true);
  const scopeName =
    scope === "general"
      ? "Geral (sem centro)"
      : centers.data?.find((c) => c.id === scope)?.nome;
  async function refresh() {
    await cache.invalidateQueries({ queryKey: ["orcamento", company, ano] });
    setDraft({});
    setCopy(false);
  }
  const max = Math.max(1, ...total.plan, ...total.actual);
  const period = (
    <Select
      aria-label="Mês de referência"
      value={String(month)}
      onValueChange={(value) => selectMonth(Number(value))}
    >
      {months.map((m, i) => (
        <SelectItem key={m} value={String(i + 1)}>
          {m}
        </SelectItem>
      ))}
    </Select>
  );
  return (
    <section className="budget">
      <div className="cash-line">
        <h1>Orçamento</h1>
        <Select
          aria-label="Ano"
          disabled={locked}
          value={String(ano)}
          onValueChange={(value) => year(Number(value))}
        >
          {Array.from({ length: 101 }, (_, i) => (
            <SelectItem key={2000 + i} value={String(2000 + i)}>
              {2000 + i}
            </SelectItem>
          ))}
        </Select>
        <Select
          aria-label="Centro de custo"
          disabled={locked}
          value={scope}
          onValueChange={(value) => choose(value)}
        >
          <SelectItem value="all">Todos os centros (consolidado)</SelectItem>
          <SelectItem value="general">Geral (sem centro)</SelectItem>
          {centers.data?.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.nome}
              {c.ativo ? "" : " (inativo)"}
            </SelectItem>
          ))}
        </Select>
      </div>
      {query.isPending || centers.isPending ? (
        <p>Carregando orçamento…</p>
      ) : !rows.length ? (
        <Card className="panel empty">
          <h2>Sem plano de contas</h2>
          <Link className="underline" to="/cadastros" search={{ aba: "conta" }}>
            Criar plano em Cadastros
          </Link>
        </Card>
      ) : (
        <>
          <div className="cash-kpis">
            <Card className="panel">
              <p>Orçado em {ano}</p>
              <strong>
                <Money value={sum(total.plan)} />
              </strong>
            </Card>
            <Card className="panel">
              <p>Realizado até {months[month - 1]}</p>
              <strong>
                <Money value={accumulated.actual} />
              </strong>
            </Card>
            <Card className="panel">
              <p>Desvio até {months[month - 1]}</p>
              <strong>{currency.format(accumulated.delta / 100)}</strong>
              <small>{percent(accumulated.pct)}</small>
            </Card>
          </div>
          <div className="cash-line">
            <div className="cash-options">
              {["Planejamento", "Orçado × realizado"].map((title, i) => (
                <Button
                  key={title}
                  variant="ghost"
                  aria-pressed={review === !!i}
                  onClick={() => setReview(!!i)}
                >
                  {title}
                </Button>
              ))}
            </div>
            {editable && !review && (
              <Button
                variant="outline"
                disabled={locked}
                onClick={() => setCopy(true)}
              >
                Copiar do ano anterior
              </Button>
            )}
          </div>
          <Card className="panel">
            {!editable && (
              <p>
                Somente leitura.
                {write && " Selecione Geral ou um centro de custo para editar."}
              </p>
            )}
            {!query.data.orcado.length && !dirty && (
              <p>
                Nenhum orçamento definido para {ano}.
                {editable &&
                  " Digite valores no planejamento ou copie do ano anterior."}
              </p>
            )}
            {review && (
              <>
                <div className="cash-line">
                  <div className="cash-legend">
                    <span>Orçado</span>
                    <span className="actual">Realizado</span>
                  </div>
                  <div className="cash-options">
                    {["Mensal", "Acumulado"].map((label, i) => (
                      <Button
                        key={label}
                        variant="ghost"
                        aria-pressed={ytd === !!i}
                        onClick={() => setYtd(!!i)}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                  {period}
                </div>
                <div className="budget-chart">
                  {months.map((m, i) => {
                    const plan = total.plan[i] ?? 0;
                    const actual = total.actual[i] ?? 0;
                    const label =
                      m +
                      ": orçado R$ " +
                      format(plan) +
                      ", realizado R$ " +
                      format(actual);
                    return (
                      <Button
                        variant="ghost"
                        type="button"
                        key={m}
                        aria-label={label}
                        title={label}
                        aria-pressed={month === i + 1}
                        onClick={() => selectMonth(i + 1)}
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 32 84"
                          preserveAspectRatio="none"
                        >
                          {[plan, actual].map((v, j) => (
                            <rect
                              key={j ? "actual" : "plan"}
                              x={j ? 17 : 4}
                              y={82 - (80 * v) / max}
                              width="11"
                              height={(80 * v) / max}
                              rx="2"
                              fill={j ? "#dc6328" : "#46483f"}
                            />
                          ))}
                        </svg>
                        {m}
                      </Button>
                    );
                  })}
                </div>
                <p>
                  Desvio = realizado − orçado. Em destaque, variações de 10% ou
                  mais e valores sem orçamento. Verde indica resultado favorável
                  e vermelho, desfavorável.
                </p>
              </>
            )}
            {dirty && (
              <div className="cash-line">
                <p role="status">
                  {invalid
                    ? "Corrija os valores destacados. Use 1.234,56 ou zero."
                    : "Alterações não salvas"}
                </p>
                <Button
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => setDraft({})}
                >
                  Descartar
                </Button>
                <Button
                  disabled={invalid || action.busy || items.length > 12000}
                  onClick={() =>
                    action.run(async () => {
                      await client.orcamento.definir({
                        ano,
                        centroCustoId,
                        itens: items,
                      });
                      await refresh();
                    })
                  }
                >
                  Salvar alterações
                </Button>
                {items.length > 12000 && (
                  <p>Salve até 12.000 valores por vez.</p>
                )}
              </div>
            )}
            {!copy && action.feedback}
            <div className="budget-scroll">
              <Table
                aria-label={
                  review ? "Orçado e realizado" : "Orçamento em reais"
                }
              >
                <thead>
                  <tr>
                    <th scope="col">Plano de contas</th>
                    {(review
                      ? ["Orçado", "Realizado", "Desvio (R$)", "Desvio (%)"]
                      : [...months, "Total"]
                    ).map((m) => (
                      <th scope="col" key={m}>
                        {m}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const canEdit = editable && !row.parent && row.ativo;
                    return (
                      <tr key={row.id} className={row.parent ? "subtotal" : ""}>
                        <th scope="row">
                          <div
                            style={{
                              paddingLeft: Math.min(32, row.depth * 10),
                            }}
                          >
                            <span>
                              {row.codigo} {row.nome}
                              {!row.ativo && " (inativa)"}
                            </span>
                            {!review && canEdit && (
                              <Button
                                variant="ghost"
                                type="button"
                                disabled={action.busy}
                                aria-label={`Preencher meses de ${row.nome}`}
                                onClick={() => setFill(row)}
                              >
                                Preencher
                              </Button>
                            )}
                          </div>
                        </th>
                        {review ? (
                          <Comparison result={compare(row, month, ytd)} />
                        ) : (
                          <>
                            {row.plan.map((value, i) => {
                              const key = `${row.id}-${i}`;
                              const edit = draft[key];
                              return (
                                <td key={key}>
                                  {canEdit ? (
                                    <Input
                                      aria-label={
                                        row.codigo +
                                        " " +
                                        row.nome +
                                        " · " +
                                        months[i]
                                      }
                                      inputMode="decimal"
                                      disabled={action.busy}
                                      data-dirty={!!edit}
                                      aria-invalid={
                                        !!edit && parse(edit.raw) === null
                                      }
                                      placeholder="0,00"
                                      value={
                                        edit?.raw ??
                                        (value ? format(value) : "")
                                      }
                                      onFocus={(e) => e.target.select()}
                                      onChange={(e) =>
                                        setDraft({
                                          ...draft,
                                          [key]: {
                                            contaId: row.id,
                                            mes: i + 1,
                                            raw: e.target.value,
                                          },
                                        })
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          const next = e.currentTarget
                                            .closest("td")
                                            ?.nextElementSibling?.querySelector(
                                              "input",
                                            );
                                          if (next) next.focus();
                                          else e.currentTarget.blur();
                                        }
                                      }}
                                    />
                                  ) : (
                                    format(value)
                                  )}
                                </td>
                              );
                            })}
                            <td>{format(sum(row.plan))}</td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Total</th>
                    {review ? (
                      <Comparison result={compare(total, month, ytd)} />
                    ) : (
                      <>
                        {months.map((m, i) => (
                          <td key={m}>{format(total.plan[i] ?? 0)}</td>
                        ))}
                        <td>{format(sum(total.plan))}</td>
                      </>
                    )}
                  </tr>
                </tfoot>
              </Table>
            </div>
          </Card>
        </>
      )}
      {fill && (
        <Fill
          row={fill}
          close={() => setFill(undefined)}
          apply={(values) => {
            const next = { ...draft };
            values.forEach((v, i) => {
              next[`${fill.id}-${i}`] = {
                contaId: fill.id,
                mes: i + 1,
                raw: format(v),
              };
            });
            setDraft(next);
            setFill(undefined);
          }}
        />
      )}
      {copy && (
        <Modal
          title="Copiar do ano anterior"
          busy={action.busy}
          close={() => setCopy(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const fonte =
                data.get("source") === "orcado" ? "orcado" : "realizado";
              const ajustePct = Number(data.get("pct"));
              action.run(async () => {
                await client.orcamento.copiar({
                  ano,
                  centroCustoId,
                  fonte,
                  ajustePct,
                });
                await refresh();
              });
            }}
          >
            <label>
              Origem em {ano - 1}
              <Select name="source" defaultValue="orcado">
                <SelectItem value="orcado">Orçado</SelectItem>
                <SelectItem value="realizado">Realizado</SelectItem>
              </Select>
            </label>
            <label>
              Ajuste (%)
              <Input
                name="pct"
                required
                type="number"
                step="any"
                min="-100"
                max="1000"
                defaultValue="0"
              />
            </label>
            <p className="cash-alert">
              Isso substituirá todo o orçamento de {ano} em{" "}
              <strong>{scopeName}</strong>, mesmo que não haja valores em{" "}
              {ano - 1}.
            </p>
            {action.feedback}
            <Footer busy={action.busy} label="Substituir orçamento" />
          </form>
        </Modal>
      )}
    </section>
  );
}
function Comparison({ result: r }: { result: ReturnType<typeof compare> }) {
  return (
    <>
      <td>
        <Money value={r.plan} />
      </td>
      <td>
        <Money value={r.actual} />
      </td>
      <td className={r.tone}>{currency.format(r.delta / 100)}</td>
      <td className={r.tone}>{percent(r.pct)}</td>
    </>
  );
}
function Fill({
  row,
  close,
  apply,
}: {
  row: Row;
  close: () => void;
  apply: (values: number[]) => void;
}) {
  const [annual, toggle] = useState(false);
  const [raw, set] = useState("");
  const value = parse(raw);
  return (
    <Modal title="Preencher os 12 meses" close={close} busy={false}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value !== null)
            apply(annual ? spread(value) : months.map(() => value));
        }}
      >
        <p>
          {row.codigo} {row.nome}
        </p>
        <label>
          Distribuição
          <Select
            aria-label="Distribuição"
            value={String(Number(annual))}
            onValueChange={(value) => toggle(value === "1")}
          >
            <SelectItem value="0">Repetir valor nos 12 meses</SelectItem>
            <SelectItem value="1">Distribuir total anual</SelectItem>
          </Select>
        </label>
        <label>
          {annual ? "Total anual" : "Valor mensal"} (R$)
          <Input
            required
            inputMode="decimal"
            placeholder="1.234,56"
            value={raw}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        {value === null && (
          <p role="alert">Informe um valor válido a partir de zero.</p>
        )}
        <Footer busy={false} label="Preencher" />
      </form>
    </Modal>
  );
}
