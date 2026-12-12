// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";
import { sugerir } from "./modules/conciliacao/sugerir";
import { loadApp } from "./test-helpers";

test("sugerir ranks same-amount movements by date and shared words", () => {
  const linha = {
    data: "2026-12-10",
    valor: -31200,
    descricao: "BOLETO TRIGO BOM",
  };
  const movs = [
    {
      id: "a",
      data: "2026-12-10",
      valor: -31200,
      descricao: "Pagamento: Farinha",
    },
    {
      id: "b",
      data: "2026-12-11",
      valor: -31200,
      descricao: "Pagamento: Trigo Bom",
    },
    { id: "c", data: "2026-12-10", valor: -31201, descricao: "Trigo" },
    { id: "d", data: "2026-12-30", valor: -31200, descricao: "Trigo Bom" },
  ];
  expect(sugerir(linha, movs).map((m) => [m.id, m.score])).toEqual([
    ["b", 105],
    ["a", 100],
  ]);
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("conciliação bancária", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `bc${Date.now()}`;
  let admin: Headers;
  let leitor: Headers;
  let outra: Headers;
  let contaId: string;
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
    headers: Headers,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(headers),
    }) as Promise<O>;
  const c = () => mod.appRouter.conciliacao;
  type Pendentes = {
    linhas: { id: string; descricao: string; sugestoes: { id: string }[] }[];
    movimentos: { id: string; descricao: string }[];
    conciliadas: number;
    ignoradas: number;
  };

  beforeAll(async () => {
    mod = await loadApp(url as string);
    admin = await mod.signUp(`a${run}@teste.dev`);
    leitor = await mod.signUp(`l${run}@teste.dev`);
    outra = await mod.signUp(`o${run}@teste.dev`);
    const org = async (h: Headers, slug: string) =>
      mod.auth.api.createOrganization({
        headers: h,
        body: {
          name: slug,
          slug,
          cnpj: "11222333000181",
          regimeTributario: "simples",
        },
      });
    const o = await org(admin, `a-${run}`);
    await org(outra, `o-${run}`);
    const inv = await mod.auth.api.createInvitation({
      headers: admin,
      body: {
        email: `l${run}@teste.dev`,
        role: "leitor",
        organizationId: o?.id as string,
      },
    });
    await mod.auth.api.acceptInvitation({
      headers: leitor,
      body: { invitationId: inv.id },
    });
    await mod.auth.api.setActiveOrganization({
      headers: leitor,
      body: { organizationId: o?.id as string },
    });
    contaId = (
      await call<{ id: string }>(
        mod.appRouter.tesouraria.conta.criar,
        {
          nome: "Banco",
          tipo: "corrente",
          saldoInicial: 0,
          dataSaldoInicial: "2026-01-01",
        },
        admin,
      )
    ).id;
  });

  test("import dedupes, suggests, reconciles, posts fees and undoes", async () => {
    const mov = (descricao: string, valor: number, data: string) =>
      call<{ id: string }>(
        mod.appRouter.tesouraria.movimento.lancar,
        {
          contaId,
          descricao,
          data,
          tipo: valor < 0 ? "saida" : "entrada",
          valor: Math.abs(valor),
        },
        admin,
      );
    const trigo = await mov("Pagamento: Trigo Bom", -31_200, "2026-12-09");
    await mov("Venda balcão", 50_000, "2026-12-02");

    const linhas = [
      {
        data: "2026-12-10",
        valor: -31_200,
        descricao: "BOLETO TRIGO BOM",
        fitid: "X1",
      },
      { data: "2026-12-05", valor: -4_590, descricao: "TARIFA PACOTE" },
      { data: "2026-12-05", valor: -4_590, descricao: "TARIFA PACOTE" },
      { data: "2026-12-12", valor: 9_990, descricao: "PIX RECEBIDO" },
    ];
    expect(await call(c().importar, { contaId, linhas }, admin)).toEqual({
      importadas: 4,
      duplicadas: 0,
    });
    // Same file again: nothing new, the two equal fees stay two.
    expect(await call(c().importar, { contaId, linhas }, admin)).toEqual({
      importadas: 0,
      duplicadas: 4,
    });

    let p = await call<Pendentes>(c().pendentes, { contaId }, leitor);
    expect(p.linhas).toHaveLength(4);
    const boleto = p.linhas.find((l) => l.descricao === "BOLETO TRIGO BOM");
    expect(boleto?.sugestoes.map((s) => s.id)).toEqual([trigo.id]);
    expect(p.movimentos.map((m) => m.descricao).sort()).toEqual([
      "Pagamento: Trigo Bom",
      "Venda balcão",
    ]);

    await expect(
      call(
        c().conciliar,
        { pares: [{ linhaId: boleto?.id, movimentoId: trigo.id }] },
        leitor,
      ),
    ).rejects.toThrow(/FORBIDDEN|Forbidden/i);
    const pix = p.linhas.find((l) => l.descricao === "PIX RECEBIDO");
    await expect(
      call(
        c().conciliar,
        { pares: [{ linhaId: pix?.id, movimentoId: trigo.id }] },
        admin,
      ),
    ).rejects.toThrow(/valores diferentes/);
    await call(
      c().conciliar,
      { pares: [{ linhaId: boleto?.id, movimentoId: trigo.id }] },
      admin,
    );
    await expect(
      call(
        c().conciliar,
        { pares: [{ linhaId: boleto?.id, movimentoId: trigo.id }] },
        admin,
      ),
    ).rejects.toThrow(/já foi tratada/);

    const [tarifa, tarifa2] = p.linhas.filter(
      (l) => l.descricao === "TARIFA PACOTE",
    );
    await call(
      c().lancar,
      { linhaId: tarifa?.id, descricao: "Tarifa bancária" },
      admin,
    );
    await call(c().ignorar, { linhaId: tarifa2?.id }, admin);

    p = await call<Pendentes>(c().pendentes, { contaId }, admin);
    expect(p.linhas.map((l) => l.descricao)).toEqual(["PIX RECEBIDO"]);
    expect([p.conciliadas, p.ignoradas]).toEqual([2, 1]);
    const [banco] = await call<{ saldo: number }[]>(
      mod.appRouter.tesouraria.conta.listar,
      {},
      admin,
    );
    expect(banco?.saldo).toBe(-31_200 + 50_000 - 4_590);

    // With every bank line handled, a system movement missing from the bank
    // still shows up.
    const pixId = p.linhas[0]?.id;
    await call(c().ignorar, { linhaId: pixId }, admin);
    p = await call<Pendentes>(c().pendentes, { contaId }, admin);
    expect(p.linhas).toEqual([]);
    expect(p.movimentos.map((m) => m.descricao)).toEqual(["Venda balcão"]);
    await call(c().desfazer, { linhaId: pixId }, admin);

    // Deleting a reconciled movement sends its line back to the queue.
    await call(
      mod.appRouter.tesouraria.movimento.excluir,
      { id: trigo.id },
      admin,
    );
    p = await call<Pendentes>(c().pendentes, { contaId }, admin);
    expect(p.linhas.map((l) => l.descricao).sort()).toEqual([
      "BOLETO TRIGO BOM",
      "PIX RECEBIDO",
    ]);

    await call(c().desfazer, { linhaId: tarifa2?.id }, admin);
    const h = await call<unknown[]>(
      c().historico,
      { contaId, situacao: "ignoradas" },
      admin,
    );
    expect(h).toEqual([]);
  });

  test("tenants stay isolated", async () => {
    const p = await call<Pendentes>(c().pendentes, { contaId }, outra);
    expect(p.linhas).toEqual([]);
    await expect(
      call(
        c().importar,
        {
          contaId,
          linhas: [{ data: "2026-12-01", valor: 100, descricao: "X" }],
        },
        outra,
      ),
    ).rejects.toThrow(/não encontrado/);
    const mine = await call<Pendentes>(c().pendentes, { contaId }, admin);
    await expect(
      call(c().ignorar, { linhaId: mine.linhas[0]?.id }, outra),
    ).rejects.toThrow(/não encontrado/);
  });
});
