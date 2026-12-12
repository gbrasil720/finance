import { buttonVariants } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { client } from "@/utils/orpc";
import { Retry } from "../company/common";
import { Money } from "../tesouraria/shared";
import { reminders } from "./reminders";
import type { Props } from "./shared";

const ranges = [
  ["a_vencer", "A vencer"],
  ["1_30", "1–30 dias"],
  ["31_60", "31–60 dias"],
  ["61_90", "61–90 dias"],
  ["90_mais", "Mais de 90 dias"],
] as const;

function days(value: number | null | undefined) {
  if (value == null) return "—";
  // Intl's pt-BR plural rules say "0 dia"; Brazilians write "0 dias".
  const n = value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return `${n} ${n === "1" ? "dia" : "dias"}`;
}

export function Portfolio({ company, companyName, write }: Props) {
  const query = useQuery({
    queryKey: ["receber", company, "carteira"],
    queryFn: () => client.receber.carteira(),
  });
  if (query.isError) return <Retry />;
  if (query.isPending) return <p>Carregando carteira…</p>;
  const { aging, devedores, prazoMedio, atrasoMedio, recebimentos } =
    query.data;
  const total = aging.reduce((sum, row) => sum + row.total, 0);
  return (
    <section className="pay-day">
      <div className="line">
        <h2>Últimos 90 dias</h2>
        <p>
          {recebimentos === 1
            ? "1 recebimento"
            : `${recebimentos ?? 0} recebimentos`}
        </p>
      </div>
      <div className="pay-summary">
        <Card className="panel">
          Prazo médio de recebimento
          <strong className="text-xl">{days(prazoMedio)}</strong>
        </Card>
        <Card className="panel">
          Atraso médio<strong className="text-xl">{days(atrasoMedio)}</strong>
        </Card>
      </div>
      <Card className="panel">
        <div className="line">
          <h2>Em aberto por vencimento</h2>
          <strong>
            <Money value={total} />
          </strong>
        </div>
        {ranges.map(([key, label]) => {
          const bucket = aging.find((row) => row.faixa === key);
          const value = bucket?.total ?? 0;
          return (
            <div key={key}>
              <div className="line text-sm">
                <span>
                  {label} · {bucket?.quantidade ?? 0}
                </span>
                <Money value={value} />
              </div>
              <div
                className="bg-muted mt-2 h-2 rounded-full"
                aria-hidden="true"
              >
                <div
                  className={`h-full rounded-full ${key === "a_vencer" ? "bg-emerald-700" : "bg-amber-700"}`}
                  style={{ width: `${total ? (100 * value) / total : 0}%` }}
                />
              </div>
            </div>
          );
        })}
      </Card>
      <Card className="panel">
        <h2>Maiores devedores</h2>
        {!devedores.length && <p>Nenhuma conta vencida.</p>}
        {devedores.map((row) => {
          const count =
            row.quantidade === 1 ? "1 conta" : `${row.quantidade} contas`;
          return (
            <div className="line" key={row.pessoaId ?? "unknown"}>
              <div className="pay-info">
                <strong>{row.nome ?? "Sem cliente"}</strong>
                <p>
                  {count} · Vencimento mais antigo em{" "}
                  {row.maisAntigo.split("-").reverse().join("/")}
                </p>
              </div>
              <strong>
                <Money value={row.total} />
              </strong>
              {write &&
                reminders({
                  company: companyName,
                  email: row.email,
                  telefone: row.telefone,
                  descricao: count,
                  valor: row.total,
                  vencimento: row.maisAntigo,
                  grouped: row.quantidade > 1,
                }).map(({ label, ...link }) => (
                  <a
                    key={label}
                    {...link}
                    data-slot="button"
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                  >
                    {label}
                  </a>
                ))}
            </div>
          );
        })}
      </Card>
    </section>
  );
}
