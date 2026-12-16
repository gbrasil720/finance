import { db } from "@gestor-financeiro/db";
import { tentativaCpf } from "@gestor-financeiro/db/schema/socios";
import { ORPCError } from "@orpc/server";
import { and, count, eq, gt, lt } from "drizzle-orm";

const LIMITE = 5;
const QUINZE_MIN = 15 * 60_000;
const UM_DIA = 24 * 60 * 60_000;

/**
 * The key of a partner, the same before and after the company exists: the
 * CNPJ and the partner's place in the QSA.
 */
export const chaveSocio = (cnpj: string, ordem: number) => `s:${cnpj}:${ordem}`;

/**
 * Counts one CPF check against each key: `u:<user>` and `c:<invitation>`,
 * LIMITE per quarter hour; `s:<cnpj>:<ordem>`, LIMITE per day for the
 * partner across every account. The name is public and the mask leaves
 * three unknown digits (the check digits follow), about a thousand valid
 * CPFs: a per-account cap alone, with free accounts, would recover any
 * partner's whole CPF. A day lock on a partner is the accepted cost; then
 * "Não sou sócio" or the admin's review. In Postgres, so every server
 * instance shares the count.
 * ponytail: count-then-insert without a lock; parallel calls can pass the
 * cap by a few. A row lock per key if that ever matters.
 */
export async function tentarCpf(chaves: string[]) {
  for (const chave of chaves) {
    const desde = new Date(
      Date.now() - (chave.startsWith("s:") ? UM_DIA : QUINZE_MIN),
    );
    const [r] = await db
      .select({ n: count() })
      .from(tentativaCpf)
      .where(and(eq(tentativaCpf.chave, chave), gt(tentativaCpf.em, desde)));
    if ((r?.n ?? 0) >= LIMITE) {
      // Generic: says nothing of which key, nor of the partner.
      throw new ORPCError("TOO_MANY_REQUESTS", {
        message: "Não foi possível conferir o CPF agora. Tente mais tarde.",
      });
    }
  }
  await db.insert(tentativaCpf).values(chaves.map((chave) => ({ chave })));
  // Old rows go as new ones come in.
  await db
    .delete(tentativaCpf)
    .where(lt(tentativaCpf.em, new Date(Date.now() - UM_DIA)));
}
