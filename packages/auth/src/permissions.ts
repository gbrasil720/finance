// Client-safe: imported by the web app too, so no server-only imports here.
import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
} from "better-auth/plugins/organization/access";

const statement = {
  ...defaultStatements,
  relatorio: ["ver"],
  lancamento: ["criar", "editar"],
  pagamento: ["aprovar"],
  conciliacao: ["executar"],
  plano: ["gerenciar"],
  auditoria: ["ver"],
  cadastro: ["editar"],
} as const;

export const ac = createAccessControl(statement);

// Matriz do módulo 1: relatórios (todos); lançar/editar (admin, financeiro);
// aprovar pagamentos (admin, aprovador); conciliar (admin, financeiro);
// usuários e plano (admin). Cadastros (módulo 2): editar (admin, financeiro).
export const roles = {
  admin: ac.newRole({
    ...adminAc.statements,
    organization: ["update", "delete"],
    relatorio: ["ver"],
    lancamento: ["criar", "editar"],
    pagamento: ["aprovar"],
    conciliacao: ["executar"],
    plano: ["gerenciar"],
    auditoria: ["ver"],
    cadastro: ["editar"],
  }),
  financeiro: ac.newRole({
    relatorio: ["ver"],
    lancamento: ["criar", "editar"],
    cadastro: ["editar"],
    conciliacao: ["executar"],
  }),
  aprovador: ac.newRole({
    relatorio: ["ver"],
    pagamento: ["aprovar"],
  }),
  leitor: ac.newRole({
    relatorio: ["ver"],
  }),
};

export type RoleName = keyof typeof roles;
export const roleNames = Object.keys(roles) as RoleName[];

export type Permissions = {
  [K in keyof typeof statement]?: (typeof statement)[K][number][];
};

/** Member roles are stored comma-separated by better-auth. */
export function hasPermission(role: string, permissions: Permissions) {
  return role
    .split(",")
    .some(
      (r) =>
        roles[r.trim() as RoleName]?.authorize(permissions as never).success,
    );
}

/**
 * Whether `quem` (a member's role) may give `papel` to someone else: only a
 * role whose permissions are all within the giver's, and admin only by an
 * admin. Financeiro gives financeiro or leitor, never aprovador (it cannot
 * approve payments itself).
 */
export function podeConceder(quem: string, papel: string) {
  const meus = quem.split(",").map((r) => r.trim());
  return papel
    .split(",")
    .map((r) => r.trim())
    .every((r) => {
      const alvo = roles[r as RoleName];
      if (!alvo) return false;
      if (r === "admin") return meus.includes("admin");
      return Object.entries(alvo.statements).every(([recurso, acoes]) =>
        (acoes as readonly string[]).every((acao) =>
          hasPermission(quem, { [recurso]: [acao] } as Permissions),
        ),
      );
    });
}
