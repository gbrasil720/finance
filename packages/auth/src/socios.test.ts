import { expect, test } from "vitest";
import { podeConceder } from "./permissions";
import {
  cpfConfere,
  normalizarNome,
  perfilSugerido,
  socioConfere,
} from "./socios";

test("names match without accents, case or extra spaces", () => {
  expect(normalizarNome("  ÁNA   Martíns ")).toBe("ana martins");
  const ana = { nome: "ANA MARTINS", cpf: "***123456**" };
  expect(socioConfere(ana, "Ána Martins", "000.123.456-01")).toBe(true);
  expect(socioConfere(ana, "Ana Martins Silva", "000.123.456-01")).toBe(false);
});

test("a CPF matches on the six public digits, and only a valid one", () => {
  expect(cpfConfere("***123456**", "00012345601")).toBe(true);
  // Same six digits, wrong check digits.
  expect(cpfConfere("***123456**", "00012345600")).toBe(false);
  expect(cpfConfere("***654321**", "00012345601")).toBe(false);
  // No mask (a foreigner, a company partner): nothing to match.
  expect(cpfConfere(null, "00012345601")).toBe(false);
  expect(cpfConfere("", "00012345601")).toBe(false);
});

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
