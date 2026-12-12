import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, CircleCheck, Landmark, Link2 } from "lucide-react";
import { useState } from "react";
import { Retry, useAction } from "../company/common";
import { Footer, Modal } from "../company/modal";
import { Money } from "../tesouraria/shared";
import { Bulk } from "./bulk";
import { Entry } from "./entry";
import { History } from "./history";
import {
  api,
  type Context,
  type Line,
  type Pending,
  total,
  useSync,
} from "./shared";
import "./reconcile.css";
export function Overview(props: Context) {
  const { company, contaId, write } = props;
  const [history, showHistory] = useState(false);
  const query = useQuery({
    queryKey: ["conciliacao", company, contaId, "pendentes"],
    queryFn: () => api.pendentes({ contaId }),
  });
  if (query.isError) return <Retry />;
  if (query.isPending) return <p>Carregando extrato…</p>;
  const { linhas, movimentos, conciliadas, ignoradas } = query.data;
  const imported = linhas.length + conciliadas + ignoradas > 0;
  return (
    <section className="reconcile">
      <div className="rec-summary">
        {Object.entries({
          Pendentes: linhas.length,
          Conciliadas: conciliadas,
          Ignoradas: ignoradas,
        }).map(([label, count]) => (
          <Card key={label} className="panel">
            <p>{label}</p>
            <strong>{count}</strong>
          </Card>
        ))}
        <Card className="panel">
          <p>Diferença</p>
          <strong>
            <Money value={total(linhas) - total(movimentos)} />
          </strong>
        </Card>
      </div>
      <p>
        Diferença = total pendente no banco menos movimentos sem par no período.
        {linhas.length === 2000 &&
          " Exibindo e somando apenas as primeiras 2.000 pendências."}
      </p>
      <div
        className="rec-actions mt-6"
        role="group"
        aria-label="Visão da conta"
      >
        <Button
          aria-pressed={!history}
          variant={history ? "ghost" : "secondary"}
          onClick={() => showHistory(false)}
        >
          Pendências
        </Button>
        <Button
          aria-pressed={history}
          variant={history ? "secondary" : "ghost"}
          onClick={() => showHistory(true)}
        >
          Histórico
        </Button>
      </div>
      {history ? (
        <History {...props} />
      ) : linhas.length || movimentos.length ? (
        <Board {...props} data={query.data} />
      ) : (
        <Card className="panel empty">
          {imported ? (
            <>
              <CircleCheck className="text-emerald-700" />
              <h2>Tudo em dia</h2>
              <p>Não há linhas pendentes neste extrato.</p>
            </>
          ) : (
            <>
              <Landmark />
              <h2>Nenhum extrato importado</h2>
              <p>
                {write
                  ? "Use “Importar extrato” para comparar um arquivo OFX ou CSV com esta conta."
                  : "Os lançamentos aparecerão aqui após a primeira importação."}
              </p>
            </>
          )}
        </Card>
      )}
    </section>
  );
}
function Board(props: Context & { data: Pending }) {
  const {
    write,
    data: { linhas, movimentos },
  } = props;
  const [id, select] = useState<string>();
  const [launch, setLaunch] = useState<Line>();
  const selected = linhas.find((l) => l.id === id);
  const action = useAction();
  const sync = useSync(props);
  function apply(fn: () => Promise<unknown>, balance = false) {
    return action.run(async () => {
      await fn();
      select(undefined);
      await sync(balance);
      setLaunch(undefined);
    });
  }
  function match(line: Line, movimentoId: string) {
    return apply(() =>
      api.conciliar({ pares: [{ linhaId: line.id, movimentoId }] }),
    );
  }
  const ordered = selected
    ? [...movimentos].sort(
        (a, b) =>
          Number(b.valor === selected.valor) -
          Number(a.valor === selected.valor),
      )
    : movimentos;
  return (
    <>
      {!launch && action.feedback}
      {write && !selected && (
        <Bulk {...props} lines={linhas} disabled={action.busy} />
      )}
      <div className="rec-board">
        <section>
          <h2>
            <Landmark />
            Extrato do banco <Badge variant="secondary">{linhas.length}</Badge>
          </h2>
          {!linhas.length && (
            <p className="mt-3" role="status">
              Todas as linhas do banco foram tratadas. Confira os movimentos do
              sistema que não aparecem no extrato.
            </p>
          )}
          {(selected ? [selected] : linhas).map((line) => (
            <Card key={line.id} className="panel" data-selected={!!selected}>
              <Entry row={line} />
              {selected ? (
                <Button
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => select(undefined)}
                >
                  Cancelar seleção
                </Button>
              ) : (
                <>
                  <Suggestion
                    line={line}
                    write={write}
                    busy={action.busy}
                    match={match}
                  />
                  {write && (
                    <div className="rec-actions">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={action.busy}
                        onClick={() => select(line.id)}
                      >
                        <Link2 />
                        Escolher par
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={action.busy}
                        onClick={() => setLaunch(line)}
                      >
                        Lançar no sistema
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={action.busy}
                        onClick={() =>
                          apply(() => api.ignorar({ linhaId: line.id }))
                        }
                      >
                        Ignorar
                      </Button>
                    </div>
                  )}
                </>
              )}
            </Card>
          ))}
        </section>
        <section>
          <h2>
            <BookOpen />
            No sistema <Badge variant="secondary">{movimentos.length}</Badge>
          </h2>
          <p className="mt-3" role="status">
            {!ordered.length
              ? "Nenhum movimento sem par no período."
              : selected
                ? ordered[0]?.valor === selected.valor
                  ? "Escolha um movimento com o mesmo valor e sinal. Os demais estão desativados."
                  : "Nenhum movimento tem o mesmo valor e sinal da linha selecionada."
                : "Movimentos sem par no período."}
          </p>
          {ordered.map((row) => (
            <Card
              key={row.id}
              className="panel"
              data-muted={!!selected && selected.valor !== row.valor}
            >
              <Entry row={row} />
              {write && selected && (
                <Button
                  disabled={action.busy || selected.valor !== row.valor}
                  onClick={() => match(selected, row.id)}
                >
                  Conciliar com esta linha
                </Button>
              )}
            </Card>
          ))}
        </section>
      </div>
      {write && launch && (
        <Modal
          title="Lançar no sistema"
          busy={action.busy}
          close={() => setLaunch(undefined)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const descricao = String(
                new FormData(e.currentTarget).get("descricao"),
              ).trim();
              apply(
                () =>
                  api.lancar({
                    linhaId: launch.id,
                    descricao: descricao || undefined,
                  }),
                true,
              );
            }}
          >
            <Entry row={launch} />
            <p>
              O lançamento atualizará o saldo da conta e ficará conciliado com
              esta linha.
            </p>
            <Label>
              Descrição
              <Input
                name="descricao"
                required
                maxLength={200}
                defaultValue={launch.descricao}
              />
            </Label>
            {action.feedback}
            <Footer busy={action.busy} label="Lançar e conciliar" />
          </form>
        </Modal>
      )}
    </>
  );
}
function Suggestion({
  line,
  write,
  busy,
  match,
}: {
  line: Line;
  write: boolean;
  busy: boolean;
  match: (line: Line, id: string) => void;
}) {
  const [id, set] = useState<string>();
  const best = line.sugestoes.find((s) => s.id === id) ?? line.sugestoes[0];
  if (!best) return <p>Sem sugestão de par</p>;
  return (
    <div className="rec-suggestion">
      <p>
        Sugestão: {best.descricao} ·{" "}
        {best.data.slice(5).split("-").reverse().join("/")} ·{" "}
        <Money flow value={best.valor} />
      </p>
      {write && (
        <div className="rec-actions">
          {line.sugestoes.length > 1 && (
            <Select
              aria-label="Outras sugestões"
              value={best.id}
              onValueChange={set}
            >
              {line.sugestoes.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.data.split("-").reverse().join("/")} · {s.descricao}
                </SelectItem>
              ))}
            </Select>
          )}
          <Button
            size="sm"
            disabled={busy}
            onClick={() => match(line, best.id)}
          >
            Conciliar
          </Button>
        </div>
      )}
    </div>
  );
}
