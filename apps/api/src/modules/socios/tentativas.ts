import { db } from "@gestor-financeiro/db";
import { tentativaCpf } from "@gestor-financeiro/db/schema/socios";
import { ORPCError } from "@orpc/server";
import { and, count, desc, gt, inArray, lt } from "drizzle-orm";

const LIMITE = 5;
const JANELA_MS = 15 * 60_000;

/**
 * Counts one CPF check against each key (`u:<user>`, `c:<invitation>`):
 * past LIMITE in JANELA_MS on any of them, TOO_MANY_REQUESTS. Six digits
 * are a million tries; five per quarter hour keeps the check from being an
 * oracle. In Postgres, so every server instance shares the count.
 * ponytail: count-then-insert without a lock; parallel calls can pass the
 * cap by a few. A row lock per key if that ever matters.
 */
export async function tentarCpf(chaves: string[]) {
  const desde = new Date(Date.now() - JANELA_MS);
  const [r] = await db
    .select({ n: count() })
    .from(tentativaCpf)
    .where(and(inArray(tentativaCpf.chave, chaves), gt(tentativaCpf.em, desde)))
    .groupBy(tentativaCpf.chave)
    .orderBy(desc(count()))
    .limit(1);
  if ((r?.n ?? 0) >= LIMITE) {
    throw new ORPCError("TOO_MANY_REQUESTS", {
      message: "Muitas tentativas de conferir o CPF. Aguarde 15 minutos.",
    });
  }
  await db.insert(tentativaCpf).values(chaves.map((chave) => ({ chave })));
  // Old rows go as new ones come in.
  await db.delete(tentativaCpf).where(lt(tentativaCpf.em, desde));
}
