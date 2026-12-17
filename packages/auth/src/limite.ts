/**
 * Attempts per key in a sliding window. In memory, so per instance (per
 * isolate on Workers): apps/server/src/worker.ts also limits these paths per
 * client IP at the edge, across isolates.
 * ponytail: move to Postgres or a Durable Object if one isolate's view is
 * not enough.
 */
const janelas = new Map<string, number[]>();
export function permitirTentativa(
  chave: string,
  limite = 10,
  janelaMs = 60_000,
) {
  const agora = Date.now();
  const recentes = (janelas.get(chave) ?? []).filter(
    (t) => agora - t < janelaMs,
  );
  if (recentes.length >= limite) return false;
  recentes.push(agora);
  janelas.set(chave, recentes);
  // Keys of people gone quiet leave the map.
  if (janelas.size > 10_000)
    for (const [k, v] of janelas)
      if (!v.some((t) => agora - t < janelaMs)) janelas.delete(k);
  return true;
}

export const MSG_MUITAS_TENTATIVAS = "Muitas tentativas. Aguarde um minuto.";
