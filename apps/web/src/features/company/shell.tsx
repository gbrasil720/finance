import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { getRouteApi, Link, Outlet } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Folder,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  Plus,
  ShieldCheck,
  Users,
} from "lucide-react";
import { authClient } from "@/features/auth/lib/auth-client";
import { activate, Brand, unwrap, useAction } from "./common";
export const workspace = getRouteApi("/_auth");
export function Shell() {
  const { active, companies, user, role } = workspace.useRouteContext();
  const action = useAction();
  return (
    <div className="workspace layout">
      <aside>
        <Brand />
        {active && (
          <select
            aria-label="Empresa ativa"
            disabled={action.busy}
            value={active.id}
            onChange={(e) => {
              const id = e.target.value;
              action.run(() => activate(id));
            }}
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <Link to="/onboarding/empresa">
          <Plus />
          Nova empresa
        </Link>
        {action.feedback}
        {active && (
          <nav>
            <Link to="/dashboard">
              <LayoutDashboard />
              Visão geral
            </Link>
            <button type="button" disabled>
              <Folder />
              Cadastros
            </button>
            <button type="button" disabled>
              <Landmark />
              Contas bancárias
            </button>
            <button type="button" disabled>
              <ArrowUpRight />
              Contas a pagar
            </button>
            <button type="button" disabled>
              <ArrowDownLeft />
              Contas a receber
            </button>
            <small>Configurações</small>
            <Link to="/configuracoes/empresa">
              <Building2 />
              Empresa
            </Link>
            <Link to="/configuracoes/usuarios">
              <Users />
              Usuários
            </Link>
            {hasPermission(role, { auditoria: ["ver"] }) && (
              <Link to="/configuracoes/auditoria">
                <History />
                Auditoria
              </Link>
            )}
          </nav>
        )}
        <details>
          <summary>{user.name}</summary>
          <Link to="/configuracoes/seguranca">
            <ShieldCheck />
            Segurança
          </Link>
          <button
            type="button"
            disabled={action.busy}
            onClick={() =>
              action.run(async () => {
                unwrap(await authClient.signOut());
                location.assign("/login");
              })
            }
          >
            <LogOut />
            Sair
          </button>
        </details>
      </aside>
      <main key={active?.id}>
        <Outlet />
      </main>
    </div>
  );
}
