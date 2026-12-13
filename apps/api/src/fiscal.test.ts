// Integration test: needs a migrated Postgres.
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;
const CNPJ = "11222333000181";

const nfe = (
  n: number,
  o: { emit: string; dest: string; icms: string; vProd: string },
) => {
  const chave = `352611${o.emit}55001${String(n).padStart(9, "0")}1${String(n).padStart(9, "0")}`;
  return {
    chave,
    xml: `<nfeProc><NFe><infNFe Id="NFe${chave}"><ide><mod>55</mod><serie>1</serie><nNF>${n}</nNF><dhEmi>2026-11-10T10:00:00-03:00</dhEmi><tpNF>1</tpNF></ide>
<emit><CNPJ>${o.emit}</CNPJ><xNome>Emitente</xNome></emit><dest><CNPJ>${o.dest}</CNPJ><xNome>Destino</xNome></dest>
<det nItem="1"><prod><xProd>Item</xProd><NCM>11010010</NCM><CFOP>5102</CFOP><vProd>${o.vProd}</vProd></prod><imposto><ICMS><ICMS00><CST>00</CST><vBC>${o.vProd}</vBC><vICMS>${o.icms}</vICMS></ICMS00></ICMS></imposto></det>
<total><ICMSTot><vBC>${o.vProd}</vBC><vICMS>${o.icms}</vICMS><vProd>${o.vProd}</vProd><vNF>${o.vProd}</vNF></ICMSTot></total></infNFe></NFe>
<protNFe><infProt><cStat>100</cStat></infProt></protNFe></nfeProc>`,
  };
};

describe.skipIf(!url)("fiscal", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `fi${Date.now()}`;
  let admin: Headers;
  let orgId: string;
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(admin),
    }) as Promise<O>;

  beforeAll(async () => {
    mod = await loadApp(url as string);
    admin = await mod.signUp(`a${run}@teste.dev`);
    const org = await mod.auth.api.createOrganization({
      headers: admin,
      body: { name: run, slug: run, cnpj: CNPJ, regimeTributario: "presumido" },
    });
    orgId = org?.id as string;
  });

  test("imports notes, computes taxes and launches the guide once", async () => {
    const f = mod.appRouter.fiscal;
    const venda = nfe(1, {
      emit: CNPJ,
      dest: "99888777000166",
      icms: "1800.00",
      vProd: "10000.00",
    });
    const compra = nfe(2, {
      emit: "99888777000166",
      dest: CNPJ,
      icms: "900.00",
      vProd: "5000.00",
    });
    const alheia = nfe(3, {
      emit: "99888777000166",
      dest: "00000000000191",
      icms: "1.00",
      vProd: "1.00",
    });
    const r = await call<{ situacao: string; erro?: string }[]>(f.importar, {
      arquivos: [
        { nome: "venda.xml", xml: venda.xml },
        { nome: "compra.xml", xml: compra.xml },
        { nome: "venda-de-novo.xml", xml: venda.xml },
        { nome: "alheia.xml", xml: alheia.xml },
        { nome: "lixo.xml", xml: "<a/>" },
      ],
    });
    expect(r.map((x) => x.situacao)).toEqual([
      "importada",
      "importada",
      "duplicada",
      "erro",
      "erro",
    ]);
    expect(r[3]?.erro).toMatch(/não é desta empresa/);

    const docs = await call<{ id: string; lado: string }[]>(f.listar, {
      mes: "2026-11",
    });
    expect(docs.map((d) => d.lado).sort()).toEqual(["entrada", "saida"]);
    expect(await call(f.itens, { id: docs[0]?.id })).toHaveLength(1);

    type Ap = {
      linhas: {
        tributo: string;
        debito: number;
        credito: number;
        aRecolher: number;
        guia: unknown;
      }[];
    };
    const icms = async () =>
      (await call<Ap>(f.apuracao, { mes: "2026-11" })).linhas.find(
        (l) => l.tributo === "icms",
      );
    expect(await icms()).toMatchObject({
      debito: 180000,
      credito: 90000,
      aRecolher: 90000,
      guia: null,
    });

    const guia = await call<{ id: string; valor: number; descricao: string }>(
      f.lancarGuia,
      { mes: "2026-11", tributo: "icms" },
    );
    expect(guia).toMatchObject({ valor: 90000, descricao: "ICMS 11/2026" });
    await expect(
      call(f.lancarGuia, { mes: "2026-11", tributo: "icms" }),
    ).rejects.toThrow(/já lançada/);
    // Cancelling the título frees the guide again.
    await call(mod.appRouter.pagar.cancelar, { id: guia.id });
    expect(
      (
        await call<{ id: string }>(f.lancarGuia, {
          mes: "2026-11",
          tributo: "icms",
        })
      ).id,
    ).not.toBe(guia.id);

    // Cancellation event: the sale leaves the books; the purchase credit carries.
    const cancel = `<procEventoNFe><evento><infEvento><chNFe>${venda.chave}</chNFe><tpEvento>110111</tpEvento></infEvento></evento><retEvento><infEvento><cStat>135</cStat></infEvento></retEvento></procEventoNFe>`;
    expect(
      (
        await call<{ situacao: string }[]>(f.importar, {
          arquivos: [{ nome: "c.xml", xml: cancel }],
        })
      )[0]?.situacao,
    ).toBe("cancelada");
    expect(await icms()).toMatchObject({
      debito: 0,
      credito: 90000,
      aRecolher: 0,
    });
  });

  test("add-on only: a paid plan without it cannot use fiscal", async () => {
    const { assinatura } = await import(
      "@gestor-financeiro/db/schema/abacatepay"
    );
    await mod.db.insert(assinatura).values({
      organizationId: orgId,
      plano: "empresarial",
      status: "ativa",
      abacatepayAssinaturaId: `subs_${run}`,
    });
    await expect(
      call(mod.appRouter.fiscal.apuracao, { mes: "2026-11" }),
    ).rejects.toThrow(/fora do plano/);
    await mod.db
      .update(assinatura)
      .set({ fiscal: true })
      .where(mod.eq(assinatura.organizationId, orgId));
    expect(
      await call(mod.appRouter.fiscal.apuracao, { mes: "2026-11" }),
    ).toMatchObject({ regime: "presumido" });
  });
});
