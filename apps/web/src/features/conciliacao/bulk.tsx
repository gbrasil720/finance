import { Button } from "@gestor-financeiro/ui/components/button";
import { useState } from "react";
import { useAction } from "../company/common";
import { Modal } from "../company/modal";
import { api, type Context, type Line, useSync } from "./shared";
export function plan(lines: Line[]) {
  const winners = new Map<string, { linhaId: string; score: number }>();
  let count = 0;
  for (const line of lines) {
    const top = line.sugestoes[0];
    if (!top) continue;
    count++;
    const current = winners.get(top.id);
    if (!current || current.score < top.score)
      winners.set(top.id, { linhaId: line.id, score: top.score });
  }
  return {
    pairs: Array.from(winners, ([movimentoId, { linhaId }]) => ({
      movimentoId,
      linhaId,
    })),
    conflicts: count - winners.size,
  };
}
export function Bulk(props: Context & { lines: Line[]; disabled: boolean }) {
  const [open, set] = useState(false);
  const action = useAction();
  const sync = useSync(props);
  const { pairs, conflicts } = plan(props.lines);
  if (!pairs.length) return null;
  return (
    <div className="line mt-5">
      <Button
        variant="outline"
        className="h-auto max-w-full whitespace-normal"
        disabled={props.disabled}
        onClick={() => set(true)}
      >
        Conciliar todas as sugestões
      </Button>
      {open && (
        <Modal
          title="Confirmar sugestões"
          busy={action.busy}
          close={() => set(false)}
        >
          <p>
            Serão conciliadas <strong>{pairs.length}</strong> linhas usando a
            primeira sugestão de cada uma.
          </p>
          {!!conflicts && (
            <p>
              Linhas em conflito que continuarão pendentes: {conflicts}. Para
              cada movimento repetido, vale a sugestão com maior pontuação.
            </p>
          )}
          {action.feedback}
          <div className="line">
            <Button
              variant="outline"
              disabled={action.busy}
              onClick={() => set(false)}
            >
              Cancelar
            </Button>
            <Button
              disabled={action.busy}
              onClick={() =>
                action.run(async () => {
                  try {
                    for (let i = 0; i < pairs.length; i += 500)
                      await api.conciliar({ pares: pairs.slice(i, i + 500) });
                    set(false);
                  } finally {
                    await sync();
                  }
                }, "Não foi possível concluir todas as conciliações. Confira as pendências atualizadas.")
              }
            >
              Conciliar {pairs.length}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
