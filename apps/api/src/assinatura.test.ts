// Integration test: needs a migrated Postgres.
import { beforeAll, describe, expect, test, vi } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("assinatura", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  let pay: typeof import("@gestor-financeiro/payments/lib/abacatepay");
  const run = `as${Date.now()}`;
  let admin: Headers;
  let orgId: string;
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
    headers = admin,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(headers),
    }) as Promise<O>;
  const evento = (n: number, event: string, plano: string, extra = {}) =>
    pay.aplicarEvento(
      {
        id: `${run}-${n}`,
        event,
        data: {
          subscription: { id: `subs_${run}`, ...extra },
          customer: { id: "cust_1" },
          checkout: { id: "bill_1", externalId: `${orgId}.${plano}.x` },
        },
      },
      "{}",
    );
  const conta = (nome: string) =>
    call(mod.appRouter.tesouraria.conta.criar, {
      nome,
      tipo: "caixa",
      dataSaldoInicial: "2026-01-01",
    });

  beforeAll(async () => {
    // No product on sale: assinar must never reach AbacatePay from a test.
    for (const p of ["ESSENCIAL", "PROFISSIONAL", "EMPRESARIAL", "FISCAL"]) {
      process.env[`ABACATEPAY_PRODUTO_${p}`] = "";
    }
    mod = await loadApp(url as string);
    pay = await import("@gestor-financeiro/payments/lib/abacatepay");
    admin = await mod.signUp(`a${run}@teste.dev`);
    const org = await mod.criarEmpresa({
      headers: admin,
      body: {
        name: run,
        slug: run,
        cnpj: "11222333000181",
        regimeTributario: "simples",
      },
    });
    orgId = org?.id as string;
  });

  test("webhook needs our secret and AbacatePay's signature", async () => {
    Object.assign(process.env, {
      ABACATEPAY_PUBLIC_KEY: "chave",
      ABACATEPAY_WEBHOOK_SECRET: "segredo",
    });
    const { createHmac } = await import("node:crypto");
    const corpo = '{"id":"x"}';
    const assinada = createHmac("sha256", "chave")
      .update(corpo)
      .digest("base64");
    expect(pay.webhookAutentico(corpo, "segredo", assinada)).toBe(true);
    expect(pay.webhookAutentico(corpo, "outro", assinada)).toBe(false);
    expect(pay.webhookAutentico(`${corpo} `, "segredo", assinada)).toBe(false);
    expect(pay.webhookAutentico(corpo, undefined, assinada)).toBe(false);
  });

  test("trial, read-only after it, plan limits and webhook lifecycle", async () => {
    const a = mod.appRouter.assinatura;
    expect(await call(a.status, {})).toMatchObject({
      status: "teste",
      bloqueada: false,
      uso: { usuarios: 1, contas: 0 },
    });

    // Trial over: reads work, writes and invites are refused, paying is not.
    const { organization } = await import("@gestor-financeiro/db/schema/auth");
    await mod.db
      .update(organization)
      .set({ createdAt: new Date(Date.now() - 15 * 86_400_000) })
      .where(mod.eq(organization.id, orgId));
    expect(await call(a.status, {})).toMatchObject({
      status: "expirada",
      bloqueada: true,
    });
    await expect(conta("Caixa")).rejects.toThrow(/Assinatura inativa/);
    await expect(
      mod.convidar({
        headers: admin,
        body: {
          email: `b${run}@teste.dev`,
          role: "leitor",
          organizationId: orgId,
        },
      }),
    ).rejects.toThrow(/Assinatura inativa/);
    await expect(call(a.assinar, { plano: "essencial" })).rejects.toThrow(
      /Plano indisponível/,
    );
    expect(await call(mod.appRouter.tesouraria.conta.listar, {})).toEqual([]);

    // Paid Essencial: writes again, 2 accounts, no reconciliation or DRE.
    expect(await evento(1, "subscription.completed", "essencial")).toBe(
      "ativa",
    );
    expect(await evento(1, "subscription.completed", "essencial")).toBe(
      "repetido",
    );
    await conta("Caixa");
    await conta("Banco");
    await expect(conta("Outra")).rejects.toThrow(/permite 2 contas/);
    await expect(
      call(mod.appRouter.relatorios.competencia, {
        de: "2026-01",
        ate: "2026-01",
      }),
    ).rejects.toThrow(/fora do plano/);
    await expect(
      call(mod.appRouter.orcamento.listar, { ano: 2026 }),
    ).rejects.toThrow(/fora do plano/);

    // Failed charge: warning only. Cancelled: read-only, and stays cancelled.
    expect(await evento(2, "subscription.payment_failed", "essencial")).toBe(
      "inadimplente",
    );
    expect(await call(a.status, {})).toMatchObject({
      status: "inadimplente",
      bloqueada: false,
      portal: true,
    });
    expect(
      await evento(3, "subscription.cancelled", "essencial", {
        cancelPolicy: "NOW",
      }),
    ).toBe("cancelada");
    expect(await evento(4, "subscription.renewed", "essencial")).toBe(
      "ignorado",
    );
    expect(await call(a.status, {})).toMatchObject({
      status: "cancelada",
      bloqueada: true,
    });
    await expect(conta("Nova")).rejects.toThrow(/Assinatura inativa/);

    // A replayed completion of the cancelled subscription stays ignored, and
    // so does one whose cancellation arrived first.
    expect(await evento(5, "subscription.completed", "essencial")).toBe(
      "ignorado",
    );
    const outra = { id: `subs_${run}b` };
    expect(
      await evento(6, "subscription.cancelled", "profissional", {
        ...outra,
        cancelPolicy: "NOW",
      }),
    ).toBe("ignorado");
    expect(
      await evento(7, "subscription.completed", "profissional", outra),
    ).toBe("ignorado");
    expect(await call(a.status, {})).toMatchObject({ status: "cancelada" });
  });

  test("fiscal add-on: own subscription, kept until the paid month ends", async () => {
    const a = mod.appRouter.assinatura;
    type St = {
      recursos: string[];
      fiscal: { ativo: boolean; ate: Date | null };
    };
    const plano = { id: `subs_${run}c` };
    const fiscal = { id: `subs_${run}f` };
    expect(await evento(10, "subscription.completed", "essencial", plano)).toBe(
      "ativa",
    );
    expect((await call<St>(a.status, {})).recursos).not.toContain("fiscal");
    await expect(call(a.assinarFiscal, {})).rejects.toThrow(
      /Add-on indisponível/,
    );

    expect(await evento(11, "subscription.completed", "fiscal", fiscal)).toBe(
      "fiscal",
    );
    const ativo = await call<St>(a.status, {});
    expect(ativo.recursos).toContain("fiscal");
    expect(ativo.fiscal.ativo).toBe(true);
    // The plan itself is untouched by the add-on's events.
    expect(ativo).toMatchObject({ plano: "essencial", status: "ativa" });
    const ate = async () =>
      new Date((await call<St>(a.status, {})).fiscal.ate as Date)
        .toISOString()
        .slice(0, 10);
    // Renewals arriving out of order never move the paid end back.
    const em = (d: string) => ({ ...fiscal, updatedAt: `${d}T12:00:00Z` });
    await evento(14, "subscription.renewed", "fiscal", em("2027-01-14"));
    await evento(15, "subscription.renewed", "fiscal", em("2026-12-20"));
    expect(await ate()).toBe("2027-02-14");

    expect(
      await evento(12, "subscription.cancelled", "fiscal", {
        ...fiscal,
        cancelPolicy: "NEXT_CYCLE",
      }),
    ).toBe("fiscal-cancelado");
    const cancelado = await call<St>(a.status, {});
    expect(cancelado.fiscal.ativo).toBe(false);
    expect(cancelado.recursos).toContain("fiscal");
    // A charge made before the cancellation still pays its month.
    expect(
      await evento(16, "subscription.renewed", "fiscal", em("2027-02-14")),
    ).toBe("ignorado");
    expect(await ate()).toBe("2027-03-14");
    expect((await call<St>(a.status, {})).fiscal.ativo).toBe(false);
    await expect(call(a.cancelarFiscal, {})).rejects.toThrow(/não está ativo/);
    // A replayed completion of the cancelled add-on does not bring it back.
    expect(await evento(13, "subscription.completed", "fiscal", fiscal)).toBe(
      "ignorado",
    );
  });

  test("paid month ends on the same day next month", () => {
    expect(pay.fimDoMes(new Date("2026-01-31T12:00:00Z")).toISOString()).toBe(
      "2026-02-28T12:00:00.000Z",
    );
    expect(pay.fimDoMes(new Date("2026-10-02T09:00:00Z")).toISOString()).toBe(
      "2026-11-02T09:00:00.000Z",
    );
  });

  test("the subscription's customer is the company; its own Pix confirms it", async () => {
    const { organization } = await import("@gestor-financeiro/db/schema/auth");
    const corpos: [string, Record<string, unknown>][] = [];
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(async (u, i) => {
      corpos.push([String(u), JSON.parse(String(i?.body))]);
      return Response.json({
        success: true,
        data: String(u).endsWith("/customers/create")
          ? { id: "cust_9", taxId: "11222333000181" }
          : { url: "https://pay.example/c" },
      });
    });
    await pay.checkoutAssinatura(orgId, "essencial", "prod_1", {
      email: "ana@teste.dev",
      nome: "Alfa",
      cnpj: "11222333000181",
    });
    f.mockRestore();
    // A customer AbacatePay already had, with another document: not used.
    const g = vi.spyOn(globalThis, "fetch").mockImplementation(async (u, i) => {
      corpos.push([String(u), JSON.parse(String(i?.body))]);
      return Response.json({
        success: true,
        data: String(u).endsWith("/customers/create")
          ? { id: "cust_x", taxId: "11444777000161" }
          : { url: "https://pay.example/c" },
      });
    });
    await pay.checkoutAssinatura(orgId, "essencial", "prod_1", {
      email: "ana@teste.dev",
      nome: "Alfa",
      cnpj: "11222333000181",
    });
    g.mockRestore();
    const outra = corpos.pop()?.[1] as { externalId: string };
    corpos.pop();
    expect(outra).not.toHaveProperty("customerId");
    expect(outra.externalId.split(".")).toHaveLength(3);
    expect(corpos[0]).toEqual([
      "https://api.abacatepay.com/v2/customers/create",
      { email: "ana@teste.dev", name: "Alfa", taxId: "11222333000181" },
    ]);
    const sub = corpos[1]?.[1] as { externalId: string; customerId: string };
    expect(sub).toMatchObject({
      customerId: "cust_9",
      methods: ["CARD", "PIX"],
    });
    expect(sub).not.toHaveProperty("ensureSameTaxId");
    expect(sub.externalId).toMatch(
      new RegExp(`^${orgId}\\.essencial\\..+\\.11222333000181\\.cust_9$`),
    );

    // Unconfirmed again, to see the Pix confirm it.
    await mod.db
      .update(organization)
      .set({ confirmacaoMetodo: null, confirmadaCnpj: null })
      .where(mod.eq(organization.id, orgId));
    const pix = (mesmo: unknown, extra: object = {}) =>
      pay.confirmarPorPix({
        id: `${run}-pix`,
        event: "checkout.completed",
        data: {
          checkout: { externalId: sub.externalId },
          payerInformation: { PIX: { isSameAsCustomer: mesmo as boolean } },
          ...extra,
        },
      });
    // Paid from another account (a MEI owner's own CPF): nothing confirmed.
    expect(await pix(false)).toBe("ignorado");
    expect(await pix("true")).toBe("ignorado");
    // An event that does not say whose the payment is: nothing.
    expect(await pix(true)).toBe("ignorado");
    expect(
      await pix(true, {
        customer: { id: "cust_9", taxId: "11.444.777/0001-61" },
      }),
    ).toBe("ignorado");
    // Another customer (another company's, same e-mail): nothing.
    expect(await pix(true, { customer: { id: "cust_other" } })).toBe(
      "ignorado",
    );
    // A reference we did not build with a customer: nothing.
    const semCliente = sub.externalId.replace(/\.cust_9$/, "");
    expect(
      await pay.confirmarPorPix({
        event: "checkout.completed",
        data: {
          checkout: { externalId: semCliente },
          payerInformation: { PIX: { isSameAsCustomer: true } },
        },
      }),
    ).toBe("ignorado");
    expect(
      await pix(true, {
        customer: { id: "cust_9", taxId: "11.222.333/0001-81" },
      }),
    ).toBe("confirmada");
    const [o] = await mod.db
      .select({ metodo: organization.confirmacaoMetodo })
      .from(organization)
      .where(mod.eq(organization.id, orgId));
    expect(o?.metodo).toBe("pix");
  });
});
