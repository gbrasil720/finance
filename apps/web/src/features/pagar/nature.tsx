import {
  divergenciasNatureza,
  NAT_REND_PF,
  NAT_REND_PJ,
  naturezaDe,
  naturezasRendimento,
} from "@gestor-financeiro/auth/natureza-rendimento";
import { Combobox } from "@gestor-financeiro/ui/components/combobox";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { client } from "@/utils/orpc";

/**
 * Natureza do rendimento of a conta a pagar with IRRF (EFD-Reinf natRend).
 * `value` null = untouched: the suggestion (supplier, then category) fills
 * it; "" = cleared on purpose.
 */
export function Nature({
  company,
  pf,
  personId,
  accountId,
  value,
  change,
  irrf,
  csrf,
}: {
  company: string;
  pf: boolean;
  personId: string;
  accountId: string;
  value: string | null;
  change: (value: string) => void;
  irrf: number | null;
  csrf: boolean;
}) {
  const suggestion = useQuery({
    queryKey: ["natureza", company, personId, accountId],
    queryFn: () =>
      client.pagar.sugerirNatureza({
        pessoaId: personId || undefined,
        contaId: accountId || undefined,
      }),
    enabled: value === null && !!(personId || accountId),
  });
  const suggested = value === null ? suggestion.data : null;
  const current = value ?? suggested?.codigo ?? "";
  const kind = personId ? (pf ? "pf" : "pj") : null;
  const items = naturezasRendimento
    .filter((n) => !kind || n.beneficiario === kind || n.codigo === current)
    .map((n) => ({ value: n.codigo, label: `${n.codigo} · ${n.nome}` }));
  const warnings = current
    ? divergenciasNatureza(current, { pf, irrf: pf ? null : irrf, csrf })
    : [];
  return (
    <div className="pay-nature">
      <Label>
        Natureza do rendimento (EFD-Reinf)
        <Combobox
          aria-label="Natureza do rendimento"
          placeholder="Busque por código ou serviço"
          empty="Nenhuma natureza com esse termo"
          items={items}
          value={current || null}
          onValueChange={(v) => change(v ?? "")}
        />
      </Label>
      <input type="hidden" name="naturezaRendimento" value={current} />
      {suggested && (
        <p>
          Sugerida pela última conta{" "}
          {suggested.origem === "fornecedor"
            ? "deste fornecedor"
            : "desta categoria"}
          . Troque se o serviço for outro.
        </p>
      )}
      {!current && (
        <p>
          Sem natureza, a Reinf usa a padrão:{" "}
          {pf
            ? `${NAT_REND_PF} (${naturezaDe(NAT_REND_PF)?.nome.toLowerCase()})`
            : `${NAT_REND_PJ} (demais serviços técnicos e administrativos)`}
          .
        </p>
      )}
      {warnings.map((w) => (
        <p key={w} role="status" className="pay-nature-warning">
          {w}. Confira antes de salvar.
        </p>
      ))}
    </div>
  );
}
