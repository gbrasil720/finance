import { naturezasRendimento } from "@gestor-financeiro/auth/natureza-rendimento";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Combobox } from "@gestor-financeiro/ui/components/combobox";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { client } from "@/utils/orpc";
import { useAction } from "../company/common";

type Item = {
  id: string;
  titulo: string;
  natRend: string | null;
  pf: boolean;
  motivo: string;
};

/** One payment of the month whose natureza do rendimento needs a look. */
function Fix({ company, item }: { company: string; item: Item }) {
  const cache = useQueryClient();
  const { busy, run, feedback } = useAction();
  const [value, setValue] = useState(item.natRend);
  const items = naturezasRendimento
    .filter((n) => n.beneficiario === (item.pf ? "pf" : "pj"))
    .map((n) => ({ value: n.codigo, label: `${n.codigo} · ${n.nome}` }));
  return (
    <li className="grid min-w-0 gap-2">
      <strong>{item.titulo}</strong>
      <p>{item.motivo}</p>
      <form
        className="grid min-w-0 gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          run(async () => {
            await client.pagar.corrigirNatureza({
              id: item.id,
              naturezaRendimento: value,
            });
            await cache.invalidateQueries({
              queryKey: ["fiscal", company, "reinf"],
            });
          });
        }}
      >
        <Label className="grid min-w-0 gap-1">
          Natureza do rendimento
          <Combobox
            aria-label={`Natureza do rendimento de ${item.titulo}`}
            placeholder="Busque por código ou serviço"
            empty="Nenhuma natureza com esse termo"
            items={items}
            value={value}
            onValueChange={setValue}
          />
        </Label>
        <Button
          type="submit"
          variant="outline"
          className="justify-self-start"
          disabled={busy || !value || value === item.natRend}
          aria-busy={busy}
        >
          {busy ? "Salvando…" : "Salvar natureza"}
        </Button>
      </form>
      {feedback}
    </li>
  );
}

/**
 * Payments of the month that went with the default natureza, or whose
 * natureza does not match the withholding: fixed here, also when paid.
 */
export function NatureFix({
  company,
  items,
}: {
  company: string;
  items: Item[];
}) {
  if (!items.length) return null;
  return (
    <Card className="panel min-w-0 gap-3 wrap-anywhere">
      <h3>Natureza do rendimento para revisar</h3>
      <ul className="grid gap-4">
        {items.map((item) => (
          <Fix
            key={`${item.id}-${item.natRend}`}
            company={company}
            item={item}
          />
        ))}
      </ul>
    </Card>
  );
}
