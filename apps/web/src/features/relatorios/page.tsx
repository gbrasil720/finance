import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { Table } from "@gestor-financeiro/ui/components/table";
import { ORPCError } from "@orpc/client";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Feature } from "@/features/assinatura/status";
import { authClient } from "@/features/auth/lib/auth-client";
import { client } from "@/utils/orpc";
import { Retry } from "../company/common";
import { months } from "../orcamento/model";
import { currency, Money } from "../tesouraria/shared";
import { csv, period, report } from "./model";
import "../fluxo/cash.css";
import "../orcamento/budget.css";
import "./report.css";

type Data = ReturnType<typeof report>;
type Line = Data["lines"][number];
const percent = (v: number | null) =>
  v === null
    ? "—"
    : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
function Values({
  row,
}: {
  row: Pick<Line, "current" | "previous" | "av" | "change">;
}) {
  return (
    <>
      <td>
        <Money value={row.current} />
      </td>
      <td>{percent(row.av)}</td>
      <td>
        <Money value={row.previous} />
      </td>
      <td>{percent(row.change)}</td>
    </>
  );
}
function Group({ row }: { row: Line }) {
  const [open, toggle] = useState(false);
  return (
    <>
      <tr className={row.details ? "" : "subtotal"}>
        <th scope="row">
          {row.details?.length ? (
            <Button
              variant="ghost"
              type="button"
              aria-expanded={open}
              onClick={() => toggle(!open)}
            >
              <ChevronRight size={15} aria-hidden />
              {row.name}
            </Button>
          ) : (
            row.name
          )}
        </th>
        <Values row={row} />
      </tr>
      {open &&
        row.details?.map((detail) => (
          <tr className="report-detail" key={detail.name}>
            <th scope="row">{detail.name}</th>
            <Values row={detail} />
          </tr>
        ))}
    </>
  );
}
function Expenses({
  title,
  items,
}: {
  title: string;
  items: Data["categories"];
}) {
  return (
    <Card className="panel">
      <h2>Despesas por {title}</h2>
      {items.length ? (
        <div className="budget-scroll">
          <Table aria-label={`Despesas por ${title}`}>
            <thead>
              <tr>
                <th>
                  {title === "categoria" ? "Categoria" : "Centro de custo"}
                </th>
                <th>Valor</th>
                <th>Participação</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <th scope="row">{item.name}</th>
                  <td>{currency.format(item.value / 100)}</td>
                  <td>{percent(item.share)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : (
        <p>Sem despesas no período.</p>
      )}
    </Card>
  );
}
function Exports({ data, month }: { data: Data; month: string }) {
  function download() {
    const url = URL.createObjectURL(
      new Blob([csv(data)], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `DRE-${month}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const [busy, setBusy] = useState(false);
  async function google(target: "planilha" | "looker") {
    // Opened before the await so popup blockers allow it.
    const tab = window.open("about:blank", "_blank");
    setBusy(true);
    try {
      const links = await client.relatorios.planilha();
      const url = links[target];
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      }
      // Also offered here in case the browser blocked the new tab.
      toast.success(
        "Planilha pronta no seu Google Drive, com os últimos 24 meses. Ela se atualiza sozinha a cada hora.",
        {
          action: {
            label: target === "looker" ? "Abrir no Looker" : "Abrir planilha",
            onClick: () => window.open(url, "_blank", "noopener"),
          },
        },
      );
    } catch (error) {
      tab?.close();
      if (error instanceof ORPCError && error.code === "PRECONDITION_FAILED") {
        toast.info("Conecte sua conta Google e clique de novo.");
        await authClient.linkSocial({
          provider: "google",
          scopes: ["https://www.googleapis.com/auth/drive.file"],
          callbackURL: window.location.href,
        });
        return;
      }
      toast.error(
        error instanceof Error ? error.message : "Não foi possível exportar.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="cash-line report-actions">
      <Button variant="outline" onClick={() => window.print()}>
        PDF
      </Button>
      <Button variant="outline" onClick={download}>
        Excel
      </Button>
      <Feature resource="google">
        {" "}
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => google("planilha")}
        >
          Google Sheets
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => google("looker")}
        >
          Looker Studio
        </Button>
      </Feature>{" "}
    </div>
  );
}
export function ReportsPage({ company }: { company: string }) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [scope, setScope] = useState("all");
  const [ytd, setYtd] = useState(false);
  const range = period(year, month, ytd);
  const centers = useQuery({
    queryKey: ["report-centers", company],
    queryFn: () =>
      client.cadastros.centroCusto.listar({ incluirInativos: true }),
  });
  const accounts = useQuery({
    queryKey: ["report-accounts", company],
    queryFn: () => client.cadastros.conta.listar({ incluirInativos: true }),
  });
  const query = useQuery({
    queryKey: ["relatorios", company, range.de, range.ate],
    queryFn: () =>
      client.relatorios.competencia({ de: range.de, ate: range.ate }),
  });
  if ([query, accounts, centers].some((q) => q.isError && !q.data))
    return <Retry />;
  const data =
    query.data && accounts.data && centers.data
      ? report(range, query.data, accounts.data, centers.data, scope)
      : null;
  return (
    <section className="budget report">
      <div className="cash-line">
        <h1>Relatórios</h1>
        {data && !data.empty && <Exports data={data} month={range.ate} />}
      </div>
      <div className="cash-line report-controls">
        <div className="cash-options">
          {["Mensal", "Acumulado no ano"].map((label, i) => (
            <Button
              key={label}
              variant="ghost"
              aria-pressed={ytd === Boolean(i)}
              onClick={() => setYtd(Boolean(i))}
            >
              {label}
            </Button>
          ))}
        </div>
        <Select
          aria-label="Mês de referência"
          value={String(month)}
          onValueChange={(value) => setMonth(Number(value))}
        >
          {months.map((m, i) => (
            <SelectItem key={m} value={String(i + 1)}>
              {m}
            </SelectItem>
          ))}
        </Select>
        <Select
          aria-label="Ano"
          value={String(year)}
          onValueChange={(value) => setYear(Number(value))}
        >
          {Array.from({ length: 101 }, (_, i) => (
            <SelectItem key={2000 + i} value={String(2000 + i)}>
              {2000 + i}
            </SelectItem>
          ))}
        </Select>
        <Select
          aria-label="Centro de custo"
          value={scope}
          onValueChange={(value) => setScope(value)}
        >
          <SelectItem value="all">Todos os centros</SelectItem>
          <SelectItem value="none">Sem centro</SelectItem>
          {centers.data?.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.nome}
              {c.ativo ? "" : " (inativo)"}
            </SelectItem>
          ))}
        </Select>
      </div>
      <p className="report-print">
        {range.headers[1]} ·{" "}
        {scope === "all"
          ? "Todos os centros"
          : (centers.data?.find((c) => c.id === scope)?.nome ?? "Sem centro")}
      </p>
      {data?.excluded ? (
        <p className="cash-alert">
          Movimentos sem conta dos grupos 1 a 6 ficaram fora do relatório.
        </p>
      ) : null}
      {!data ? (
        <p>Carregando relatório…</p>
      ) : data.empty ? (
        <Card className="panel empty">
          <h2>Sem dados para a DRE neste período</h2>
          <p>Escolha outro período ou centro de custo.</p>
        </Card>
      ) : (
        <>
          <div className="cash-kpis">
            <Card className="panel">
              <p>Receita líquida</p>
              <strong>
                <Money value={data.d.receitaLiquida} />
              </strong>
            </Card>
            {(
              [
                ["Margem bruta", data.margins.bruta],
                ["Margem EBITDA", data.margins.ebitda],
                ["Margem líquida", data.margins.liquida],
              ] as const
            ).map(([label, value]) => (
              <Card key={label} className="panel">
                <p>{label}</p>
                <strong>{percent(value)}</strong>
              </Card>
            ))}
          </div>
          <Card className="panel">
            <div>
              <h2>DRE gerencial</h2>
              <p>Regime de competência · AV sobre a receita bruta</p>
            </div>
            <div className="budget-scroll">
              <Table aria-label="DRE gerencial">
                <thead>
                  <tr>
                    {data.headers.map((h, i) => (
                      <th key={h}>{i === 0 ? "Conta" : h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.lines.map((row) => (
                    <Group key={row.id} row={row} />
                  ))}
                </tbody>
              </Table>
            </div>
          </Card>
          <Expenses title="categoria" items={data.categories} />
          <Expenses title="centro de custo" items={data.centers} />
        </>
      )}
    </section>
  );
}
