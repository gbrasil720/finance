import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { getRouteApi, Link, Outlet } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  ChevronDown,
  CircleUserRound,
  Folder,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import { authClient } from "@/features/auth/lib/auth-client";
import { activate, Brand, unwrap, useAction } from "./common";
export const workspace = getRouteApi("/_auth");
export function Shell() {
  const { active, companies, user, role } = workspace.useRouteContext();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const action = useAction();
  return (
    <div className="workspace layout">
      <aside
        onKeyDown={(event) => {
          if (open && event.key === "Escape") {
            setOpen(false);
            toggle.current?.focus();
          }
        }}
      >
        <div className="sidebar-header">
          <Brand />
          <button
            className="menu-toggle"
            type="button"
            ref={toggle}
            aria-expanded={open}
            aria-controls="workspace-menu"
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />} Menu
          </button>
        </div>
        <div id="workspace-menu" data-open={open}>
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
          <Link onClick={() => setOpen(false)} to="/onboarding/empresa">
            <Plus />
            Nova empresa
          </Link>
          {action.feedback}
          {active && (
            <nav aria-label="Principal">
              <Link onClick={() => setOpen(false)} to="/dashboard">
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
              <Link onClick={() => setOpen(false)} to="/configuracoes/empresa">
                <Building2 />
                Empresa
              </Link>
              <Link onClick={() => setOpen(false)} to="/configuracoes/usuarios">
                <Users />
                Usuários
              </Link>
              {hasPermission(role, { auditoria: ["ver"] }) && (
                <Link
                  onClick={() => setOpen(false)}
                  to="/configuracoes/auditoria"
                >
                  <History />
                  Auditoria
                </Link>
              )}
            </nav>
          )}
          <details>
            <summary>
              <CircleUserRound />
              {user.name}
              <ChevronDown />
            </summary>
            <Link onClick={() => setOpen(false)} to="/configuracoes/seguranca">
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
        </div>
      </aside>
      <main key={active?.id}>
        <Outlet />
      </main>
    </div>
  );
}
