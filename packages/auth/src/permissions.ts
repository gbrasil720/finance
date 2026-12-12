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
} as const;

export const ac = createAccessControl(statement);

// Matriz do módulo 1: relatórios (todos); lançar/editar (admin, financeiro);
// aprovar pagamentos (admin, aprovador); conciliar (admin, financeiro);
// usuários e plano (admin).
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
  }),
  financeiro: ac.newRole({
    relatorio: ["ver"],
    lancamento: ["criar", "editar"],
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
