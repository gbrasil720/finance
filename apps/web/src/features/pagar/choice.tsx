import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";

export function Choice({
  label,
  name,
  initial,
  onValueChange,
  options,
}: {
  label: string;
  name: string;
  onValueChange?: (id: string) => void;
  initial?: string | null;
  options: {
    id: string;
    nome: string;
    ativo: boolean;
    codigo?: string | null;
  }[];
}) {
  return (
    <Label>
      {label}
      <Select
        onValueChange={onValueChange}
        aria-label={label}
        name={name}
        defaultValue={initial ?? ""}
      >
        <SelectItem value="">Não informado</SelectItem>
        {options
          .filter((o) => o.ativo || o.id === initial)
          .map((o) => (
            <SelectItem value={o.id} key={o.id}>
              {o.codigo ? `${o.codigo} · ${o.nome}` : o.nome}
            </SelectItem>
          ))}
      </Select>
    </Label>
  );
}
