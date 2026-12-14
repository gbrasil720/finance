import {
  aliquotaPadrao,
  calcularRetencoes,
  nomesRetencao,
  tributosRetencao,
} from "@gestor-financeiro/auth/retencoes";
import { Checkbox } from "@gestor-financeiro/ui/components/checkbox";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import type { ReactNode } from "react";
import { UserError } from "../company/common";
import { cents, Money } from "../tesouraria/shared";
import { type Bill, decimal } from "./shared";

export function initialTaxes(bill?: Bill) {
  return tributosRetencao.map((tributo) => {
    const item = bill?.retencoes.find((r) => r.tributo === tributo);
    const rate = item?.aliquota ?? aliquotaPadrao[tributo];
    return {
      tributo,
      checked: !!item,
      rate: rate ? decimal(rate) : "",
      base: item && item.base !== bill?.bruto ? decimal(item.base) : "",
    };
  });
}
type Taxes = ReturnType<typeof initialTaxes>;

export function calculateTaxes(
  raw: string,
  taxes: Taxes,
  { pf }: { pf: boolean },
) {
  try {
    const items = taxes
      .filter((t) => t.checked)
      .map(({ tributo, rate, base }) => {
        // A API exige uma alíquota positiva mesmo quando aplica a tabela progressiva.
        const aliquota =
          pf && tributo === "irrf"
            ? (aliquotaPadrao.irrf ?? 0)
            : /^\d{1,2}([.,]\d{1,2})?$/.test(rate.trim())
              ? cents(rate.replace(".", ","))
              : 0;
        if (aliquota < 1 || aliquota > 2000)
          throw new UserError(
            `Informe uma alíquota de 0,01% a 20% para ${nomesRetencao[tributo]}.`,
          );
        const value = base.trim() ? cents(base) : undefined;
        if (value !== undefined && value <= 0)
          throw new UserError("A base deve ser maior que zero.");
        return { tributo, aliquota, base: value };
      });
    const bruto = cents(raw);
    if (bruto <= 0)
      throw new UserError("Informe o valor bruto maior que zero.");
    return { items, ...calcularRetencoes(bruto, items, { pf }) };
  } catch (error) {
    return {
      items: undefined,
      retencoes: undefined,
      error: error instanceof Error ? error.message : "Verifique as retenções.",
    };
  }
}

export function Withholding({
  pf,
  receiving,
  taxes,
  change,
  summary,
  children,
}: {
  children?: ReactNode;
  pf: boolean;
  receiving: boolean;
  taxes: Taxes;
  change: (value: Taxes) => void;
  summary: ReturnType<typeof calculateTaxes> | null;
}) {
  return (
    <fieldset className="pay-taxes">
      <legend>{receiving ? "Retenções sofridas" : "Retenções"}</legend>
      {taxes.map((tax) => {
        const { tributo, checked, rate, base } = tax;
        const update = (patch: Partial<typeof tax>) =>
          change(taxes.map((t) => (t === tax ? { ...tax, ...patch } : t)));
        const item = summary?.retencoes?.find((r) => r.tributo === tributo);
        return (
          <div key={tributo}>
            <div className="pay-tax">
              <Label>
                <Checkbox
                  checked={checked}
                  onCheckedChange={(checked) => update({ checked })}
                />
                {nomesRetencao[tributo]}
              </Label>
              {checked && pf && tributo === "irrf" && (
                <span className="max-w-1/2 text-right text-xs">
                  Tabela progressiva (pessoa física)
                </span>
              )}
              {checked && !(pf && tributo === "irrf") && (
                <>
                  <Input
                    required
                    inputMode="decimal"
                    aria-label={`Alíquota de ${tributo.toUpperCase()} em porcentagem`}
                    placeholder="0,00"
                    value={rate}
                    onChange={(e) => update({ rate: e.target.value })}
                  />
                  <span>%</span>
                </>
              )}
            </div>
            {checked && tributo === "inss" && (
              <Label className="mt-2">
                Base do INSS sem materiais (R$, opcional)
                <Input
                  inputMode="decimal"
                  placeholder="Valor bruto"
                  value={base}
                  onChange={(e) => update({ base: e.target.value })}
                />
              </Label>
            )}
            {item && (
              <p>
                {item.dispensada ? (
                  `${item.tributo.toUpperCase()} dispensada (abaixo de R$ 10)`
                ) : (
                  <Money value={item.valor} />
                )}
                {item.acumular &&
                  " · abaixo de R$ 10: acumular com o próximo DARF do mesmo código"}
              </p>
            )}
          </div>
        );
      })}
      {children}
      {summary && (
        <div aria-live="polite" className="pay-tax-summary">
          {summary.items ? (
            <>
              <span>
                Bruto <Money value={summary.bruto} />
              </span>
              <span>
                Retenções <Money value={summary.total} />
              </span>
              <strong>
                Líquido <Money value={summary.liquido} />
              </strong>
            </>
          ) : (
            <p role="alert">{summary.error}</p>
          )}
        </div>
      )}
    </fieldset>
  );
}
