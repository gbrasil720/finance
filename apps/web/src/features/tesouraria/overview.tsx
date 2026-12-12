import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Checkbox } from "@gestor-financeiro/ui/components/checkbox";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Retry } from "../company/common";
import { AccountForm } from "./account";
import { Movement } from "./movement";
import { type Account, api, labels, Money } from "./shared";
import "./treasury.css";
export function Overview({
  company,
  edit,
  write,
}: {
  company: string;
  edit: boolean;
  write: boolean;
}) {
  const [mode, setMode] = useState<"movement" | "transfer">();
  const [all, setAll] = useState(false);
  const [current, setCurrent] = useState<Account | null>();
  const query = useQuery({
    queryKey: ["tesouraria", company, "contas"],
    queryFn: () => api.conta.listar({ incluirInativos: true }),
  });
  if (query.isError) return <Retry />;
  if (query.isPending) return <p>Carregando contas…</p>;
  const active = query.data.filter((row) => row.ativo);
  const rows = all ? query.data : active;
  return (
    <>
      {write && mode && (
        <Movement
          accounts={active}
          transfer={mode === "transfer"}
          company={company}
          close={() => setMode(undefined)}
        />
      )}
      <h1>Contas bancárias</h1>
      <Card className="panel treasury-summary">
        <div>
          <p>Saldo consolidado</p>
          <strong className="block text-3xl">
            <Money value={active.reduce((sum, row) => sum + row.saldo, 0)} />
          </strong>
        </div>
        <div className="treasury-actions">
          {write && active.length > 0 && (
            <>
              <Button variant="outline" onClick={() => setMode("movement")}>
                Lançar movimento
              </Button>
              <Button
                variant="outline"
                disabled={active.length < 2}
                onClick={() => setMode("transfer")}
              >
                Transferir
              </Button>
            </>
          )}
          {edit && <Button onClick={() => setCurrent(null)}>Nova conta</Button>}
        </div>
      </Card>
      <div className="line mt-6">
        <h2>Minhas contas</h2>
        <Label className="grid-flow-col items-center">
          <Checkbox checked={all} onCheckedChange={setAll} />
          Mostrar inativas
        </Label>
      </div>
      {!rows.length && (
        <Card className="panel empty">
          <h2>Nenhuma conta {query.data.length ? "ativa" : "cadastrada"}</h2>
          <p>
            {query.data.length
              ? "Marque “Mostrar inativas” para consultar as contas desativadas."
              : edit
                ? "Crie a primeira conta e informe o saldo inicial e a data de referência."
                : "Peça ao responsável financeiro para cadastrar a primeira conta com o saldo inicial."}
          </p>
        </Card>
      )}
      {rows.map((row) => {
        const details = [
          row.banco,
          row.agencia && `Ag. ${row.agencia}`,
          row.numero && `Conta ${row.numero}`,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <Card key={row.id} className="panel treasury-account">
            <div>
              <h2>
                {row.nome}{" "}
                {!row.ativo && <Badge variant="secondary">Inativa</Badge>}
              </h2>
              <p>{labels[row.tipo]}</p>
              {details && <p>{details}</p>}
            </div>
            <strong className="text-xl">
              <Money value={row.saldo} />
            </strong>
            <div className="treasury-actions">
              <Button
                nativeButton={false}
                variant="outline"
                render={<Link to="/contas" search={{ conta: row.id }} />}
              >
                Ver extrato
              </Button>
              {edit && (
                <Button variant="ghost" onClick={() => setCurrent(row)}>
                  Editar
                </Button>
              )}
            </div>
          </Card>
        );
      })}
      {edit && current !== undefined && (
        <AccountForm
          account={current}
          company={company}
          close={() => setCurrent(undefined)}
        />
      )}
    </>
  );
}
