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
import { getRouteApi, Link, Outlet } from "@tanstack/react-router";
import {
  ChevronDown,
  CircleUserRound,
  LogOut,
  Menu,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ComponentType } from "react";
import { useEffect, useState } from "react";
import { authClient } from "@/features/auth/lib/auth-client";
import { SubscriptionBanner } from "../assinatura/status";
import { activate, Brand, unwrap, useAction } from "./common";
import {
  Audit,
  Bank,
  Budget,
  CashFlow,
  CompanyIcon,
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
export function Shell() {
  const { active, companies, user, role } = workspace.useRouteContext();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const desktop = matchMedia("(min-width: 801px)");
    function close() {
      if (desktop.matches) setOpen(false);
    }
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, []);
  const action = useAction();
  function item(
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
  const navigation = (
    <div className="workspace-menu">
      {active && (
        <Select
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
      <Link onClick={() => setOpen(false)} to="/onboarding/empresa">
        <NewCompany />
        Nova empresa
      </Link>
      {action.feedback}
      <nav aria-label="Principal">
        {!active && <p className="hint">Crie uma empresa para continuar</p>}
        {item("Visão geral", Overview, "/dashboard")}
        {item("Cadastros", Records, "/cadastros")}
        {item("Contas bancárias", Bank, "/contas")}
        {item("Conciliação", Reconcile, "/conciliacao")}
        {item("Fluxo de caixa", CashFlow, "/fluxo-caixa")}
        {item("Orçamento", Budget, "/orcamento")}
        {item("Relatórios", Reports, "/relatorios")}
        {item("Fiscal", Fiscal, "/fiscal")}
        {item("Contas a pagar", Payable, "/contas-a-pagar")}
        {item("Contas a receber", Receivable, "/contas-a-receber")}
        <small>Configurações</small>
        {item("Empresa", CompanyIcon, "/configuracoes/empresa")}
        {item("Usuários", Members, "/configuracoes/usuarios")}
        {item("Assinatura", Subscription, "/assinatura")}
        {active &&
          hasPermission(role, { organization: ["update"] }) &&
          item("Integrações", Integration, "/configuracoes/integracoes")}
        {(!active || hasPermission(role, { auditoria: ["ver"] })) &&
          item("Auditoria", Audit, "/configuracoes/auditoria")}
      </nav>
      <div className="account">
        <Separator />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" />}>
            <CircleUserRound />
            <span className="truncate">{user.name}</span>
            <ChevronDown className="ml-auto" />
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
  return (
    <div className="workspace layout">
      <aside>
        <div className="sidebar-header">
          <Brand />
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
              {navigation}
            </SheetContent>
          </Sheet>
        </div>
        {navigation}
      </aside>
      <main key={active?.id}>
        {import.meta.env.DEV && import.meta.env.MODE === "demo" && (
          <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-950">
            Demonstração · Dados fictícios. Alterações não são salvas.
          </p>
        )}
        {active && <SubscriptionBanner />}
        <Outlet />
      </main>
    </div>
  );
}
