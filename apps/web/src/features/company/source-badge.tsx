import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";

const labels = {
  konto: "Konto",
  bling: "Bling",
  omie: "Omie",
  totvs: "Protheus",
  sap: "SAP B1",
  api: "API",
  planilha: "Planilha",
  unknown: "Não informada",
};

type Source = keyof typeof labels;
type Item = { fonte: string } | { origem: string | null };
export type SourceChoice = Source | "all";

export function fonteDe(item: Item): Source {
  const key = "fonte" in item ? item.fonte : (item.origem ?? "konto");
  return Object.hasOwn(labels, key) ? (key as Source) : "unknown";
}

export function SourceBadge({ item }: { item: Item }) {
  const label = labels[fonteDe(item)];
  return (
    <Badge variant="outline" className="text-muted-foreground font-normal">
      <span className="sr-only">Origem: </span>
      {label}
    </Badge>
  );
}

export function SourceFilter({
  items,
  value,
  onChange,
}: {
  items: Item[];
  value: SourceChoice;
  onChange: (value: SourceChoice) => void;
}) {
  const counts = new Map<Source, number>();
  for (const item of items) {
    const source = fonteDe(item);
    counts.set(source, (counts.get(source) ?? 0) + 1);
  }
  if (
    value === "all" &&
    (!counts.size || (counts.size === 1 && counts.has("konto")))
  )
    return null;
  function option(key: SourceChoice, label: string, count: number) {
    return (
      <Button
        key={key}
        size="sm"
        variant={value === key ? "secondary" : "outline"}
        aria-pressed={value === key}
        onClick={() => onChange(key)}
      >
        {label}{" "}
        <span className="text-muted-foreground tabular-nums">{count}</span>
      </Button>
    );
  }
  return (
    // A div, not a fieldset: the workspace stacks fieldsets in a column.
    <div
      role="group"
      aria-label="Filtrar por origem"
      className="flex min-w-0 flex-wrap items-center gap-2"
    >
      <span className="text-muted-foreground text-sm">Origem</span>
      {option("all", "Todas", items.length)}
      {(Object.keys(labels) as Source[]).map((key) => {
        const count = counts.get(key);
        return count && option(key, labels[key], count);
      })}
      {value !== "all" && !counts.has(value) && (
        <span className="text-sm">Sem resultados de {labels[value]}</span>
      )}
    </div>
  );
}
