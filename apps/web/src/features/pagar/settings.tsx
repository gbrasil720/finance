import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Retry, UserError, useAction } from "../company/common";
import { Footer, Modal } from "../company/modal";
import { cents, Money } from "../tesouraria/shared";
import { api, decimal, type Props } from "./shared";
export function ApprovalLimit({
  company,
  admin,
}: Pick<Props, "company" | "admin">) {
  const [open, show] = useState(false);
  const { busy, run, feedback } = useAction();
  const query = useQuery({
    queryKey: ["pagar", company, "config"],
    queryFn: () => api.config.obter(),
    enabled: open,
  });
  const limit = query.data?.limiteAprovacao;
  return (
    <>
      <Button variant="outline" onClick={() => show(true)}>
        Limite de aprovação
      </Button>
      {open && (
        <Modal
          title="Limite de aprovação"
          busy={busy}
          close={() => show(false)}
        >
          <p>
            Contas com valor igual ou superior ao limite precisam de aprovação
            antes do pagamento. Em compras parceladas, vale o valor total.
          </p>
          {query.isError ? (
            <Retry />
          ) : query.isPending ? (
            <p>Carregando limite…</p>
          ) : admin ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const raw = String(
                  new FormData(event.currentTarget).get("limite"),
                ).trim();
                run(async () => {
                  const limiteAprovacao = raw ? cents(raw) : null;
                  if (limiteAprovacao !== null && limiteAprovacao <= 0)
                    throw new UserError(
                      "Informe um limite maior que zero ou deixe em branco.",
                    );
                  await api.config.definir({ limiteAprovacao });
                  await query.refetch();
                  show(false);
                });
              }}
            >
              <Label>
                Limite (R$)
                <Input
                  name="limite"
                  inputMode="decimal"
                  placeholder="Sem limite"
                  defaultValue={limit == null ? "" : decimal(limit)}
                />
              </Label>
              <p>Deixe em branco para desativar a exigência de aprovação.</p>
              {feedback}
              <Footer busy={busy} />
            </form>
          ) : (
            <>
              <strong>
                {limit == null ? (
                  "Sem limite definido"
                ) : (
                  <Money value={limit} />
                )}
              </strong>
              <Button variant="outline" onClick={() => show(false)}>
                Fechar
              </Button>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
