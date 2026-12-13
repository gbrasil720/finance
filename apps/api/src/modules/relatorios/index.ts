import { z } from "zod";
import { can, exige } from "../../index";
import { sincronizar } from "./planilha";
import { totais } from "./totais";

const ver = can({ relatorio: ["ver"] });
const mes = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/);
const indice = (m: string) => {
  const [a, b] = m.split("-").map(Number);
  return (a as number) * 12 + (b as number);
};
const periodo = z
  .object({ de: mes, ate: mes })
  .refine(({ de, ate }) => indice(ate) - indice(de) >= 0, "Período inválido")
  .refine(({ de, ate }) => indice(ate) - indice(de) < 36, "Máximo de 36 meses");

export const relatoriosModule = {
  /** Totals for the DRE and expense reports; the DRE is built client-side. */
  competencia: ver
    .use(exige("dre"))
    .input(periodo)
    .handler(({ context: { tx }, input }) => totais(tx, input.de, input.ate)),

  /**
   * Refreshes (or creates) the user's spreadsheet for this company with the
   * last 24 months, and returns its link plus a Looker Studio link on "Dados".
   * The server keeps it updated afterwards (sincronizarPlanilhas).
   */
  planilha: ver
    .use(exige("google"))
    .handler(({ context }) =>
      sincronizar(context.organizationId, context.session.user.id, context.tx),
    ),
};
