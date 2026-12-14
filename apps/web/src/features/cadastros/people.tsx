import { isValidCnpj, normalizeCnpj } from "@gestor-financeiro/auth/cnpj";
import { Alert } from "@gestor-financeiro/ui/components/alert";
import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@gestor-financeiro/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Retry, useAction } from "@/features/company/common";
import {
  fonteDe,
  SourceBadge,
  type SourceChoice,
  SourceFilter,
} from "@/features/company/source-badge";
import { client } from "@/utils/orpc";
import { Importer } from "./importer";
import {
  api,
  Footer,
  formatDocument,
  Inactive,
  Modal,
  type Props,
  useRefresh,
} from "./shared";

type Person = Awaited<ReturnType<typeof api.pessoa.listar>>[number];

export function People({ company, edit }: Props) {
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("todos");
  const [source, setSource] = useState<SourceChoice>("all");
  const [current, setCurrent] = useState<Person | null>();
  const refresh = useRefresh(company);
  const action = useAction();
  const query = useQuery({
    queryKey: ["cadastros", company, "pessoa", search, filter, all],
    queryFn: () =>
      api.pessoa.listar({
        busca: search,
        papel:
          filter === "todos"
            ? undefined
            : filter === "cliente"
              ? "cliente"
              : "fornecedor",
        incluirInativos: all,
      }),
  });
  const visible =
    query.data?.filter(
      (item) => source === "all" || fonteDe(item) === source,
    ) ?? [];
  return (
    <>
      <div className="line">
        <Inactive value={all} change={setAll} />
        {edit && (
          <div className="flex flex-wrap gap-2">
            <Importer refresh={refresh} />
            <Button onClick={() => setCurrent(null)}>Novo cadastro</Button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="flex-[2_1_260px]">
          <Input
            type="search"
            maxLength={100}
            aria-label="Buscar por nome, e-mail ou documento"
            placeholder="Nome, e-mail ou CPF/CNPJ"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex-[1_1_160px]">
          <Select
            aria-label="Filtrar por tipo"
            value={filter}
            onValueChange={setFilter}
          >
            <SelectItem value="todos">Todos</SelectItem>
            <SelectItem value="cliente">Clientes</SelectItem>
            <SelectItem value="fornecedor">Fornecedores</SelectItem>
          </Select>
        </div>
      </div>
      <SourceFilter
        items={query.data ?? []}
        value={source}
        onChange={setSource}
      />
      {action.feedback}
      {query.isError ? (
        <Retry />
      ) : query.isPending ? (
        <p>Carregando…</p>
      ) : !visible.length ? (
        <p>Nenhum cliente ou fornecedor encontrado.</p>
      ) : (
        <div className="scroll records">
          <Table aria-label="Clientes e fornecedores">
            <TableHeader>
              <TableRow>
                {[
                  "Nome",
                  "CPF/CNPJ",
                  "Tipo",
                  "Contato",
                  ...(edit ? ["Ações"] : []),
                ].map((title) => (
                  <TableHead key={title}>{title}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium wrap-anywhere">
                    {p.nome} <SourceBadge item={p} />{" "}
                    {!p.ativo && <Badge variant="secondary">Inativo</Badge>}
                  </TableCell>
                  <TableCell data-label="Documento" data-empty={!p.documento}>
                    {formatDocument(p.documento) || "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {p.cliente && <Badge variant="secondary">Cliente</Badge>}
                      {p.fornecedor && (
                        <Badge variant="outline">Fornecedor</Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell
                    data-label="Contato"
                    data-empty={!p.email && !p.telefone}
                    className="wrap-anywhere"
                  >
                    <div>
                      <div>{p.email}</div>
                      {p.telefone || (!p.email && "—")}
                    </div>
                  </TableCell>
                  {edit && (
                    <TableCell>
                      <div className="record-actions flex flex-wrap">
                        <Button variant="ghost" onClick={() => setCurrent(p)}>
                          Editar
                        </Button>
                        <Button
                          variant="outline"
                          disabled={action.busy}
                          onClick={() =>
                            action.run(async () => {
                              await api.pessoa.atualizar({
                                id: p.id,
                                dados: { ativo: !p.ativo },
                              });
                              await refresh();
                            })
                          }
                        >
                          {p.ativo ? "Desativar" : "Reativar"}
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {query.data.length === 500 && (
            <p>
              Exibindo os primeiros 500 registros. Refine a busca para ver
              outros resultados.
            </p>
          )}
        </div>
      )}
      {edit && current !== undefined && (
        <PersonForm
          person={current}
          close={() => setCurrent(undefined)}
          refresh={refresh}
        />
      )}
    </>
  );
}
function PersonForm({
  person,
  close,
  refresh,
}: {
  person: Person | null;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const [doc, setDoc] = useState(formatDocument(person?.documento ?? null));
  const [nome, setNome] = useState(person?.nome ?? "");
  const [tipo, setTipo] = useState(
    person?.fornecedor ? (person.cliente ? "ambos" : "fornecedor") : "cliente",
  );
  const action = useAction();
  const lookup = useAction();
  // 14 positions is a CNPJ (letters allowed in the first 12); flag a bad DV.
  const cnpjErrado = normalizeCnpj(doc).length === 14 && !isValidCnpj(doc);
  return (
    <Modal
      title={person ? "Editar cadastro" : "Novo cadastro"}
      close={close}
      busy={action.busy || lookup.busy}
    >
      {person && <SourceBadge item={person} />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const dados = {
            nome,
            documento: doc,
            cliente: tipo !== "fornecedor",
            fornecedor: tipo !== "cliente",
            email: String(data.get("email")).trim(),
            telefone: String(data.get("telefone")),
          };
          action.run(async () => {
            if (person) await api.pessoa.atualizar({ id: person.id, dados });
            else await api.pessoa.criar(dados);
            await refresh();
            close();
          });
        }}
      >
        <div className="grid gap-2">
          <Label>
            CPF ou CNPJ
            <Input
              value={doc}
              onChange={(e) => setDoc(e.target.value)}
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={cnpjErrado}
              disabled={lookup.busy}
            />
          </Label>
          {cnpjErrado && (
            <Alert variant="destructive">
              CNPJ inválido: os dígitos verificadores (os 2 últimos) não
              conferem.
            </Alert>
          )}
          {isValidCnpj(doc) && (
            <Button
              type="button"
              variant="outline"
              disabled={lookup.busy || action.busy}
              onClick={() =>
                lookup.run(async () => {
                  const r = await client.empresa.consultarCnpj({
                    cnpj: normalizeCnpj(doc),
                  });
                  setNome(r.razaoSocial || r.nomeFantasia || nome);
                })
              }
            >
              Preencher nome pelo CNPJ
            </Button>
          )}
          {lookup.feedback}
        </div>
        <Label>
          Nome ou razão social
          <Input
            required
            maxLength={200}
            disabled={lookup.busy}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
        </Label>
        <div className="grid gap-2">
          <span className="text-sm font-medium">Tipo</span>
          <Select
            aria-label="Tipo de cadastro"
            value={tipo}
            onValueChange={setTipo}
          >
            <SelectItem value="cliente">Cliente</SelectItem>
            <SelectItem value="fornecedor">Fornecedor</SelectItem>
            <SelectItem value="ambos">Cliente e fornecedor</SelectItem>
          </Select>
        </div>
        <Label>
          E-mail
          <Input name="email" type="email" defaultValue={person?.email ?? ""} />
        </Label>
        <Label>
          Telefone
          <Input
            name="telefone"
            type="tel"
            maxLength={40}
            defaultValue={person?.telefone ?? ""}
          />
        </Label>
        {action.feedback}
        <Footer busy={action.busy || lookup.busy} />
      </form>
    </Modal>
  );
}
