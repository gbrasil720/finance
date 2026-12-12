import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useState } from "react";
import { useAction } from "../company/common";
import { Footer, Modal } from "../company/modal";
import {
  type Account,
  api,
  cents,
  type DialogProps,
  iso,
  labels,
  useRefresh,
} from "./shared";
export function AccountForm({
  account,
  company,
  close,
}: DialogProps & { account: Account | null }) {
  const [tipo, setTipo] = useState<Account["tipo"]>(
    account?.tipo ?? "corrente",
  );
  const { busy, run, feedback } = useAction();
  const refresh = useRefresh(company);
  async function finish() {
    await refresh();
    close();
  }
  return (
    <Modal
      title={account ? "Editar conta" : "Nova conta"}
      busy={busy}
      close={close}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const get = (name: string) => String(data.get(name) ?? "").trim();
          run(async () => {
            const dados = {
              nome: get("nome"),
              tipo,
              banco: get("banco"),
              agencia: get("agencia"),
              numero: get("numero"),
              saldoInicial: cents(get("saldo")),
              dataSaldoInicial: get("data"),
            };
            if (account) await api.conta.atualizar({ id: account.id, dados });
            else await api.conta.criar(dados);
            await finish();
          });
        }}
      >
        <Label>
          Nome
          <Input
            required
            name="nome"
            maxLength={100}
            defaultValue={account?.nome}
          />
        </Label>
        <Label>
          Tipo
          <Select
            aria-label="Tipo"
            value={tipo}
            onValueChange={(value) => setTipo(value as Account["tipo"])}
          >
            {Object.entries(labels).map(([key, label]) => (
              <SelectItem key={key} value={key}>
                {label}
              </SelectItem>
            ))}
          </Select>
        </Label>
        <Label>
          Banco
          <Input
            name="banco"
            maxLength={100}
            defaultValue={account?.banco ?? ""}
          />
        </Label>
        <div className="grid grid-cols-2 gap-3">
          <Label>
            Agência
            <Input
              name="agencia"
              maxLength={20}
              defaultValue={account?.agencia ?? ""}
            />
          </Label>
          <Label>
            Número
            <Input
              name="numero"
              maxLength={30}
              defaultValue={account?.numero ?? ""}
            />
          </Label>
        </div>
        <Label>
          Saldo inicial (R$)
          <Input
            required
            name="saldo"
            defaultValue={((account?.saldoInicial ?? 0) / 100)
              .toFixed(2)
              .replace(".", ",")}
          />
        </Label>
        <Label>
          Data do saldo inicial
          <Input
            required
            type="date"
            name="data"
            defaultValue={account?.dataSaldoInicial ?? iso()}
          />
        </Label>
        {account && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api.conta.atualizar({
                  id: account.id,
                  dados: { ativo: !account.ativo },
                });
                await finish();
              })
            }
          >
            {account.ativo ? "Desativar" : "Reativar"} conta
          </Button>
        )}
        {feedback}
        <Footer busy={busy} />
      </form>
    </Modal>
  );
}
