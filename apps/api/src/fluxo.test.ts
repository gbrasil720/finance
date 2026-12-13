// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { projetar } from "@gestor-financeiro/auth/fluxo";
import { beforeAll, describe, expect, test } from "vitest";
import { hojeBR, somarDias } from "./modules/pagar/datas";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("fluxo de caixa", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `f${Date.now()}`;
  let admin: Headers;
  let leitor: Headers;
  let contaId: string;
  const hoje = hojeBR();
  const dia = (n: number) => somarDias(hoje, n);
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
    headers: Headers,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(headers),
    }) as Promise<O>;

  beforeAll(async () => {
    mod = await loadApp(url as string);
    admin = await mod.signUp(`a${run}@teste.dev`);
    leitor = await mod.signUp(`l${run}@teste.dev`);
    const org = await mod.auth.api.createOrganization({
      headers: admin,
      body: {
        name: run,
        slug: run,
        cnpj: "11222333000181",
        regimeTributario: "simples",
      },
    });
    const inv = await mod.auth.api.createInvitation({
      headers: admin,
      body: {
        email: `l${run}@teste.dev`,
        role: "leitor",
        organizationId: org?.id as string,
      },
    });
    await mod.auth.api.acceptInvitation({
      headers: leitor,
      body: { invitationId: inv.id },
    });
    await mod.auth.api.setActiveOrganization({
      headers: leitor,
      body: { organizationId: org?.id as string },
    });
    const conta = await call<{ id: string }>(
      mod.appRouter.tesouraria.conta.criar,
      {
        nome: "Banco",
        tipo: "corrente",
        saldoInicial: 100_000,
        dataSaldoInicial: "2026-01-01",
      },
      admin,
    );
    contaId = conta.id;
  });

  test("realised, forecast and projected balance", async () => {
    const mov = (valor: number, data: string) =>
      call(
        mod.appRouter.tesouraria.movimento.lancar,
        {
          contaId,
          descricao: "Mov",
          data,
          tipo: valor < 0 ? "saida" : "entrada",
          valor: Math.abs(valor),
        },
        admin,
      );
    await mov(5_000, dia(-3));
    await mov(-2_000, dia(-1));
    const titulo = async (
      natureza: "pagar" | "receber",
      valor: number,
      n: number,
    ) => {
      const [t] = await call<{ id: string }[]>(
        mod.appRouter[natureza].criar,
        { descricao: natureza, valor, vencimento: dia(n) },
        admin,
      );
      return t?.id as string;
    };
    await titulo("receber", 30_000, 5);
    await titulo("pagar", 150_000, 10);
    await titulo("receber", 4_000, -2); // overdue, still open
    const paga = await titulo("pagar", 1_000, -1);
    await call(
      mod.appRouter.pagar.pagar,
      { ids: [paga], contaFinanceiraId: contaId, data: hoje },
      admin,
    );
    const cancelada = await titulo("receber", 99_000, 3);
    await call(mod.appRouter.receber.cancelar, { id: cancelada }, admin);

    type Caixa = {
      saldoInicial: number;
      saldoAtual: number;
      atrasados: { receber: number; pagar: number };
      dias: {
        data: string;
        entradasRealizadas: number;
        saidasRealizadas: number;
        entradasPrevistas: number;
        saidasPrevistas: number;
      }[];
    };
    const c = await call<Caixa>(
      mod.appRouter.fluxo.caixa,
      { de: dia(-5), ate: dia(15) },
      leitor,
    );
    expect(c.dias).toHaveLength(21);
    expect([c.saldoInicial, c.saldoAtual]).toEqual([100_000, 102_000]);
    expect(c.atrasados).toEqual({ receber: 4_000, pagar: 0 });
    const em = (n: number) => {
      const d = c.dias.find((x) => x.data === dia(n));
      return [
        d?.entradasRealizadas,
        d?.saidasRealizadas,
        d?.entradasPrevistas,
        d?.saidasPrevistas,
      ];
    };
    expect(em(-3)).toEqual([5_000, 0, 0, 0]);
    expect(em(-2)).toEqual([0, 0, 4_000, 0]);
    expect(em(-1)).toEqual([0, 2_000, 0, 1_000]);
    expect(em(0)).toEqual([0, 1_000, 4_000, 0]);
    expect(em(3)).toEqual([0, 0, 0, 0]);
    expect(em(5)).toEqual([0, 0, 30_000, 0]);
    expect(em(10)).toEqual([0, 0, 0, 150_000]);

    const p = projetar(c.saldoInicial, hoje, c.dias);
    expect(p.dias.find((d) => d.data === hoje)?.saldo).toBe(106_000);
    expect(p.dias.at(-1)?.saldo).toBe(-14_000);
    expect(p.primeiroNegativo?.data).toBe(dia(10));

    await expect(
      call(mod.appRouter.fluxo.caixa, { de: dia(0), ate: dia(500) }, admin),
    ).rejects.toThrow(/até 400 dias/);
  });
});
