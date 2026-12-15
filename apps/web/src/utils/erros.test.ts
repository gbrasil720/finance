import { ORPCError } from "@orpc/client";
import { describe, expect, test } from "vitest";
import {
  ErroHttp,
  esperaConsulta,
  FORA_DO_AR,
  INDISPONIVEL,
  mensagemTransitoria,
  OFFLINE,
  repetirConsulta,
  sessaoExpirada,
} from "./erros";

const rede = new TypeError("Failed to fetch");

describe("retry", () => {
  test("queries repeat on no answer or a 5xx, at most twice", () => {
    for (const e of [
      rede,
      new TypeError("Load failed"),
      new ErroHttp(502),
      new ORPCError("SERVICE_UNAVAILABLE"),
      new ORPCError("INTERNAL_SERVER_ERROR"),
    ]) {
      expect(repetirConsulta(0, e), String(e)).toBe(true);
      expect(repetirConsulta(1, e)).toBe(true);
      expect(repetirConsulta(2, e)).toBe(false);
    }
  });

  test("never on a 4xx or a bug in our code", () => {
    for (const e of [
      new ORPCError("BAD_REQUEST"),
      new ORPCError("UNAUTHORIZED"),
      new ORPCError("FORBIDDEN"),
      new ORPCError("NOT_FOUND"),
      new ORPCError("TOO_MANY_REQUESTS"),
      new TypeError("Cannot read properties of undefined"),
      new Error("x"),
    ]) {
      expect(repetirConsulta(0, e), String(e)).toBe(false);
    }
  });
});

describe("espera", () => {
  test("a 503 waits what it asked for, at most 10 s", () => {
    expect(esperaConsulta(0, new ErroHttp(503, 5))).toBe(5_000);
    expect(esperaConsulta(1, new ErroHttp(503, 120))).toBe(10_000);
    const nosso = new ORPCError("SERVICE_UNAVAILABLE", {
      data: { retryAfter: 5 },
    });
    expect(esperaConsulta(0, nosso)).toBe(5_000);
  });

  test("otherwise react-query's backoff", () => {
    expect(esperaConsulta(0, new ErroHttp(502))).toBe(1_000);
    expect(esperaConsulta(1, new ORPCError("SERVICE_UNAVAILABLE"))).toBe(2_000);
    expect(esperaConsulta(1, new TypeError("Failed to fetch"))).toBe(2_000);
    expect(esperaConsulta(9, new ErroHttp(502))).toBe(30_000);
  });
});

describe("mensagens", () => {
  test("no internet, or online but the server unreachable", () => {
    expect(mensagemTransitoria(rede, false)).toBe(OFFLINE);
    expect(mensagemTransitoria(rede, true)).toBe(FORA_DO_AR);
  });

  test("server or gateway down", () => {
    expect(mensagemTransitoria(new ErroHttp(503), true)).toBe(INDISPONIVEL);
    expect(mensagemTransitoria(new ErroHttp(504), true)).toBe(INDISPONIVEL);
    expect(
      mensagemTransitoria(new ORPCError("SERVICE_UNAVAILABLE"), true),
    ).toBe(INDISPONIVEL);
  });

  test("an outside service down keeps the server's message naming it", () => {
    const e = new ORPCError("SERVICE_UNAVAILABLE", {
      message:
        "O Bling não respondeu. Tente conectar de novo em alguns minutos.",
    });
    expect(mensagemTransitoria(e, true)).toBe(e.message);
  });

  test("an unexpected error shows its reference code", () => {
    const e = new ORPCError("INTERNAL_SERVER_ERROR", {
      message:
        "Algo deu errado do nosso lado. Se continuar, informe o código 1A2B3C4D.",
    });
    expect(mensagemTransitoria(e, true)).toContain("1A2B3C4D");
    // Without one, the caller's message ("Não foi possível criar…") stays.
    expect(
      mensagemTransitoria(new ORPCError("INTERNAL_SERVER_ERROR"), true),
    ).toBeUndefined();
  });

  test("the person's own errors are left to the other rules", () => {
    expect(
      mensagemTransitoria(
        new ORPCError("BAD_REQUEST", { message: "CNPJ inválido" }),
        true,
      ),
    ).toBeUndefined();
  });

  test("an expired session is told apart", () => {
    expect(sessaoExpirada(new ORPCError("UNAUTHORIZED"))).toBe(true);
    expect(sessaoExpirada(new ORPCError("FORBIDDEN"))).toBe(false);
  });
});
