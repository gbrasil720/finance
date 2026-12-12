import { Button } from "@gestor-financeiro/ui/components/button";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { authClient } from "@/features/auth/lib/auth-client";
import "../landing/landing.css";
import "./workspace.css";
export const org = authClient.organization;
export function unwrap<T>(r: { data: T | null; error: unknown }) {
  if (r.error || r.data === null)
    throw new Error("Não foi possível concluir a solicitação.");
  return r.data;
}
export function useAction() {
  const [busy, set] = useState(false);
  const [error, fail] = useState("");
  async function run(
    fn: () => Promise<void>,
    message = "Não foi possível concluir. Confira os dados e tente novamente.",
  ) {
    if (busy) return;
    set(true);
    fail("");
    try {
      await fn();
    } catch {
      fail(message);
    } finally {
      set(false);
    }
  }
  return { busy, run, feedback: error && <p role="alert">{error}</p> };
}
export function Brand() {
  return (
    <Link to="/" className="gf-brand">
      <span aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      Gestor Financeiro
    </Link>
  );
}
export function Center({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="workspace center">
      <section>
        <Brand />
        <div className="panel">
          <h1>{title}</h1>
          {children}
        </div>
      </section>
    </main>
  );
}
export function Retry() {
  return (
    <div role="alert">
      Não foi possível carregar os dados.{" "}
      <Button variant="outline" onClick={() => location.reload()}>
        Tentar novamente
      </Button>
    </div>
  );
}
export async function activate(organizationId: string) {
  unwrap(await org.setActive({ organizationId }));
  location.assign("/dashboard");
}
export function destination() {
  const path = new URLSearchParams(location.search).get("redirect") ?? "";
  return /^\/convite\/[\w-]+$/.test(path) ? path : "/dashboard";
}
