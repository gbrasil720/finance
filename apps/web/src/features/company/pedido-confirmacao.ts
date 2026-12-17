import { ORPCError } from "@orpc/client";

/* The side panel opens from anywhere: a blocked action asks for it. */
let pedido: string | null = null;
export const pedidoAtual = () => pedido;
const ouvintes = new Set<() => void>();
export function definir(v: string | null) {
  pedido = v;
  for (const o of ouvintes) o();
}
export const assinar = (o: () => void) => {
  ouvintes.add(o);
  return () => ouvintes.delete(o);
};

/** Opens the panel; the reason picks its first line (by page when omitted). */
export function pedirConfirmacao(
  motivo?: "convite" | "integracao" | "fiscal" | "empresa",
) {
  const p = location.pathname;
  definir(
    motivo ??
      (p.includes("usuarios") || p.includes("convidar")
        ? "convite"
        : p.includes("integracoes")
          ? "integracao"
          : p.includes("fiscal")
            ? "fiscal"
            : "acao"),
  );
}

/** True (and the panel opens) when the server refused for confirmation. */
export function exigiuConfirmacao(error: unknown) {
  const ok =
    error instanceof ORPCError &&
    (error.data as { confirmar?: boolean } | undefined)?.confirmar === true;
  if (ok) pedirConfirmacao();
  return ok;
}
