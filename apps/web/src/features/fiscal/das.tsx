import { Card } from "@gestor-financeiro/ui/components/card";
import { Table } from "@gestor-financeiro/ui/components/table";
import type { ReactNode } from "react";
import type { client } from "@/utils/orpc";
import { Money } from "../tesouraria/shared";
import { activities, annexes, DasSettings } from "./das-settings";
import type { Period } from "./page";

type Das = NonNullable<
  Awaited<ReturnType<typeof client.fiscal.apuracao>>["das"]
>;
const percent = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

function Simples({ das }: { das: Extract<Das, { tipo: "simples" }> }) {
  return (
    <>
      <div className="cash-line">
        <div>
          <p>Receita dos últimos 12 meses (RBT12)</p>
          <strong>
            <Money value={das.rbt12} />
          </strong>
          <p>
            Notas <Money value={das.rbt12Notas} /> + ajuste manual{" "}
            <Money value={das.rbt12Ajuste} />
          </p>
        </div>
        <div>
          <p>Receita do mês</p>
          <strong>
            <Money value={das.receitaMes} />
          </strong>
        </div>
        {das.fatorR !== null && (
          <div>
            <p>Fator R</p>
            <strong>{percent.format(das.fatorR)}</strong>
          </div>
        )}
      </div>
      {das.parcelas.length > 0 && (
        <div className="budget-scroll min-w-0">
          <Table aria-label="Cálculo do DAS por anexo">
            <thead>
              <tr>
                <th>Anexo</th>
                <th>Receita</th>
                <th>Faixa</th>
                <th>Alíquota nominal</th>
                <th>Parcela a deduzir</th>
                <th>Alíquota efetiva</th>
                <th>Valor</th>
              </tr>
            </thead>
            <tbody>
              {das.parcelas.map((p) => (
                <tr key={p.tipo}>
                  <th scope="row">
                    Anexo {annexes[p.anexo - 1]}
                    <br />
                    <small>{p.rotulo}</small>
                  </th>
                  <td>
                    <Money value={p.receita} />
                  </td>
                  <td>{p.faixa}ª</td>
                  <td>{percent.format(p.nominal)}</td>
                  <td>
                    <Money value={p.deducao} />
                  </td>
                  <td>{percent.format(p.efetiva)}</td>
                  <td>
                    <strong>
                      <Money value={p.valor} />
                    </strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </>
  );
}

export function DasPanel({
  das,
  children,
  company,
  mes,
  admin = false,
}: Pick<Period, "company" | "mes" | "admin"> & {
  das: Das;
  children: ReactNode;
}) {
  return (
    <Card className="panel min-w-0">
      <div className="cash-line">
        <h2>DAS · {das.tipo === "mei" ? "MEI" : "Simples Nacional"}</h2>
        <DasSettings
          company={company}
          mes={mes}
          write={admin}
          mei={das.tipo === "mei"}
        />
      </div>
      {das.tipo === "simples" ? (
        <Simples das={das} />
      ) : (
        <>
          <div className="cash-line">
            <div>
              <p>Atividade</p>
              <strong>{activities[das.atividade]}</strong>
            </div>
            <div>
              <p>Receita do ano / limite</p>
              <strong>
                <Money value={das.receitaAno} /> / <Money value={das.limite} />
              </strong>
            </div>
          </div>
          <dl className="cash-line">
            {(["inss", "icms", "iss"] as const).map((key) => (
              <div key={key}>
                <dt>{key.toUpperCase()}</dt>
                <dd>
                  <Money value={das[key]} />
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {das.avisos.length > 0 && (
        <ul
          aria-label="Avisos da apuração"
          className="list-disc space-y-1 rounded-xl bg-amber-50 py-3 pr-4 pl-8 text-sm text-amber-950"
        >
          {das.avisos.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
      <div className="cash-line border-t border-stone-200 pt-4">
        <div>
          <p>
            {das.tipo === "mei" ? "DAS fixo mensal" : "Total estimado do DAS"}
          </p>
          <strong className="text-xl">
            <Money value={das.valor} />
          </strong>
        </div>
        <div>
          <p>Vencimento padrão</p>
          <strong>{das.vencimento.split("-").reverse().join("/")}</strong>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {das.guia?.canceladoEm && <span>Guia cancelada</span>}
          {children}
        </div>
      </div>
    </Card>
  );
}
