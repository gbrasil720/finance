import { useState } from "react";
import { iso } from "../tesouraria/shared";
import { Notes } from "./notes";
import "../fluxo/cash.css";
import "../orcamento/budget.css";

export type Period = { company: string; mes: string; write: boolean };
export function FiscalPage(props: Omit<Period, "mes">) {
  const [mes, setMonth] = useState(() => iso().slice(0, 7));
  return (
    <section className="budget cash">
      <div className="cash-line">
        <h1>Fiscal e tributário</h1>
        <label>
          Competência
          <input
            type="month"
            required
            min="0001-01"
            max="9999-12"
            value={mes}
            onChange={(e) => {
              if (e.target.validity.valid) setMonth(e.target.value);
            }}
          />
        </label>
      </div>
      <Notes {...props} mes={mes} />
    </section>
  );
}
