import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useState } from "react";
import { UserError, useAction } from "../company/common";
import { Footer, Modal } from "../company/modal";
import {
  type Account,
  api,
  cents,
  type DialogProps,
  iso,
  useRefresh,
} from "./shared";
export function Movement({
  accounts,
  transfer,
  company,
  close,
}: DialogProps & { accounts: Account[]; transfer: boolean }) {
  const [origin, setOrigin] = useState(accounts[0]?.id);
  const [target, setTarget] = useState(accounts[1]?.id);
  const [tipo, setTipo] = useState<"entrada" | "saida">("entrada");
  const { busy, run, feedback } = useAction();
  const refresh = useRefresh(company);
  const title = transfer ? "Transferir" : "Lançar movimento";
  const source = transfer ? "De" : "Conta";
  return (
    <Modal title={title} busy={busy} close={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          run(async () => {
            const valor = cents(String(fields.get("valor")));
            if (valor <= 0)
              throw new UserError("Informe um valor maior que zero.");
            const data = String(fields.get("data"));
            const descricao = String(fields.get("descricao")).trim();
            if (transfer)
              await api.movimento.transferir({
                origemId: origin,
                destinoId: target,
                valor,
                data,
                descricao: descricao || undefined,
              });
            else
              await api.movimento.lancar({
                contaId: origin,
                tipo,
                valor,
                data,
                descricao,
              });
            await refresh();
            close();
          });
        }}
      >
        <Label>
          {source}
          <Select
            aria-label={source}
            value={origin}
            onValueChange={(id) => {
              if (id === target) setTarget(origin);
              setOrigin(id);
            }}
          >
            {accounts.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.nome}
              </SelectItem>
            ))}
          </Select>
        </Label>
        {transfer ? (
          <Label>
            Para
            <Select aria-label="Para" value={target} onValueChange={setTarget}>
              {accounts
                .filter((a) => a.id !== origin)
                .map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.nome}
                  </SelectItem>
                ))}
            </Select>
          </Label>
        ) : (
          <Label>
            Tipo
            <Select
              aria-label="Tipo"
              value={tipo}
              onValueChange={(value) =>
                setTipo(value === "entrada" ? "entrada" : "saida")
              }
            >
              <SelectItem value="entrada">Entrada</SelectItem>
              <SelectItem value="saida">Saída</SelectItem>
            </Select>
          </Label>
        )}
        <Label>
          Valor (R$)
          <Input required inputMode="decimal" name="valor" placeholder="0,00" />
        </Label>
        <Label>
          Data
          <Input required type="date" name="data" defaultValue={iso()} />
        </Label>
        <Label>
          {transfer ? "Descrição (opcional)" : "Descrição"}
          <Input required={!transfer} name="descricao" maxLength={200} />
        </Label>
        {feedback}
        <Footer busy={busy} label={title} />
      </form>
    </Modal>
  );
}
