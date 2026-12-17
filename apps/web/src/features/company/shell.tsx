import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { Button } from "@gestor-financeiro/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@gestor-financeiro/ui/components/dropdown-menu";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { Separator } from "@gestor-financeiro/ui/components/separator";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@gestor-financeiro/ui/components/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@gestor-financeiro/ui/components/tooltip";
import {
  getRouteApi,
  Link,
  Outlet,
  useRouterState,
} from "@tanstack/react-router";
import {
  ChevronDown,
  CircleUserRound,
  LogOut,
  Menu,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ComponentType, ReactElement } from "react";
import { useEffect, useState } from "react";
import { authClient } from "@/features/auth/lib/auth-client";
import { SubscriptionBanner } from "../assinatura/status";
import { activate, Brand, unwrap, useAction } from "./common";
import { ConfirmacaoEmpresa, MarcaConfirmada } from "./confirmacao";
import {
  Audit,
  Bank,
  Budget,
  CashFlow,
  CollapseRail,
  CompanyIcon,
  ExpandRail,
  Fiscal,
  Integration,
  Members,
  NewCompany,
  Overview,
  Payable,
  Receivable,
  Reconcile,
  Records,
  Reports,
  Subscription,
} from "./icons";
export const workspace = getRouteApi("/_auth");
const RAIL_KEY = "konto:sidebar";
/** Cmd/Ctrl+B, unless the keystroke belongs to a text field. */
function railShortcut(e: KeyboardEvent) {
  if (e.key.toLowerCase() !== "b" || e.altKey || e.shiftKey) return false;
  if (!(e.metaKey || e.ctrlKey)) return false;
  const t = e.target;
  return !(
    t instanceof HTMLElement &&
    (t.isContentEditable || t.closest("input, textarea, select"))
  );
}
export function Shell() {
  const { active, companies, user, role } = workspace.useRouteContext();
  const [open, setOpen] = useState(false);
  // Read before the first paint, so a collapsed sidebar never flashes open.
  const [rail, setRail] = useState(
    () => localStorage.getItem(RAIL_KEY) === "rail",
  );
  useEffect(() => {
    localStorage.setItem(RAIL_KEY, rail ? "rail" : "open");
  }, [rail]);
  useEffect(() => {
    function toggle(e: KeyboardEvent) {
      if (!railShortcut(e)) return;
      e.preventDefault();
      setRail((r) => !r);
    }
    addEventListener("keydown", toggle);
    return () => removeEventListener("keydown", toggle);
  }, []);
  useEffect(() => {
    const desktop = matchMedia("(min-width: 801px)");
    function close() {
      if (desktop.matches) setOpen(false);
    }
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, []);
  const action = useAction();
  // The first steps (and the partner invitations) take the whole screen,
  // without the menu.
  const bare = useRouterState({
    select: (r) =>
      ["/primeiros-passos", "/convidar-socios"].includes(r.location.pathname),
  });
  // `tips` is true only in the collapsed desktop rail, where labels are hidden.
  function tip(tips: boolean, label: string, trigger: ReactElement) {
    return (
      <Tooltip disabled={!tips}>
        <TooltipTrigger render={trigger} />
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    );
  }
  function item(
    tips: boolean,
    label: string,
    Icon: ComponentType,
    to?:
      | "/assinatura"
      | "/dashboard"
      | "/cadastros"
      | "/contas"
      | "/conciliacao"
      | "/fluxo-caixa"
      | "/orcamento"
      | "/fiscal"
      | "/relatorios"
      | "/contas-a-pagar"
      | "/contas-a-receber"
      | "/configuracoes/empresa"
      | "/configuracoes/usuarios"
      | "/configuracoes/integracoes"
      | "/configuracoes/auditoria",
  ) {
    if (active && to)
      return tip(
        tips,
        label,
        <Link onClick={() => setOpen(false)} to={to}>
          <Icon />
          <span className="rail-label">{label}</span>
        </Link>,
      );
    const reason = active ? "Em breve" : "Crie uma empresa para continuar";
    return (
      <Tooltip>
        <TooltipTrigger render={<span className="block" />}>
          <Button disabled variant="ghost">
            <Icon />
            <span className="rail-label">{label}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent side={tips ? "right" : "top"}>
          {tips ? `${label}: ${reason}` : reason}
        </TooltipContent>
      </Tooltip>
    );
  }
  // The aside and the mobile drawer share this menu; only the aside collapses.
  const navigation = (tips: boolean) => {
    return (
      <div className="workspace-menu">
        {active && (
          <Select
            icon={<CompanyIcon />}
            trailing={
              <MarcaConfirmada
                confirmacao={
                  active.confirmadaEm &&
                  active.confirmadaCnpj &&
                  active.confirmadaCnpj === active.cnpj
                    ? {
                        metodo: active.confirmacaoMetodo ?? null,
                        em: active.confirmadaEm,
                      }
                    : null
                }
              />
            }
            popupClassName={tips ? "min-w-60" : undefined}
            aria-label="Empresa ativa"
            disabled={action.busy}
            value={active.id}
            onValueChange={(id) => {
              action.run(() => activate(id));
            }}
          >
            {companies.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </Select>
        )}
        {tip(
          tips,
          "Nova empresa",
          <Link onClick={() => setOpen(false)} to="/onboarding/empresa">
            <NewCompany />
            <span className="rail-label">Nova empresa</span>
          </Link>,
        )}
        {action.feedback}
        <nav aria-label="Principal">
          {!active && <p className="hint">Crie uma empresa para continuar</p>}
          {item(tips, "Visão geral", Overview, "/dashboard")}
          {item(tips, "Cadastros", Records, "/cadastros")}
          {item(tips, "Contas bancárias", Bank, "/contas")}
          {item(tips, "Conciliação", Reconcile, "/conciliacao")}
          {item(tips, "Fluxo de caixa", CashFlow, "/fluxo-caixa")}
          {item(tips, "Orçamento", Budget, "/orcamento")}
          {item(tips, "Relatórios", Reports, "/relatorios")}
          {item(tips, "Fiscal", Fiscal, "/fiscal")}
          {item(tips, "Contas a pagar", Payable, "/contas-a-pagar")}
          {item(tips, "Contas a receber", Receivable, "/contas-a-receber")}
          <small>Configurações</small>
          {item(tips, "Empresa", CompanyIcon, "/configuracoes/empresa")}
          {item(tips, "Usuários", Members, "/configuracoes/usuarios")}
          {item(tips, "Assinatura", Subscription, "/assinatura")}
          {active &&
            hasPermission(role, { organization: ["update"] }) &&
            item(
              tips,
              "Integrações",
              Integration,
              "/configuracoes/integracoes",
            )}
          {(!active || hasPermission(role, { auditoria: ["ver"] })) &&
            item(tips, "Auditoria", Audit, "/configuracoes/auditoria")}
        </nav>
        <div className="account">
          <Separator />
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" />}>
              <CircleUserRound />
              <span className="rail-label truncate">{user.name}</span>
              <ChevronDown className="rail-label ml-auto" />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" className="rounded-xl p-1">
              <DropdownMenuItem
                className="min-h-10 rounded-lg text-sm"
                render={<Link to="/configuracoes/seguranca" />}
                onClick={() => setOpen(false)}
              >
                <ShieldCheck />
                Segurança
              </DropdownMenuItem>
              <DropdownMenuItem
                className="min-h-10 rounded-lg text-sm"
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
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    );
  };
  if (bare)
    return (
      <>
        <Outlet />
        {active && <ConfirmacaoEmpresa empresa={active.name} />}
      </>
    );
  return (
    <div className="workspace layout" data-rail={rail || undefined}>
      <aside id="sidebar">
        <div className="sidebar-header">
          <Brand />
          {tip(
            rail,
            "Expandir menu (Ctrl/⌘ B)",
            <Button
              variant="ghost"
              className="rail-toggle"
              aria-label={rail ? "Expandir menu" : "Recolher menu"}
              aria-expanded={!rail}
              aria-controls="sidebar"
              aria-keyshortcuts="Control+B Meta+B"
              onClick={() => setRail((r) => !r)}
            >
              {rail ? <ExpandRail /> : <CollapseRail />}
            </Button>,
          )}
          <Sheet
            open={open}
            onOpenChange={(next, details) => {
              if (
                !next &&
                details.reason === "escape-key" &&
                details.event.target instanceof Element &&
                details.event.target.closest('[role="listbox"]')
              )
                return;
              setOpen(next);
            }}
          >
            <SheetTrigger
              render={<Button variant="ghost" className="menu-toggle" />}
            >
              <Menu />
              Menu
            </SheetTrigger>
            <SheetContent className="workspace drawer">
              <div className="line">
                <SheetTitle>Menu</SheetTitle>
                <SheetClose
                  render={<Button variant="ghost" aria-label="Fechar menu" />}
                >
                  <X />
                </SheetClose>
              </div>
              {navigation(false)}
            </SheetContent>
          </Sheet>
        </div>
        {navigation(rail)}
      </aside>
      <main key={active?.id}>
        {import.meta.env.DEV && import.meta.env.MODE === "demo" && (
          <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-950">
            Demonstração · Dados fictícios. Alterações não são salvas.
          </p>
        )}
        {active && <SubscriptionBanner />}
        {active && <ConfirmacaoEmpresa empresa={active.name} />}
        <Outlet />
      </main>
    </div>
  );
}
