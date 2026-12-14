import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { Slider } from "@gestor-financeiro/ui/components/slider";
import { cents } from "../tesouraria/shared";

type Extra = {
  id: string;
  data: string;
  nome: string;
  valor: string;
  tipo: string;
};
export const initial = {
  recebimentoPct: 100,
  atrasoRecebimentoDias: 0,
  extras: [] as Extra[],
};
export function amount(extra: Extra) {
  try {
    const value = cents(extra.valor);
    return value > 0 ? value * (extra.tipo === "Entrada" ? 1 : -1) : 0;
  } catch {
    return 0;
  }
}
export function Scenario({
  value,
  change,
  hoje,
  ate,
}: {
  value: typeof initial;
  change: (v: typeof initial) => void;
  hoje: string;
  ate: string;
}) {
  const { extras } = value;
  function update(row: Extra, patch: Partial<Extra>) {
    change({
      ...value,
      extras: extras.map((e) => (e === row ? { ...e, ...patch } : e)),
    });
  }
  return (
    <Card className="panel">
      <div className="cash-line">
        <h2>Simular cenário</h2>
        <Button variant="outline" onClick={() => change(initial)}>
          Limpar cenário
        </Button>
      </div>
      <p>
        Simulação temporária. Recebimentos adiados para depois do horizonte
        ficam fora do cálculo.
      </p>
      <div className="cash-line">
        <div>
          Recebimentos esperados · {value.recebimentoPct}%
          <Slider
            aria-label="Recebimentos esperados"
            min={0}
            max={100}
            value={value.recebimentoPct}
            onValueChange={(recebimentoPct) =>
              change({ ...value, recebimentoPct })
            }
          />
        </div>
        <label>
          Atraso nos recebimentos (dias)
          <Input
            type="number"
            min={0}
            max={90}
            value={value.atrasoRecebimentoDias || ""}
            placeholder="0"
            onChange={(e) =>
              change({
                ...value,
                atrasoRecebimentoDias: Math.min(
                  90,
                  Math.max(0, Math.trunc(Number(e.target.value))),
                ),
              })
            }
          />
        </label>
      </div>
      {extras.map((row, i) => (
        <div key={row.id} className="cash-extra">
          <label>
            Data
            <Input
              type="date"
              min={hoje}
              max={ate}
              value={row.data}
              onChange={(e) => update(row, { data: e.target.value })}
            />
          </label>
          <label>
            Descrição
            <Input
              value={row.nome}
              onChange={(e) => update(row, { nome: e.target.value })}
            />
          </label>
          <label>
            Tipo
            <Select
              aria-label="Tipo"
              value={row.tipo}
              onValueChange={(value) => update(row, { tipo: value })}
            >
              <SelectItem value="Entrada">Entrada</SelectItem>
              <SelectItem value="Saída">Saída</SelectItem>
            </Select>
          </label>
          <label>
            Valor (R$)
            <Input
              inputMode="decimal"
              placeholder="0,00"
              value={row.valor}
              onChange={(e) => update(row, { valor: e.target.value })}
            />
          </label>
          <Button
            variant="ghost"
            aria-label={`Remover lançamento ${i + 1}`}
            onClick={() =>
              change({ ...value, extras: extras.filter((e) => e !== row) })
            }
          >
            Remover
          </Button>
          {(row.data < hoje || row.data > ate || !amount(row)) && (
            <p className="basis-full">
              Para incluir, informe uma data no horizonte e um valor positivo em
              reais.
            </p>
          )}
        </div>
      ))}
      <Button
        className="self-start"
        variant="outline"
        onClick={() =>
          change({
            ...value,
            extras: [
              ...extras,
              {
                id: crypto.randomUUID(),
                data: hoje,
                nome: "",
                valor: "",
                tipo: "Entrada",
              },
            ],
          })
        }
      >
        Adicionar lançamento
      </Button>
    </Card>
  );
}
