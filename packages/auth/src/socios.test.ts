import { expect, test } from "vitest";
import { podeConceder } from "./permissions";
import { perfilSugerido } from "./socios";

test("the suggested profile follows the qualification", () => {
  expect(perfilSugerido("Sócio-Administrador")).toBe("admin");
  expect(perfilSugerido("Administrador")).toBe("admin");
  expect(perfilSugerido("Sócio")).toBe("leitor");
  expect(perfilSugerido(null)).toBe("leitor");
});

test("a member gives only a profile within their own", () => {
  expect(podeConceder("admin", "admin")).toBe(true);
  expect(podeConceder("admin", "aprovador")).toBe(true);
  expect(podeConceder("financeiro", "financeiro")).toBe(true);
  expect(podeConceder("financeiro", "leitor")).toBe(true);
  expect(podeConceder("financeiro", "aprovador")).toBe(false);
  expect(podeConceder("financeiro", "admin")).toBe(false);
  expect(podeConceder("leitor", "financeiro")).toBe(false);
  expect(podeConceder("aprovador,financeiro", "aprovador")).toBe(true);
  expect(podeConceder("admin", "dono")).toBe(false);
});
