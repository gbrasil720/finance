import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useQuery } from "@tanstack/react-query";
import { Undo2 } from "lucide-react";
import { useState } from "react";
import { Retry, useAction } from "../company/common";
import { Entry } from "./entry";
import { api, type Context, useSync } from "./shared";
export function History(props: Context) {
  const { company, contaId, write } = props;
  const [situacao, set] = useState<"conciliadas" | "ignoradas">("conciliadas");
  const query = useQuery({
    queryKey: ["conciliacao", company, contaId, situacao],
    queryFn: () => api.historico({ contaId, situacao }),
  });
  const action = useAction();
  const sync = useSync(props);
  return (
    <section className="mt-5 grid grid-cols-1 gap-3">
      <div className="line">
        <h2>Histórico</h2>
        <Select
          aria-label="Situação"
          value={situacao}
          onValueChange={(v) => set(v === "ignoradas" ? v : "conciliadas")}
        >
          <SelectItem value="conciliadas">Conciliadas</SelectItem>
          <SelectItem value="ignoradas">Ignoradas</SelectItem>
        </Select>
      </div>
      {action.feedback}
      {query.isError ? (
        <Retry />
      ) : query.isPending ? (
        <p>Carregando histórico…</p>
      ) : !query.data.length ? (
        <p>Nenhuma linha nesta situação.</p>
      ) : (
        <>
          {write && (
            <p>
              Desfazer devolve a linha às pendências e mantém o movimento no
              sistema.
            </p>
          )}
          {query.data.length === 500 && (
            <p>Exibindo as 500 linhas mais recentes.</p>
          )}
          {query.data.map((row) => (
            <Card key={row.id} className="panel">
              <Entry row={row} />
              <div className="line">
                {row.ignoradoEm ? (
                  <p>
                    Ignorada em{" "}
                    {new Date(row.ignoradoEm).toLocaleDateString("pt-BR")}
                  </p>
                ) : (
                  <p>
                    No sistema: {row.movimento} ·{" "}
                    {row.movimentoData?.split("-").reverse().join("/")}
                  </p>
                )}
                {write && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={action.busy}
                    onClick={() =>
                      action.run(async () => {
                        await api.desfazer({ linhaId: row.id });
                        await sync(true);
                      })
                    }
                  >
                    <Undo2 />
                    Desfazer
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </>
      )}
    </section>
  );
}
