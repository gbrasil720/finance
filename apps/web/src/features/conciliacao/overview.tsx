import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Check, CircleCheck, Link2, Plus } from "lucide-react";
import { useState } from "react";
import { Retry, useAction } from "../company/common";
import { Bank, Reconcile, Records } from "../company/icons";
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
          "Para revisar": linhas.length,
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
        Diferença = o que falta no banco menos o que falta no sistema. Quando
        tudo estiver conciliado, ela fica zerada.
        {linhas.length === 2000 &&
          " Exibindo e somando apenas as primeiras 2.000 pendências."}
      </p>
      {imported && !history && (
        <ol className="rec-steps">
          <li>
            <strong>Confirme</strong> os pares que encontramos com o mesmo
            valor.
          </li>
          <li>
            <strong>Resolva</strong> o que está só no banco: crie no sistema,
            vincule ou ignore.
          </li>
          <li>
            <strong>Confira</strong> o que está só no sistema.
          </li>
        </ol>
      )}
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
              <Bank />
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
const days = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
function reason(line: Line, match: { data: string }) {
  const d = days(line.data, match.data);
  return `Mesmo valor · ${d ? `${d} ${d === 1 ? "dia" : "dias"} de diferença` : "mesma data"}`;
}
function Board(props: Context & { data: Pending }) {
  const {
    write,
    data: { linhas, movimentos },
  } = props;
  const [link, setLink] = useState<Line>();
  const [launch, setLaunch] = useState<Line>();
  const action = useAction();
  const sync = useSync(props);
  function apply(fn: () => Promise<unknown>, balance = false) {
    return action.run(async () => {
      await fn();
      await sync(balance);
      setLaunch(undefined);
      setLink(undefined);
    });
  }
  function match(line: Line, movimentoId: string) {
    return apply(() =>
      api.conciliar({ pares: [{ linhaId: line.id, movimentoId }] }),
    );
  }
  const found = linhas.filter((l) => l.sugestoes.length);
  const bankOnly = linhas.filter((l) => !l.sugestoes.length);
  const suggested = new Set(
    linhas.flatMap((l) => l.sugestoes.map((s) => s.id)),
  );
  const systemOnly = movimentos.filter((m) => !suggested.has(m.id));
  const options = link
    ? movimentos
        .filter((m) => m.valor === link.valor)
        .sort((a, b) => days(a.data, link.data) - days(b.data, link.data))
    : [];
  return (
    <>
      {!launch && !link && action.feedback}
      {!!found.length && (
        <section className="rec-group">
          <header>
            <div>
              <h2>
                <Reconcile />
                Encontramos no sistema <Badge>{found.length}</Badge>
              </h2>
              <p>
                Mesmo valor no banco e no sistema. Confira e confirme para
                conciliar.
              </p>
            </div>
            {write && <Bulk {...props} lines={found} disabled={action.busy} />}
          </header>
          {found.map((line) => (
            <Pair
              key={line.id}
              line={line}
              write={write}
              busy={action.busy}
              match={match}
              other={() => setLink(line)}
            />
          ))}
        </section>
      )}
      {!!bankOnly.length && (
        <section className="rec-group">
          <header>
            <div>
              <h2>
                <Bank />
                Só no banco <Badge variant="secondary">{bankOnly.length}</Badge>
              </h2>
              <p>
                Não encontramos estes lançamentos no sistema. Crie o lançamento,
                vincule a um movimento existente ou ignore.
              </p>
            </div>
          </header>
          {bankOnly.map((line) => (
            <Card key={line.id} className="panel">
              <Entry row={line} />
              {write && (
                <div className="rec-actions">
                  <Button
                    size="sm"
                    disabled={action.busy}
                    onClick={() => setLaunch(line)}
                  >
                    <Plus />
                    Criar no sistema
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={action.busy}
                    onClick={() => setLink(line)}
                  >
                    <Link2 />
                    Vincular manualmente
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
            </Card>
          ))}
        </section>
      )}
      {!linhas.length && (
        <p className="mt-6" role="status">
          Todas as linhas do banco foram tratadas.
        </p>
      )}
      {!!systemOnly.length && (
        <section className="rec-group">
          <header>
            <div>
              <h2>
                <Records />
                Só no sistema{" "}
                <Badge variant="secondary">{systemOnly.length}</Badge>
              </h2>
              <p>
                Lançados no sistema neste período, mas fora do extrato. Confira
                se o banco ainda vai processar ou se foram lançados na conta
                errada.
              </p>
            </div>
          </header>
          {systemOnly.map((row) => (
            <Card key={row.id} className="panel">
              <Entry row={row} />
            </Card>
          ))}
        </section>
      )}
      {write && link && (
        <Modal
          title="Vincular manualmente"
          busy={action.busy}
          close={() => setLink(undefined)}
        >
          <div className="grid gap-4">
            <Entry row={link} />
            <p>
              {options.length
                ? "Escolha o movimento do sistema que corresponde a esta linha. Só aparecem movimentos com o mesmo valor."
                : "Nenhum movimento do sistema tem este valor. Use “Criar no sistema”."}
            </p>
            {options.map((row) => (
              <div key={row.id} className="rec-option">
                <Entry row={row} />
                <Button
                  size="sm"
                  disabled={action.busy}
                  onClick={() => match(link, row.id)}
                >
                  Vincular
                </Button>
              </div>
            ))}
            {action.feedback}
          </div>
        </Modal>
      )}
      {write && launch && (
        <Modal
          title="Criar no sistema"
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
              Cria um movimento na conta com este valor e data, já conciliado
              com a linha do banco.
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
            <Footer busy={action.busy} label="Criar e conciliar" />
          </form>
        </Modal>
      )}
    </>
  );
}
function Pair({
  line,
  write,
  busy,
  match,
  other,
}: {
  line: Line;
  write: boolean;
  busy: boolean;
  match: (line: Line, id: string) => void;
  other: () => void;
}) {
  const best = line.sugestoes[0];
  if (!best) return null;
  return (
    <Card className="panel rec-pair">
      <div>
        <small>Banco</small>
        <Entry row={line} />
      </div>
      <ArrowLeftRight aria-hidden />
      <div>
        <small>Sistema</small>
        <Entry row={best} />
      </div>
      <footer>
        <p>
          <CircleCheck />
          {reason(line, best)}
        </p>
        {write && (
          <div className="rec-actions">
            <Button size="sm" variant="ghost" disabled={busy} onClick={other}>
              {line.sugestoes.length > 1 ? "Escolher outro" : "Não é este"}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => match(line, best.id)}
            >
              <Check />
              Confirmar
            </Button>
          </div>
        )}
      </footer>
    </Card>
  );
}
