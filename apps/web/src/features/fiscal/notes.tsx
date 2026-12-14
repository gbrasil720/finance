import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Table } from "@gestor-financeiro/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { client } from "@/utils/orpc";
import { Retry } from "../company/common";
import { Modal } from "../company/modal";
import { Money } from "../tesouraria/shared";
import { Importer } from "./importer";
import type { Period } from "./page";

type Note = Awaited<ReturnType<typeof client.fiscal.listar>>[number];
const filters = { todas: "Todas", entrada: "Entradas", saida: "Saídas" };
const taxes = {
  baseIcms: "Base ICMS",
  icms: "ICMS",
  icmsSt: "ICMS-ST",
  ipi: "IPI",
  pis: "PIS",
  cofins: "Cofins",
};
function Items({
  company,
  note,
  close,
}: {
  company: string;
  note: Note;
  close: () => void;
}) {
  const { data, isError } = useQuery({
    queryKey: ["fiscal", company, "itens", note.id],
    queryFn: () => client.fiscal.itens({ id: note.id }),
  });
  return (
    <Modal
      title={`NF-e nº ${note.numero} · Série ${note.serie}`}
      busy={false}
      close={close}
    >
      <div className="min-w-0 text-sm wrap-anywhere">
        <p>
          Emitente · {note.emitenteNome} ({note.emitenteDocumento})
        </p>
        <p>
          Destinatário · {note.destinatarioNome} ({note.destinatarioDocumento})
        </p>
        <p>Chave · {note.chave}</p>
      </div>
      {isError ? (
        <Retry />
      ) : !data ? (
        <p>Carregando itens…</p>
      ) : !data.length ? (
        <p>Esta nota não tem itens.</p>
      ) : (
        <div className="budget-scroll min-w-0 wrap-anywhere">
          <Table aria-label="Itens da nota">
            <thead>
              <tr>
                <th>Item</th>
                <th>NCM</th>
                <th>CFOP</th>
                <th>CST</th>
                <th>Valor</th>
                {Object.values(taxes).map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((item) => (
                <tr key={item.n}>
                  <th scope="row">
                    {item.n}. {item.descricao}
                  </th>
                  <td>{item.ncm}</td>
                  <td>{item.cfop}</td>
                  <td>{item.cst}</td>
                  <td>
                    <Money value={item.valor} />
                  </td>
                  {(Object.keys(taxes) as (keyof typeof taxes)[]).map((key) => (
                    <td key={key}>
                      <Money value={item[key]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      <strong>
        Total da nota · <Money value={note.total} />
      </strong>
    </Modal>
  );
}
export function Notes({ company, mes, write }: Period) {
  const [filter, setFilter] = useState("todas");
  const [note, select] = useState<Note>();
  const { data, isError } = useQuery({
    queryKey: ["fiscal", company, "notas", mes],
    queryFn: () => client.fiscal.listar({ mes }),
  });
  const visible = data?.filter((n) => filter === "todas" || n.lado === filter);
  return (
    <>
      {write && <Importer company={company} />}
      {isError ? (
        <Retry />
      ) : !data ? (
        <p>Carregando notas…</p>
      ) : (
        <>
          {data.length === 1000 && (
            <p className="cash-alert">
              A lista e os totais consideram apenas as 1.000 notas mais recentes
              do mês.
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
              <h2>Notas fiscais</h2>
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
            {visible?.length ? (
              <div className="divide-y">
                {visible.map((n) => (
                  <Button
                    variant="ghost"
                    key={n.id}
                    type="button"
                    onClick={() => select(n)}
                    className="flex w-full cursor-pointer flex-wrap items-center gap-3 py-4 text-left hover:bg-stone-50"
                  >
                    <span className="min-w-0 flex-[1_1_180px]">
                      <strong
                        className={
                          n.canceladaEm ? "text-stone-500 line-through" : ""
                        }
                      >
                        NF-e {n.numero} ·{" "}
                        {n.lado === "entrada"
                          ? n.emitenteNome
                          : n.destinatarioNome}
                      </strong>
                      <span className="block text-sm text-stone-600">
                        {n.emissao.split("-").reverse().join("/")} ·{" "}
                        {n.lado === "entrada" ? "Entrada" : "Saída"}
                      </span>
                    </span>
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
                  ? "Nenhuma nota com este filtro."
                  : "Nenhuma nota emitida neste mês foi importada."}
              </p>
            )}
          </Card>
        </>
      )}
      {note && (
        <Items company={company} note={note} close={() => select(undefined)} />
      )}
    </>
  );
}
