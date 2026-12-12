import { expect, test } from "vitest";
import { isValidCnpj, isValidCpf, isValidDocumento } from "./cnpj";
import { hasPermission } from "./permissions";

test("cnpj check digits", () => {
  expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
  expect(isValidCnpj("11222333000181")).toBe(true);
  expect(isValidCnpj("11.222.333/0001-82")).toBe(false);
  expect(isValidCnpj("00000000000000")).toBe(false);
  expect(isValidCnpj("123")).toBe(false);
});

test("cpf check digits", () => {
  expect(isValidCpf("529.982.247-25")).toBe(true);
  expect(isValidCpf("52998224725")).toBe(true);
  expect(isValidCpf("529.982.247-24")).toBe(false);
  expect(isValidCpf("111.111.111-11")).toBe(false);
  expect(isValidDocumento("11.222.333/0001-81")).toBe(true);
  expect(isValidDocumento("123")).toBe(false);
});

test("permission matrix", () => {
  const lancar = { lancamento: ["criar" as const] };
  const aprovar = { pagamento: ["aprovar" as const] };
  const conciliar = { conciliacao: ["executar" as const] };
  const convidar = { invitation: ["create" as const] };

  expect(hasPermission("admin", lancar)).toBe(true);
  expect(hasPermission("financeiro", lancar)).toBe(true);
  expect(hasPermission("aprovador", lancar)).toBe(false);
  expect(hasPermission("leitor", lancar)).toBe(false);

  expect(hasPermission("aprovador", aprovar)).toBe(true);
  expect(hasPermission("financeiro", aprovar)).toBe(false);

  expect(hasPermission("financeiro", conciliar)).toBe(true);
  expect(hasPermission("leitor", conciliar)).toBe(false);

  expect(hasPermission("admin", convidar)).toBe(true);
  expect(hasPermission("financeiro", convidar)).toBe(false);

  const cadastrar = { cadastro: ["editar" as const] };
  expect(hasPermission("financeiro", cadastrar)).toBe(true);
  expect(hasPermission("aprovador", cadastrar)).toBe(false);
  expect(hasPermission("leitor", cadastrar)).toBe(false);

  expect(hasPermission("leitor", { relatorio: ["ver"] })).toBe(true);
  expect(hasPermission("leitor,aprovador", aprovar)).toBe(true);
  expect(hasPermission("inexistente", { relatorio: ["ver"] })).toBe(false);
});
