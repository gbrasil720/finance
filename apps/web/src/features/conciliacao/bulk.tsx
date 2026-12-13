import { Button } from "@gestor-financeiro/ui/components/button";
import { CheckCheck } from "lucide-react";
import { useState } from "react";
import { useAction } from "../company/common";
import { Modal } from "../company/modal";
import { plan } from "./plan";
import { api, type Context, type Line, useSync } from "./shared";
export function Bulk(props: Context & { lines: Line[]; disabled: boolean }) {
  const [open, set] = useState(false);
  const action = useAction();
  const sync = useSync(props);
  const { pairs, conflicts } = plan(props.lines);
  if (!pairs.length) return null;
  return (
    <div>
      <Button disabled={props.disabled} onClick={() => set(true)}>
        <CheckCheck />
        Confirmar todos ({pairs.length})
      </Button>
      {open && (
        <Modal
          title="Confirmar todos"
          busy={action.busy}
          close={() => set(false)}
        >
          <p>
            Vamos conciliar <strong>{pairs.length}</strong> linhas do banco com
            os movimentos encontrados no sistema.
          </p>
          {!!conflicts && (
            <p>
              {conflicts} linhas apontam para um movimento já usado por outra e
              ficarão para você decidir.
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
              Confirmar {pairs.length}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
