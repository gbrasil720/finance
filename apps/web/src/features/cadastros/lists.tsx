import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Retry, useAction } from "@/features/company/common";
import { api, Footer, Inactive, Modal, type Props, useRefresh } from "./shared";

type Item =
  | Awaited<ReturnType<typeof api.centroCusto.listar>>[number]
  | Awaited<ReturnType<typeof api.conta.listar>>[number];
export function Lists({
  company,
  edit,
  kind,
}: { kind: "conta" | "centroCusto" | "formaPagamento" } & Props) {
  const plan = kind === "conta";
  const service = api[kind];
  const [all, setAll] = useState(false);
  const [current, setCurrent] = useState<Item | null>();
  const action = useAction();
  const refresh = useRefresh(company);
  const query = useQuery<Item[]>({
    queryKey: ["cadastros", company, kind],
    queryFn: () => service.listar({ incluirInativos: true }),
  });
  const rows = query.data?.filter((row) => all || row.ativo) ?? [];
  const add = plan
    ? "Nova conta"
    : kind === "centroCusto"
      ? "Novo centro de custo"
      : "Nova forma de pagamento";
  return (
    <>
      <div className="line">
        <Inactive value={all} change={setAll} />
        {edit && <Button onClick={() => setCurrent(null)}>{add}</Button>}
      </div>
      {plan && (
        <p>
          As contas de primeiro nível são as linhas da DRE. Use pontos para
          indicar subcontas, como 1.1 e 1.1.02.
        </p>
      )}
      {action.feedback}
      {query.isError ? (
        <Retry />
      ) : query.isPending ? (
        <p>Carregando…</p>
      ) : plan && query.data.length === 0 && edit ? (
        <Template refresh={refresh} />
      ) : rows.length === 0 ? (
        <p>Nenhum cadastro encontrado.</p>
      ) : (
        rows.map((row) => (
          <div key={row.id} className="line record-item">
            <span
              className="min-w-0 wrap-anywhere"
              style={
                "codigo" in row
                  ? {
                      paddingInlineStart:
                        Math.min(6, row.codigo.split(".").length - 1) * 14,
                      fontWeight: row.codigo.includes(".") ? 400 : 650,
                    }
                  : undefined
              }
            >
              {"codigo" in row && (
                <span className="mr-3 font-mono text-sm">{row.codigo}</span>
              )}
              {row.nome}{" "}
              {!row.ativo && <Badge variant="secondary">Inativo</Badge>}
            </span>
            {edit && (
              <div className="record-actions flex flex-wrap">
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
          plan={plan}
          item={current}
          title={current ? "Renomear" : add}
          close={() => setCurrent(undefined)}
          save={async (nome, codigo) => {
            if (current) await service.atualizar({ id: current.id, nome });
            else if (kind === "conta") await api.conta.criar({ nome, codigo });
            else await api[kind].criar({ nome });
            await refresh();
          }}
        />
      )}
    </>
  );
}
function Editor({
  plan,
  item,
  title,
  close,
  save,
}: {
  plan: boolean;
  item: Item | null;
  title: string;
  close: () => void;
  save: (nome: string, codigo: string) => Promise<void>;
}) {
  const action = useAction();
  return (
    <Modal title={title} close={close} busy={action.busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          action.run(async () => {
            await save(String(data.get("nome")), String(data.get("codigo")));
            close();
          });
        }}
      >
        {plan && (
          <Label>
            Código
            <Input
              name="codigo"
              required
              readOnly={!!item}
              defaultValue={item && "codigo" in item ? item.codigo : ""}
              placeholder="Ex. 1.1"
            />
          </Label>
        )}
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
type Sector = Parameters<typeof api.conta.aplicarModelo>[0]["setor"];
function Template({ refresh }: { refresh: () => Promise<void> }) {
  const [setor, select] = useState<Sector>("comercio");
  const action = useAction();
  return (
    <div className="grid gap-4 rounded-xl bg-stone-50 p-5">
      <h2>Monte seu plano de contas</h2>
      <p>
        Escolha o setor da empresa para criar as contas e formas de pagamento
        padrão. Você poderá renomear ou desativar cada item depois.
      </p>
      <div className="line">
        <div className="w-48">
          <Select
            aria-label="Setor da empresa"
            value={setor}
            onValueChange={(v) => select(v as Sector)}
          >
            <SelectItem value="comercio">Comércio</SelectItem>
            <SelectItem value="servicos">Serviços</SelectItem>
            <SelectItem value="industria">Indústria</SelectItem>
          </Select>
        </div>
        <Button
          disabled={action.busy}
          onClick={() =>
            action.run(async () => {
              await api.conta.aplicarModelo({ setor });
              await refresh();
            })
          }
        >
          Começar com modelo
        </Button>
      </div>
      {action.feedback}
    </div>
  );
}
