import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Retry, useAction } from "@/features/company/common";
import { api, Footer, Inactive, Modal, type Props, useRefresh } from "./shared";

type Item = Awaited<ReturnType<typeof api.centroCusto.listar>>[number];
export function Lists({
  company,
  edit,
  kind,
}: { kind: "centroCusto" | "formaPagamento" } & Props) {
  const service = api[kind];
  const [all, setAll] = useState(false);
  const [current, setCurrent] = useState<Item | null>();
  const action = useAction();
  const refresh = useRefresh(company);
  const query = useQuery({
    queryKey: ["cadastros", company, kind, all],
    queryFn: () => service.listar({ incluirInativos: all }),
  });
  const add =
    kind === "centroCusto" ? "Novo centro de custo" : "Nova forma de pagamento";
  return (
    <>
      <div className="line">
        <Inactive value={all} change={setAll} />
        {edit && <Button onClick={() => setCurrent(null)}>{add}</Button>}
      </div>
      {action.feedback}
      {query.isError ? (
        <Retry />
      ) : query.isPending ? (
        <p>Carregando…</p>
      ) : query.data.length === 0 ? (
        <p>Nenhum cadastro encontrado.</p>
      ) : (
        query.data.map((row) => (
          <div key={row.id} className="line">
            <span className="min-w-0 wrap-anywhere">
              {row.nome}{" "}
              {!row.ativo && <Badge variant="secondary">Inativo</Badge>}
            </span>
            {edit && (
              <div className="flex flex-wrap">
                <Button variant="ghost" onClick={() => setCurrent(row)}>
                  Renomear
                </Button>
                <Button
                  variant="outline"
                  disabled={action.busy}
                  onClick={() =>
                    action.run(async () => {
                      await service.atualizar({
                        id: row.id,
                        ativo: !row.ativo,
                      });
                      await refresh();
                    })
                  }
                >
                  {row.ativo ? "Desativar" : "Reativar"}
                </Button>
              </div>
            )}
          </div>
        ))
      )}
      {edit && current !== undefined && (
        <Editor
          item={current}
          title={current ? "Renomear" : add}
          close={() => setCurrent(undefined)}
          save={async (nome) => {
            if (current) await service.atualizar({ id: current.id, nome });
            else await service.criar({ nome });
            await refresh();
          }}
        />
      )}
    </>
  );
}
function Editor({
  item,
  title,
  close,
  save,
}: {
  item: Item | null;
  title: string;
  close: () => void;
  save: (nome: string) => Promise<void>;
}) {
  const action = useAction();
  return (
    <Modal title={title} close={close} busy={action.busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const nome = String(new FormData(e.currentTarget).get("nome"));
          action.run(async () => {
            await save(nome);
            close();
          });
        }}
      >
        <Label>
          Nome
          <Input
            name="nome"
            required
            maxLength={200}
            defaultValue={item?.nome}
          />
        </Label>
        {action.feedback}
        <Footer busy={action.busy} />
      </form>
    </Modal>
  );
}
