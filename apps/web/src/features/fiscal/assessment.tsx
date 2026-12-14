import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Table } from "@gestor-financeiro/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { client } from "@/utils/orpc";
import { friendlyError, Retry } from "../company/common";
import { Payable } from "../company/icons";
import { Footer, Modal } from "../company/modal";
import { Choice } from "../pagar/choice";
import { useRefresh } from "../pagar/shared";
import { Money } from "../tesouraria/shared";
import { DasPanel } from "./das";
import type { Period } from "./page";

type Line = NonNullable<
  Awaited<ReturnType<typeof client.fiscal.apuracao>>["linhas"]
>[number];

type IssLine = Awaited<
  ReturnType<typeof client.fiscal.apuracao>
>["iss"][number];

type GuideLine =
  | IssLine
  | (Pick<Line, "nome" | "vencimento" | "aRecolher" | "guia"> & {
      tributo: Line["tributo"] | "das";
    });

function Launch({
  line,
  company,
  mes,
  close,
}: {
  line: GuideLine;
  company: string;
  mes: string;
  close: () => void;
}) {
  const cache = useQueryClient();
  const categories = useQuery({
    queryKey: ["cadastros", company, "categorias-ativas"],
    queryFn: () => client.cadastros.conta.listar({ incluirInativos: false }),
  });
  const refresh = useRefresh(company, "pagar");
  const mutation = useMutation({
    mutationFn: (fields: FormData) =>
      client.fiscal.lancarGuia({
        mes,
        tributo: line.tributo,
        municipio: "municipio" in line ? line.municipio : undefined,
        vencimento: String(fields.get("vencimento")),
        contaId: String(fields.get("contaId") ?? "") || undefined,
      }),
    onSuccess: () => {
      toast.success("Guia lançada em contas a pagar.");
      close();
    },
    onError: (error) =>
      toast.error(friendlyError(error) ?? "Não foi possível lançar a guia."),
    onSettled: () =>
      Promise.all([
        refresh(),
        cache.invalidateQueries({ queryKey: ["fiscal", company, "apuracao"] }),
      ]),
  });
  return (
    <Modal
      title={`Lançar guia de ${line.nome}`}
      close={close}
      busy={mutation.isPending}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate(new FormData(e.currentTarget));
        }}
      >
        {"municipio" in line && (
          <strong>
            {line.municipioNome} · IBGE {line.municipio}
          </strong>
        )}
        <p>
          Será criado um título de{" "}
          <strong>
            <Money value={line.aRecolher} />
          </strong>{" "}
          em contas a pagar para {mes.split("-").reverse().join("/")}.
        </p>
        <label>
          Vencimento
          <Input
            type="date"
            name="vencimento"
            required
            defaultValue={line.vencimento}
          />
        </label>
        {categories.data ? (
          <Choice
            label="Categoria (opcional)"
            name="contaId"
            options={categories.data}
          />
        ) : categories.isError ? (
          <Retry />
        ) : (
          <p>Carregando categorias…</p>
        )}
        <Footer busy={mutation.isPending} label="Lançar guia" />
      </form>
    </Modal>
  );
}
function Guide({ line, company, mes, write }: Period & { line: GuideLine }) {
  const [open, show] = useState(false);
  const guide = line.guia;
  return (
    <>
      {" "}
      {guide && !guide.canceladoEm ? (
        <Link
          to="/contas-a-pagar"
          className="inline-flex flex-col items-end gap-1 hover:underline"
        >
          <span className="rounded-full bg-stone-100 px-2 py-1">
            {guide.pagoEm ? "Paga" : "Lançada"}
          </span>
          <span>
            <Money value={guide.valor} /> ·{" "}
            {guide.vencimento.split("-").reverse().join("/")}
          </span>
          {guide.divergente && (
            <span className="max-w-56 text-right text-xs whitespace-normal text-amber-800">
              A guia difere da apuração (<Money value={line.aRecolher} />
              ). Revise em Contas a pagar.
            </span>
          )}
        </Link>
      ) : line.aRecolher <= 0 ? (
        "Nada a recolher"
      ) : write ? (
        <Button variant="outline" onClick={() => show(true)}>
          <Payable /> Lançar guia
        </Button>
      ) : (
        "Pendente"
      )}
      {open && write && (
        <Launch
          line={line}
          company={company}
          mes={mes}
          close={() => show(false)}
        />
      )}
    </>
  );
}
export function Assessment({ company, mes, write, admin }: Period) {
  const { data, isError } = useQuery({
    queryKey: ["fiscal", company, "apuracao", mes],
    queryFn: () => client.fiscal.apuracao({ mes }),
  });
  if (isError) return <Retry />;
  if (!data) return <p>Carregando apuração…</p>;
  const iss = data.iss.length > 0 && (
    <Card className="panel min-w-0">
      <h2>ISS por município</h2>
      <div className="divide-y">
        {data.iss.map((line) => {
          return (
            <div
              key={line.tributo + line.municipio}
              className="flex flex-wrap items-center justify-between gap-4 py-4 text-sm"
            >
              <div className="min-w-0 flex-[1_1_180px] wrap-anywhere">
                <strong>{line.municipioNome || line.municipio}</strong>
                <span className="block text-stone-600">
                  {line.tributo === "iss"
                    ? "ISS próprio"
                    : "ISS retido (substituto)"}
                </span>
              </div>
              <dl className="flex flex-wrap gap-4">
                <div>
                  <dt>Base</dt>
                  <dd>
                    <Money value={line.base} />
                  </dd>
                </div>
                <div>
                  <dt>A recolher</dt>
                  <dd>
                    <strong>
                      <Money value={line.aRecolher} />
                    </strong>
                  </dd>
                </div>
                {(!line.guia || line.guia.canceladoEm) && (
                  <div>
                    <dt>Vencimento</dt>
                    <dd>{line.vencimento.split("-").reverse().join("/")}</dd>
                  </div>
                )}
              </dl>
              <Guide line={line} write={write} company={company} mes={mes} />
            </div>
          );
        })}
      </div>
    </Card>
  );
  if (!data.linhas) {
    const das = data.das;
    if (!das) return <Retry />;
    return (
      <>
        <DasPanel das={das} company={company} mes={mes} admin={admin}>
          <Guide
            company={company}
            mes={mes}
            write={write}
            line={{
              tributo: "das",
              nome: "DAS",
              aRecolher: das.valor,
              vencimento: das.vencimento,
              guia: das.guia,
            }}
          />
        </DasPanel>
        {iss}
      </>
    );
  }
  return (
    <>
      <Card className="panel min-w-0">
        <h2>Apuração mensal</h2>
        <p>
          Esta estimativa usa os documentos fiscais importados. Revise os
          valores com seu contador antes de lançar as guias.
        </p>
        <div className="budget-scroll">
          <Table aria-label="Apuração mensal por tributo">
            <thead>
              <tr>
                <th>Tributo</th>
                <th>Débitos</th>
                <th>Créditos</th>
                <th>Saldo anterior</th>
                <th>A recolher</th>
                <th>Saldo credor</th>
                <th>Guia</th>
              </tr>
            </thead>
            <tbody>
              {data.linhas.map((line) => {
                return (
                  <tr key={line.tributo}>
                    <th scope="row">
                      {line.nome}
                      {line.retido > 0 && (
                        <span className="block text-xs font-normal text-stone-600">
                          Retido na fonte <Money value={line.retido} />
                        </span>
                      )}
                    </th>
                    <td>
                      <Money value={line.debito} />
                    </td>
                    <td>
                      <Money value={line.credito} />
                    </td>
                    <td>
                      <Money value={line.saldoAnterior} />
                    </td>
                    <td>
                      <strong>
                        <Money value={line.aRecolher} />
                      </strong>
                    </td>
                    <td>
                      <Money value={line.saldoCredor} />
                    </td>
                    <td>
                      <Guide
                        line={line}
                        company={company}
                        mes={mes}
                        write={write}
                      />{" "}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
        {data.reforma && (
          <section className="grid min-w-0 gap-3 border-t pt-5">
            <div className="cash-line">
              <h2>Reforma tributária (informativo)</h2>
              {data.reforma.informativo && (
                <span className="rounded-full bg-stone-100 px-2 py-1 text-xs">
                  Informativo
                </span>
              )}
            </div>
            {data.reforma.informativo && (
              <p>
                2026 é ano-teste (LC 214/2025): CBS 0,9% e IBS 0,1%,
                compensáveis com PIS/COFINS, sem recolhimento.
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              {data.reforma.linhas.map((line) => (
                <div
                  key={line.tributo}
                  className="min-w-0 rounded-xl bg-stone-50 p-4"
                >
                  <h3 className="font-semibold">
                    {line.nome}
                    {line.aliquota !== null &&
                      ` · ${line.aliquota.toLocaleString("pt-BR")}%`}
                  </h3>
                  <dl className="mt-3 grid gap-2 text-sm">
                    <div className="cash-line">
                      <dt>Débitos</dt>
                      <dd>
                        <Money value={line.debito} />
                      </dd>
                    </div>
                    <div className="cash-line">
                      <dt>Créditos</dt>
                      <dd>
                        <Money value={line.credito} />
                      </dd>
                    </div>
                    <div className="cash-line">
                      <dt>Saldo anterior</dt>
                      <dd>
                        <Money value={line.saldoAnterior} />
                      </dd>
                    </div>
                    <div className="cash-line border-t pt-2 font-semibold">
                      <dt>
                        {line.saldoCredor > 0
                          ? "Saldo credor"
                          : line.aRecolher > 0
                            ? "Saldo devedor"
                            : "Saldo"}
                      </dt>
                      <dd>
                        <Money value={line.saldoCredor || line.aRecolher} />
                      </dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
          </section>
        )}
      </Card>
      {iss}
    </>
  );
}
