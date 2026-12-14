import { projetar } from "@gestor-financeiro/auth/fluxo";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Table } from "@gestor-financeiro/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { client } from "@/utils/orpc";
import { Retry } from "../company/common";
import { api, Money } from "../tesouraria/shared";
import { Chart } from "./chart";
import { group, type Interval, shift, short } from "./periods";
import { amount, initial, Scenario } from "./scenario";
import "./cash.css";

export function CashPage({ company }: { company: string }) {
  const [horizon, setHorizon] = useState(30);
  const [interval, setInterval] = useState<Interval>("Semanal");
  const [open, setOpen] = useState(false);
  const [scenario, change] = useState(initial);
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  const de = shift(today, -30);
  const ate = shift(today, horizon);
  const query = useQuery({
    queryKey: ["fluxo", company, de, ate],
    queryFn: () => client.fluxo.caixa({ de, ate }),
  });
  const accounts = useQuery({
    queryKey: ["tesouraria", company, "ativas"],
    queryFn: () => api.conta.listar({}),
  });
  if (query.isError || accounts.isError) return <Retry />;
  if (query.isPending || accounts.isPending)
    return <p>Carregando fluxo de caixa…</p>;
  const { saldoInicial, saldoAtual, hoje, dias, atrasados } = query.data;
  const empty =
    !accounts.data.length &&
    !saldoInicial &&
    !saldoAtual &&
    !dias.some(
      (d) =>
        d.entradasRealizadas ||
        d.saidasRealizadas ||
        d.entradasPrevistas ||
        d.saidasPrevistas,
    );
  const base = projetar(saldoInicial, hoje, dias);
  const active =
    scenario.recebimentoPct !== 100 ||
    scenario.atrasoRecebimentoDias !== 0 ||
    scenario.extras.length > 0;
  const result = active
    ? projetar(saldoInicial, hoje, dias, {
        ...scenario,
        extras: scenario.extras.map((e) => ({
          data: e.data,
          valor: amount(e),
        })),
      })
    : base;
  const { menor, primeiroNegativo: negative, dias: days } = result;
  const future = days.filter((d) => d.projetado);
  const rows = group(days, interval);
  return (
    <section className="cash">
      <div className="cash-line">
        <h1>Fluxo de caixa</h1>
        <div
          className="cash-options"
          role="group"
          aria-label="Horizonte da projeção"
        >
          {[30, 60, 90].map((n) => (
            <Button
              key={n}
              variant={n === horizon ? "secondary" : "ghost"}
              aria-pressed={n === horizon}
              onClick={() => setHorizon(n)}
            >
              {n} dias
            </Button>
          ))}
        </div>
        <Button
          variant="outline"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open
            ? "Fechar painel"
            : active
              ? "Editar cenário"
              : "Simular cenário"}
        </Button>
      </div>
      {open && (
        <Scenario value={scenario} change={change} hoje={hoje} ate={ate} />
      )}
      {empty && !active ? (
        <Card className="panel empty">
          <h2>Sem dados neste período</h2>
          <p>Cadastre uma conta ou lance títulos para acompanhar seu caixa.</p>
          <Link to="/contas" className="underline">
            Ver contas bancárias
          </Link>
        </Card>
      ) : (
        <>
          <div className="cash-kpis" aria-live="polite">
            <Card className="panel">
              <p>Saldo atual</p>
              <strong>
                <Money value={saldoAtual} />
              </strong>
            </Card>
            <Card className="panel">
              <p>
                {active ? "Cenário" : "Saldo projetado"} em {short(ate)}
              </p>
              <strong>
                <Money value={days.at(-1)?.saldo ?? 0} />
              </strong>
              {active && (
                <p>
                  Base <Money value={base.dias.at(-1)?.saldo ?? 0} />
                </p>
              )}
            </Card>
            {menor && (
              <Card className="panel">
                <p>Menor saldo em {short(menor.data)}</p>
                <strong>
                  <Money value={menor.saldo} />
                </strong>
              </Card>
            )}
            <Card className="panel">
              <p>Entradas previstas</p>
              <strong>
                <Money
                  flow
                  value={future.reduce(
                    (sum, d) => sum + d.entradasPrevistas,
                    0,
                  )}
                />
              </strong>
            </Card>
            <Card className="panel">
              <p>Saídas previstas</p>
              <strong>
                <Money
                  flow
                  value={
                    -future.reduce((sum, d) => sum + d.saidasPrevistas, 0) || 0
                  }
                />
              </strong>
            </Card>
          </div>
          {negative && (
            <div role="alert" className="cash-alert">
              Saldo fica negativo em {short(negative.data)} ·{" "}
              <strong>
                <Money value={negative.saldo} />
              </strong>
            </div>
          )}
          <Card className="panel">
            <h2>Evolução do saldo {active && "· Cenário"}</h2>
            <Chart
              days={days}
              atual={saldoAtual}
              base={active ? base.dias : undefined}
            />
            <p>
              Vencidos já incluídos hoje na projeção base · A receber{" "}
              <Money value={atrasados.receber} /> · A pagar{" "}
              <Money value={atrasados.pagar} />
            </p>
          </Card>
          <Card className="panel">
            <div className="cash-line">
              <h2>Realizado × previsto</h2>
              <div
                className="cash-options"
                role="group"
                aria-label="Periodicidade"
              >
                {(["Diária", "Semanal", "Mensal"] as const).map((n) => (
                  <Button
                    key={n}
                    variant={n === interval ? "secondary" : "ghost"}
                    aria-pressed={n === interval}
                    onClick={() => setInterval(n)}
                  >
                    {n}
                  </Button>
                ))}
              </div>
            </div>
            <div className="scroll">
              <Table aria-label="Fluxo por período">
                <thead>
                  <tr>
                    <th>Período</th>
                    <th>Entradas</th>
                    <th>Saídas</th>
                    <th>Saldo final</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.data}>
                      <td>
                        {short(r.data)}
                        {r.data !== r.fim && ` – ${short(r.fim)}`}
                        {r.data <= hoje && r.fim >= hoje && <p>Hoje</p>}
                      </td>
                      {(["Entradas", "Saídas"] as const).map((label) => (
                        <td key={label}>
                          <b>{label}</b>
                          <div>
                            Realizado{" "}
                            {r.data > hoje ? (
                              "—"
                            ) : (
                              <Money
                                value={
                                  label === "Entradas"
                                    ? r.entradasRealizadas
                                    : r.saidasRealizadas
                                }
                              />
                            )}
                          </div>
                          <p>
                            Previsto{" "}
                            <Money
                              value={
                                label === "Entradas"
                                  ? r.entradasPrevistas
                                  : r.saidasPrevistas
                              }
                            />
                          </p>
                        </td>
                      ))}
                      <td>
                        <b>Saldo final </b>
                        <strong>
                          <Money value={r.saldo} />
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </Card>
        </>
      )}
    </section>
  );
}
