import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { useState } from "react";
import { iso } from "../tesouraria/shared";
import { Assessment } from "./assessment";
import { Notes } from "./notes";
import { Obligations } from "./obligations";
import "../fluxo/cash.css";
import "../orcamento/budget.css";

export type Period = {
  company: string;
  mes: string;
  write: boolean;
  admin?: boolean; // edits the company's DAS setup
};
export function FiscalPage(props: Omit<Period, "mes"> & { edit: boolean }) {
  const [view, setView] = useState("Documentos");
  const [mes, setMonth] = useState(() => iso().slice(0, 7));
  return (
    <section className="budget cash">
      <div className="cash-line">
        <h1>Fiscal e tributário</h1>
        <label>
          Competência
          <Input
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
      <div className="cash-line mt-4">
        <div className="cash-options">
          {["Documentos", "Apuração", "Obrigações"].map((label) => (
            <Button
              key={label}
              variant="ghost"
              aria-pressed={view === label}
              onClick={() => setView(label)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      <div id="documentos" hidden={view !== "Documentos"}>
        <Notes {...props} mes={mes} />
      </div>
      {view === "Apuração" && <Assessment key={mes} {...props} mes={mes} />}
      {view === "Obrigações" && (
        <Obligations
          onNotes={() => setView("Documentos")}
          key={mes}
          company={props.company}
          mes={mes}
        />
      )}
    </section>
  );
}
