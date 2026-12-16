// Integration test: needs a migrated Postgres.
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("primeiros passos", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `ob${Date.now()}`;
  let admin: Headers;
  let leitor: Headers;
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
    headers = admin,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(headers),
    }) as Promise<O>;
  const o = () => mod.appRouter.onboarding;
  async function empresa(headers: Headers, slug: string) {
    const org = await mod.auth.api.createOrganization({
      headers,
      body: {
        name: slug,
        slug,
        cnpj: "11222333000181",
        regimeTributario: "simples",
      },
    });
    return org?.id as string;
  }

  beforeAll(async () => {
    mod = await loadApp(url as string);
    admin = await mod.signUp(`a${run}@teste.dev`);
    leitor = await mod.signUp(`l${run}@teste.dev`);
    const orgId = await empresa(admin, run);
    const inv = await mod.auth.api.createInvitation({
      headers: admin,
      body: {
        email: `l${run}@teste.dev`,
        role: "leitor",
        organizationId: orgId,
      },
    });
    await mod.auth.api.acceptInvitation({
      headers: leitor,
      body: { invitationId: inv.id },
    });
    await mod.auth.api.setActiveOrganization({
      headers: leitor,
      body: { organizationId: orgId },
    });
  });

  test("saves the chosen values once, as the company's own forecast", async () => {
    expect(await call(o().status, {})).toEqual({
      feito: false,
      situacao: null,
      criador: true,
    });
    const valores = {
      saldo: 2_000_000,
      contas: [
        { nome: "Folha", valor: 1_500_000, dia: 5 },
        { nome: "Cliente recorrente", valor: 2_400_000, dia: 31 },
        { nome: "Energia", valor: 50_000, dia: 12 },
      ],
    };
    // Payroll is above the approval limit, energy below it.
    await call(mod.appRouter.pagar.config.definir, {
      limiteAprovacao: 1_000_000,
    });
    await expect(
      call(o().concluir, { situacao: "concluido", valores }, leitor),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      call(o().concluir, {
        situacao: "concluido",
        valores: { ...valores, contas: [...valores.contas, valores.contas[0]] },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(
      await call(o().concluir, {
        situacao: "concluido",
        plano: "profissional",
        valores,
      }),
    ).toEqual({ conta: true, titulos: 36 });
    expect(await call(o().status, {}, leitor)).toEqual({
      feito: true,
      situacao: "concluido",
      // Invited, not the creator: the first steps are not theirs.
      criador: false,
    });

    const contas = await call<{ nome: string; saldoInicial: number }[]>(
      mod.appRouter.tesouraria.conta.listar,
      {},
    );
    expect(contas).toMatchObject([
      { nome: "Conta principal", saldoInicial: 2_000_000 },
    ]);
    const pagar = await call<
      { descricao: string; valor: number; status: string }[]
    >(mod.appRouter.pagar.listar, {});
    expect(pagar).toHaveLength(24);
    const folha = pagar.filter((t) => t.descricao === "Folha");
    expect(folha).toHaveLength(12);
    expect(
      folha.every((t) => t.valor === 1_500_000 && t.status === "aprovacao"),
    ).toBe(true);
    expect(
      pagar
        .filter((t) => t.descricao === "Energia")
        .every((t) => t.status !== "aprovacao"),
    ).toBe(true);
    const receber = await call<{ vencimento: string; status: string }[]>(
      mod.appRouter.receber.listar,
      {},
    );
    expect(receber).toHaveLength(12);
    expect(receber.every((t) => t.status !== "aprovacao")).toBe(true);
    // Day 31 falls on the last day of shorter months.
    expect(
      receber.every((t) => {
        const d = new Date(`${t.vencimento}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + 1);
        return d.getUTCDate() === 1;
      }),
    ).toBe(true);

    await expect(
      call(o().concluir, { situacao: "pulado" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  test("just exploring or skipping keeps nothing of the simulation", async () => {
    const outra = await mod.signUp(`b${run}@teste.dev`);
    await empresa(outra, `${run}-b`);
    await expect(
      call(
        o().concluir,
        { situacao: "pulado", valores: { saldo: 100, contas: [] } },
        outra,
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(await call(o().concluir, { situacao: "pulado" }, outra)).toEqual({
      conta: false,
      titulos: 0,
    });
    expect(
      await call(mod.appRouter.tesouraria.conta.listar, {}, outra),
    ).toEqual([]);
    expect(await call(o().status, {}, outra)).toEqual({
      feito: true,
      situacao: "pulado",
      criador: true,
    });
  });
});
