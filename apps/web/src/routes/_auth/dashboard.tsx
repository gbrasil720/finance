import { projetar } from "@gestor-financeiro/auth/fluxo";
import {
  hasPermission,
  type RoleName,
} from "@gestor-financeiro/auth/permissions";
import { Alert } from "@gestor-financeiro/ui/components/alert";
import { Card } from "@gestor-financeiro/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { Retry } from "@/features/company/common";
import { Audit, Members } from "@/features/company/icons";
import { profiles } from "@/features/company/profiles";
import { Chart } from "@/features/fluxo/chart";
import { shift } from "@/features/fluxo/periods";
import { pausado } from "@/features/onboarding/rascunho";
import { Money } from "@/features/tesouraria/shared";
import { client } from "@/utils/orpc";
import "@/features/fluxo/cash.css";
import "@/features/company/overview.css";
export const Route = createFileRoute("/_auth/dashboard")({
  component: Dashboard,
  // A new company's manager starts with the first steps, unless they paused
  // them in this browser. A failed check never keeps anyone off the panel.
  beforeLoad: async ({ context: { active, role } }) => {
    if (!active || !hasPermission(role, { organization: ["update"] }))
      return { primeirosPassos: true };
    const { feito } = await client.onboarding
      .status()
      .catch(() => ({ feito: true }));
    if (!feito && !pausado(active.id))
      throw redirect({ to: "/primeiros-passos" });
    return { primeirosPassos: feito };
  },
});
function Dashboard() {
  const { active, primeirosPassos, role } = Route.useRouteContext();
  // Partners: who entered as leitor without a match, whether any are left
  // to invite, and this person's own reduced access. Never blocks the panel.
  const socios = useQuery({
    queryKey: ["socios", "painel", active?.id],
    queryFn: () => client.socios.painel(),
    enabled: !!active,
  }).data;
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  const de = shift(today, -30);
  const ate = shift(today, 30);
  const { data, isError } = useQuery({
    queryKey: ["fluxo", active?.id, de, ate],
    queryFn: () => client.fluxo.caixa({ de, ate }),
    enabled: !!active,
  });
  if (isError) return <Retry />;
  if (!data) return <p>Carregando visão geral…</p>;
  const { saldoInicial, saldoAtual, hoje, dias, atrasados } = data;
  const projection = projetar(saldoInicial, hoje, dias).dias;
  return (
    <section className="cash overview">
      <small>{active?.name}</small>
      <h1>Visão geral</h1>
      {socios?.acesso && (
        <p className="acesso">
          {socios.acesso.revisado ? "Acesso revisado" : "Seu acesso"} ·{" "}
          {profiles[role as RoleName]?.[0] ?? role}
        </p>
      )}
      {!primeirosPassos && (
        <Link className="underline" to="/primeiros-passos">
          Retomar primeiros passos
        </Link>
      )}
      {socios?.avisos.map((a) => (
        <Alert key={a.userId} className="socio-aviso">
          <Audit />
          <p>
            {a.nome} entrou como leitor.{" "}
            {a.situacao === "estrangeiro"
              ? "Sócio estrangeiro, sem CPF para conferir."
              : "Os dados não conferem."}{" "}
            <Link to="/configuracoes/usuarios">Revisar acesso</Link>
          </p>
        </Alert>
      ))}
      {socios?.convidar && (
        <Link className="convidar" to="/convidar-socios">
          <Members />
          Convide os sócios
        </Link>
      )}
      <div className="overview-grid">
        {(
          [
            ["Saldo nas contas", saldoAtual, "/contas"],
            [
              "Saldo em 30 dias",
              projection.at(-1)?.saldo ?? saldoAtual,
              "/fluxo-caixa",
            ],
            ["Pagamentos vencidos", atrasados.pagar, "/contas-a-pagar"],
            ["Recebimentos vencidos", atrasados.receber, "/contas-a-receber"],
          ] as const
        ).map(([label, value, to]) => (
          <Link key={to} to={to}>
            <Card className="panel">
              <p className="line">
                {label}
                <ArrowUpRight size={16} />
              </p>
              <strong>
                <Money value={value} />
              </strong>
            </Card>
          </Link>
        ))}
      </div>
      <Card className="panel">
        <div className="line">
          <h2>Fluxo de caixa</h2>
          <Link className="underline" to="/fluxo-caixa">
            Simular cenário
          </Link>
        </div>
        {projection.length > 1 &&
        projection.some(
          (d) =>
            d.saldo ||
            d.entradasRealizadas ||
            d.saidasRealizadas ||
            d.entradasPrevistas ||
            d.saidasPrevistas,
        ) ? (
          <Chart days={projection} atual={saldoAtual} />
        ) : (
          <p>
            Ainda não há movimentações.{" "}
            <Link className="underline" to="/contas">
              Ver contas bancárias
            </Link>
          </p>
        )}
      </Card>
      <div className="overview-links">
        {(
          [
            ["Conciliação bancária", "/conciliacao"],
            ["Orçamento", "/orcamento"],
            ["Relatórios", "/relatorios"],
          ] as const
        ).map(([label, to]) => (
          <Link key={to} to={to}>
            {label}
            <ArrowUpRight size={18} />
          </Link>
        ))}
      </div>
    </section>
  );
}
