import { Money } from "../tesouraria/shared";
import type { Line } from "./shared";
export function Entry({
  row,
}: {
  row: Pick<Line, "data" | "descricao" | "valor">;
}) {
  return (
    <div className="rec-entry">
      <div>
        <time dateTime={row.data}>
          {row.data.split("-").reverse().join("/")}
        </time>
        <strong className="block">{row.descricao}</strong>
      </div>
      <Money flow value={row.valor} />
    </div>
  );
}
