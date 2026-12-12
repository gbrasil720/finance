import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { Button } from "@gestor-financeiro/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@gestor-financeiro/ui/components/tooltip";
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
import type { ComponentType } from "react";
import { useRef, useState } from "react";
import { authClient } from "@/features/auth/lib/auth-client";
import { activate, Brand, unwrap, useAction } from "./common";
export const workspace = getRouteApi("/_auth");
export function Shell() {
  const { active, companies, user, role } = workspace.useRouteContext();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const action = useAction();
  function item(
    label: string,
    Icon: ComponentType,
    to?:
      | "/dashboard"
      | "/configuracoes/empresa"
      | "/configuracoes/usuarios"
      | "/configuracoes/auditoria",
  ) {
    if (active && to)
      return (
        <Link onClick={() => setOpen(false)} to={to}>
          <Icon />
          {label}
        </Link>
      );
    return (
      <Tooltip>
        <TooltipTrigger render={<span className="block" />}>
          <Button disabled variant="ghost">
            <Icon />
            {label}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {active ? "Em breve" : "Crie uma empresa para continuar"}
        </TooltipContent>
      </Tooltip>
    );
  }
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
          <nav aria-label="Principal">
            {!active && <p className="hint">Crie uma empresa para continuar</p>}
            {item("Visão geral", LayoutDashboard, "/dashboard")}
            {item("Cadastros", Folder)}
            {item("Contas bancárias", Landmark)}
            {item("Contas a pagar", ArrowUpRight)}
            {item("Contas a receber", ArrowDownLeft)}
            <small>Configurações</small>
            {item("Empresa", Building2, "/configuracoes/empresa")}
            {item("Usuários", Users, "/configuracoes/usuarios")}
            {(!active || hasPermission(role, { auditoria: ["ver"] })) &&
              item("Auditoria", History, "/configuracoes/auditoria")}
          </nav>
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
