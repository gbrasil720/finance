import { Button } from "@gestor-financeiro/ui/components/button";
import { Checkbox } from "@gestor-financeiro/ui/components/checkbox";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { client } from "@/utils/orpc";
import { Retry, UserError, useAction } from "../company/common";
import { Fiscal } from "../company/icons";
import { Footer, Modal } from "../company/modal";
import { decimal } from "../pagar/shared";
import { cents } from "../tesouraria/shared";
import type { Period } from "./page";

export const annexes = ["I", "II", "III", "IV", "V"];
export const activities = {
  comercio: "Comércio",
  servico: "Serviços",
  ambos: "Comércio e serviços",
};

type Config = Awaited<ReturnType<typeof client.fiscal.config>>;
function amount(raw: string) {
  const value = cents(raw);
  if (value < 0)
    throw new UserError("Informe valores iguais ou maiores que zero.");
  return value;
}
function settings(
  data: Config,
  mei: boolean,
  mes: string,
  fields: FormData,
): Config {
  if (mei)
    return {
      ...data,
      atividadeMei: fields.get("atividadeMei") as Config["atividadeMei"],
    };
  const payroll = String(fields.get("folha12") ?? "").trim();
  return {
    ...data,
    anexo: Number(fields.get("anexo")) as Config["anexo"],
    anexoServico: fields.get("anexoServico")
      ? (Number(fields.get("anexoServico")) as Config["anexo"])
      : null,
    fatorR: fields.has("fatorR"),
    folha12: payroll ? amount(payroll) : null,
    rbt12Ajuste: amount(String(fields.get("rbt12Ajuste"))),
    // Payroll and adjustment are for the month open on screen (and the next).
    referencia: mes,
  };
}

export function DasSettings({
  company,
  mes,
  write,
  mei,
}: Pick<Period, "company" | "mes" | "write"> & { mei: boolean }) {
  const [open, show] = useState(false);
  const cache = useQueryClient();
  const { busy, run, feedback } = useAction();
  const queryKey = ["fiscal", company, "config"];
  const { data, isError, isFetching } = useQuery({
    queryKey,
    queryFn: () => client.fiscal.config(),
    enabled: open,
    refetchOnWindowFocus: false,
  });
  return (
    <>
      <Button variant="outline" onClick={() => show(true)}>
        <Fiscal />
        Configuração do DAS
      </Button>
      {open && (
        <Modal
          title="Configuração do DAS"
          busy={busy}
          close={() => show(false)}
        >
          <p>
            Estas definições valem para todas as competências da empresa. Guias
            já lançadas mantêm seus valores.
          </p>
          {isError ? (
            <Retry />
          ) : !data || isFetching ? (
            <p>Carregando configuração…</p>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!write) return;
                const fields = new FormData(event.currentTarget);
                run(async () => {
                  const saved = await client.fiscal.salvarConfig(
                    settings(data, mei, mes, fields),
                  );
                  cache.setQueryData(queryKey, saved);
                  await cache.invalidateQueries({
                    queryKey: ["fiscal", company, "apuracao"],
                  });
                  toast.success("Configuração do DAS salva.");
                  show(false);
                });
              }}
            >
              {mei ? (
                <Label>
                  Atividade do MEI
                  <Select
                    disabled={!write}
                    name="atividadeMei"
                    aria-label="Atividade do MEI"
                    defaultValue={data.atividadeMei}
                  >
                    {Object.entries(activities).map(([id, label]) => (
                      <SelectItem key={id} value={id}>
                        {label}
                      </SelectItem>
                    ))}
                  </Select>
                </Label>
              ) : (
                <>
                  {(["anexo", "anexoServico"] as const).map((name) => {
                    const service = name === "anexoServico";
                    const label = service
                      ? "Anexo dos serviços (CFOP x933)"
                      : "Anexo padrão";
                    return (
                      <Label key={name}>
                        {label}
                        <Select
                          name={name}
                          disabled={!write}
                          aria-label={label}
                          defaultValue={String(data[name] ?? "")}
                        >
                          {service && (
                            <SelectItem value="">Usar anexo padrão</SelectItem>
                          )}
                          {annexes.map((roman, index) => (
                            <SelectItem
                              key={roman}
                              value={String(index + 1)}
                            >{`Anexo ${roman}`}</SelectItem>
                          ))}
                        </Select>
                      </Label>
                    );
                  })}
                  <Label className="flex items-center gap-2">
                    <Checkbox
                      name="fatorR"
                      disabled={!write}
                      defaultChecked={data.fatorR}
                    />
                    Atividade sujeita ao Fator R (anexos III e V)
                  </Label>
                  <Label>
                    Folha dos últimos 12 meses (R$, opcional)
                    <Input
                      name="folha12"
                      readOnly={!write}
                      inputMode="decimal"
                      placeholder="Não informada"
                      defaultValue={
                        data.folha12 === null ? "" : decimal(data.folha12)
                      }
                    />
                  </Label>
                  <Label>
                    Ajuste manual da RBT12 (R$)
                    <Input
                      name="rbt12Ajuste"
                      readOnly={!write}
                      required
                      inputMode="decimal"
                      defaultValue={decimal(data.rbt12Ajuste)}
                    />
                  </Label>
                  <p>
                    Inclua apenas a receita dos últimos 12 meses que ficou fora
                    das notas importadas. Folha e ajuste valem para{" "}
                    {`${mes.slice(5)}/${mes.slice(0, 4)}`} e o mês seguinte.
                  </p>
                </>
              )}
              {feedback}
              {write && <Footer busy={busy} />}
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
