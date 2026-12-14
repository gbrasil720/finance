// Integration test: needs a migrated Postgres.
import { dvMod11 } from "@gestor-financeiro/auth/sped";
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;
const CNPJ = "11222333000181";

const nfe = (
  n: number,
  o: {
    emit: string;
    dest: string;
    icms: string;
    vProd: string;
    dia?: string;
  },
) => {
  const base = `352611${o.emit}55001${String(n).padStart(9, "0")}1${String(n).padStart(8, "0")}`;
  const chave = base + dvMod11(base);
  return {
    chave,
    xml: `<nfeProc><NFe><infNFe Id="NFe${chave}"><ide><mod>55</mod><serie>1</serie><nNF>${n}</nNF><dhEmi>${o.dia ?? "2026-11-10"}T10:00:00-03:00</dhEmi><tpNF>1</tpNF></ide>
<emit><CNPJ>${o.emit}</CNPJ><xNome>Emitente</xNome><enderEmit><xLgr>Rua A</xLgr><nro>1</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><UF>SP</UF></enderEmit></emit><dest><CNPJ>${o.dest}</CNPJ><xNome>Destino</xNome><enderDest><xLgr>Rua A</xLgr><nro>1</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><UF>SP</UF></enderDest></dest>
<det nItem="1"><prod><xProd>Item</xProd><NCM>11010010</NCM><CFOP>5102</CFOP><qCom>1.0000</qCom><vProd>${o.vProd}</vProd></prod><imposto><ICMS><ICMS00><CST>00</CST><vBC>${o.vProd}</vBC><vICMS>${o.icms}</vICMS></ICMS00></ICMS></imposto></det>
<total><ICMSTot><vBC>${o.vProd}</vBC><vICMS>${o.icms}</vICMS><vProd>${o.vProd}</vProd><vNF>${o.vProd}</vNF></ICMSTot></total></infNFe></NFe>
<protNFe><infProt><cStat>100</cStat></infProt></protNFe></nfeProc>`,
  };
};

const cte = (
  n: number,
  emit: string,
  dest: string,
  icms: string,
  dia = "2026-12-05",
) => {
  const base = `35${dia.slice(2, 4)}${dia.slice(5, 7)}${emit}57001${String(n).padStart(9, "0")}1${String(n).padStart(8, "0")}`;
  const chave = base + dvMod11(base);
  return {
    chave,
    xml: `<cteProc><CTe><infCte Id="CTe${chave}"><ide><CFOP>5353</CFOP><natOp>Frete</natOp><mod>57</mod><serie>1</serie><nCT>${n}</nCT><dhEmi>${dia}T10:00:00-03:00</dhEmi><tpCTe>0</tpCTe><cMunIni>3550308</cMunIni><cMunFim>3304557</cMunFim><toma3><toma>3</toma></toma3></ide>
<emit><CNPJ>${emit}</CNPJ><xNome>Transportadora</xNome><enderEmit><xLgr>Rua A</xLgr><nro>1</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><UF>SP</UF></enderEmit></emit><rem><CNPJ>00000000000191</CNPJ><xNome>Rem</xNome></rem><dest><CNPJ>${dest}</CNPJ><xNome>Tomador</xNome></dest>
<vPrest><vTPrest>1000.00</vTPrest></vPrest><imp><ICMS><ICMS00><CST>00</CST><vBC>1000.00</vBC><vICMS>${icms}</vICMS></ICMS00></ICMS>
<IBSCBS><CST>000</CST><gIBSCBS><vBC>1000.00</vBC><gIBSUF><pIBSUF>0.1000</pIBSUF></gIBSUF><vIBS>1.00</vIBS><gCBS><pCBS>0.9000</pCBS><vCBS>9.00</vCBS></gCBS></gIBSCBS></IBSCBS></imp></infCte></CTe>
<protCTe><infProt><cStat>100</cStat></infProt></protCTe></cteProc>`,
  };
};

const nfse = (
  n: number,
  o: {
    prest: string;
    toma: string;
    tpRet: string;
    vServ: string;
    iss: string;
    mes?: string;
    desc?: string;
    pis?: string;
    cofins?: string;
    subst?: string;
  },
) => {
  const chave = `3550308${o.prest}${String(n).padStart(29, "0")}`;
  return {
    chave,
    xml: `<NFSe><infNFSe Id="NFS${chave}"><nNFSe>${n}</nNFSe><cLocIncid>3550308</cLocIncid><xLocIncid>São Paulo</xLocIncid><cStat>100</cStat>
<emit><CNPJ>${o.prest}</CNPJ><xNome>Prestador</xNome></emit><valores><vBC>${o.vServ}</vBC><pAliqAplic>5.00</pAliqAplic><vISSQN>${o.iss}</vISSQN></valores>
<DPS><infDPS><serie>900</serie><dhEmi>${o.mes ?? "2026-10"}-08T10:00:00-03:00</dhEmi><dCompet>${o.mes ?? "2026-10"}-05</dCompet>${o.subst ? `<subst><chSubstda>${o.subst}</chSubstda></subst>` : ""}<prest><CNPJ>${o.prest}</CNPJ></prest><toma><CNPJ>${o.toma}</CNPJ><xNome>Tomador</xNome><end><endNac><cMun>3304557</cMun></endNac><xLgr>Rua C</xLgr></end></toma>
<serv><cServ><cTribNac>170101</cTribNac><xDescServ>Assessoria</xDescServ></cServ></serv>
<valores><vServPrest><vServ>${o.vServ}</vServ></vServPrest>${o.desc ? `<vDescCondIncond><vDescIncond>${o.desc}</vDescIncond></vDescCondIncond>` : ""}<trib><tribMun><tpRetISSQN>${o.tpRet}</tpRetISSQN></tribMun>
<tribFed>${o.pis ? `<piscofins><vPis>${o.pis}</vPis><vCofins>${o.cofins}</vCofins><tpRetPisCofins>1</tpRetPisCofins></piscofins>` : ""}<vRetIRRF>1.50</vRetIRRF></tribFed></trib></valores></infDPS></DPS></infNFSe></NFSe>`,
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
      dest: "99888777000100",
      icms: "1800.00",
      vProd: "10000.00",
    });
    const compra = nfe(2, {
      emit: "99888777000100",
      dest: CNPJ,
      icms: "900.00",
      vProd: "5000.00",
    });
    const alheia = nfe(3, {
      emit: "99888777000100",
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

    // Supplier with an alphanumeric CNPJ: key and document keep the letters.
    const alfa = nfe(9, {
      emit: "A1B2C3D4000193",
      dest: CNPJ,
      icms: "0.00",
      vProd: "1.00",
      dia: "2026-07-10",
    });
    const [ra] = await call<{ situacao: string }[]>(f.importar, {
      arquivos: [{ nome: "alfa.xml", xml: alfa.xml }],
    });
    expect(ra?.situacao).toBe("importada");
    const [doc] = await call<{ chave: string; lado: string }[]>(f.listar, {
      mes: "2026-07",
    });
    expect(doc).toMatchObject({ chave: alfa.chave, lado: "entrada" });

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

  test("CT-e: tomador takes cost and ICMS credit, transportadora revenue and debit; CBS/IBS informative", async () => {
    // Own company, so December stays clean for the other tests.
    const h = await mod.signUp(`t${run}@teste.dev`);
    await mod.auth.api.createOrganization({
      headers: h,
      body: {
        name: `Frete ${run}`,
        slug: `t${run}`,
        cnpj: CNPJ,
        regimeTributario: "presumido",
      },
    });
    const call = async <O = unknown>(
      fn: Parameters<typeof mod.call>[0],
      input: unknown,
    ) =>
      mod.call(fn, input as never, {
        context: await mod.ctx(h),
      }) as Promise<O>;
    const f = mod.appRouter.fiscal;
    const tomado = cte(1, "99888777000100", CNPJ, "120.00");
    const emitido = cte(2, CNPJ, "99888777000100", "70.00");
    const alheio = cte(3, "99888777000100", "55444333000122", "1.00");
    const r = await call<{ situacao: string; lado?: string; erro?: string }[]>(
      f.importar,
      {
        arquivos: [
          { nome: "tomado.xml", xml: tomado.xml },
          { nome: "emitido.xml", xml: emitido.xml },
          { nome: "alheio.xml", xml: alheio.xml },
        ],
      },
    );
    expect(r.map((x) => x.lado ?? x.erro)).toEqual([
      "entrada",
      "saida",
      "CT-e não é desta empresa",
    ]);
    const docs = await call<{ modelo: string; cbs: number }[]>(f.listar, {
      mes: "2026-12",
    });
    expect(docs.map((d) => [d.modelo, d.cbs])).toEqual([
      ["57", 900],
      ["57", 900],
    ]);

    type Ap = {
      linhas: { tributo: string; debito: number; credito: number }[];
      reforma: {
        informativo: boolean;
        linhas: { tributo: string; debito: number; credito: number }[];
      };
    };
    const ap = await call<Ap>(f.apuracao, { mes: "2026-12" });
    expect(ap.linhas.find((l) => l.tributo === "icms")).toMatchObject({
      debito: 7000,
      credito: 12000,
    });
    // Presumido: freight issued is revenue for PIS (0.65% of 1000.00).
    expect(ap.linhas.find((l) => l.tributo === "pis")).toMatchObject({
      debito: 650,
    });
    expect(ap.reforma).toMatchObject({
      informativo: true,
      linhas: [
        { tributo: "cbs", debito: 900, credito: 900 },
        { tributo: "ibs", debito: 100, credito: 100 },
      ],
    });

    // A CT-e follows the accountant's class like any note item.
    const tomadoId = (
      await call<{ id: string; lado: string }[]>(f.listar, {
        mes: "2026-12",
        lado: "entrada",
      })
    )[0]?.id as string;
    const [frete] = await call<{ id: string }[]>(f.itens, { id: tomadoId });
    const reclassificar = (classe: "outro" | null) =>
      call(f.reclassificar, { id: frete?.id, classe, incluiTotal: null });
    await reclassificar("outro");
    expect(
      (await call<Ap>(f.apuracao, { mes: "2026-12" })).linhas.find(
        (l) => l.tributo === "icms",
      )?.credito,
    ).toBe(0);
    await reclassificar(null);

    // Notes imported before IBS/CBS were read: importing again fills them.
    const { documentoFiscal, documentoItem } = await import(
      "@gestor-financeiro/db/schema/fiscal"
    );
    await mod.db
      .update(documentoFiscal)
      .set({ ibs: 0, cbs: 0 })
      .where(mod.eq(documentoFiscal.chave, tomado.chave));
    await mod.db
      .update(documentoItem)
      .set({ ibsCbsBase: 0, pCbs: 0, ibs: 0, cbs: 0 })
      .where(mod.eq(documentoItem.documentoId, tomadoId));
    expect(
      (
        await call<{ situacao: string }[]>(f.importar, {
          arquivos: [{ nome: "de-novo.xml", xml: tomado.xml }],
        })
      )[0]?.situacao,
    ).toBe("duplicada");
    expect(await call(f.itens, { id: tomadoId })).toEqual([
      expect.objectContaining({
        ibsCbsBase: 100000,
        pCbs: 0.9,
        cbs: 900,
        ibs: 100,
        // Everything else stays as it was.
        icms: 12000,
        classe: null,
      }),
    ]);
    expect(
      (await call<Ap>(f.apuracao, { mes: "2026-12" })).reforma.linhas[0],
    ).toMatchObject({ credito: 900 });

    // CT-e cancellation: the freight taken leaves the books.
    const cancel = `<procEventoCTe><eventoCTe><infEvento><tpEvento>110111</tpEvento><chCTe>${tomado.chave}</chCTe></infEvento></eventoCTe><retEventoCTe><infEvento><cStat>135</cStat></infEvento></retEventoCTe></procEventoCTe>`;
    expect(
      (
        await call<{ situacao: string }[]>(f.importar, {
          arquivos: [{ nome: "c.xml", xml: cancel }],
        })
      )[0]?.situacao,
    ).toBe("cancelada");
    const depois = await call<Ap>(f.apuracao, { mes: "2026-12" });
    expect(depois.linhas.find((l) => l.tributo === "icms")?.credito).toBe(0);
    expect(depois.reforma.linhas[0]?.credito).toBe(0);
  });

  test("NFS-e: ISS by município, services in PIS/COFINS, ISS guide", async () => {
    const f = mod.appRouter.fiscal;
    const OUTRO = "99888777000100";
    const prestada = nfse(1, {
      prest: CNPJ,
      toma: OUTRO,
      tpRet: "1",
      vServ: "1000.00",
      iss: "50.00",
    });
    const r = await call<{ situacao: string; modelo?: string }[]>(f.importar, {
      arquivos: [
        { nome: "p.xml", xml: prestada.xml },
        // Withheld by our client: not ours to pay.
        {
          nome: "pr.xml",
          xml: nfse(2, {
            prest: CNPJ,
            toma: OUTRO,
            tpRet: "2",
            vServ: "2000.00",
            iss: "100.00",
          }).xml,
        },
        // Taken from a supplier, withheld by us: we pay as substituto.
        {
          nome: "t.xml",
          xml: nfse(3, {
            prest: OUTRO,
            toma: CNPJ,
            tpRet: "2",
            vServ: "400.00",
            iss: "20.00",
          }).xml,
        },
        { nome: "p2.xml", xml: prestada.xml },
      ],
    });
    expect(r.map((x) => `${x.situacao}:${x.modelo}`)).toEqual([
      "importada:nfse",
      "importada:nfse",
      "importada:nfse",
      "duplicada:nfse",
    ]);
    const docs = await call<
      {
        modelo: string;
        lado: string;
        retencaoIss: string;
        irrfRetido: number;
      }[]
    >(f.listar, { mes: "2026-10" });
    expect(docs).toHaveLength(3);
    expect(docs[0]).toMatchObject({ modelo: "nfse", irrfRetido: 150 });

    type Ap = {
      linhas: { tributo: string; debito: number }[];
      iss: {
        tributo: string;
        municipio: string;
        aRecolher: number;
        vencimento: string;
        guia: unknown;
      }[];
    };
    const ap = () => call<Ap>(f.apuracao, { mes: "2026-10" });
    const a = await ap();
    expect(a.iss).toEqual([
      expect.objectContaining({
        tributo: "iss",
        municipio: "3550308",
        aRecolher: 5000,
        vencimento: "2026-11-10",
        guia: null,
      }),
      expect.objectContaining({ tributo: "iss_retido", aRecolher: 2000 }),
    ]);
    // Presumido PIS 0.65% on 3000.00 of services rendered.
    expect(a.linhas.find((l) => l.tributo === "pis")?.debito).toBe(1950);

    await expect(
      call(f.lancarGuia, { mes: "2026-10", tributo: "iss" }),
    ).rejects.toThrow();
    const guia = await call<{ valor: number; descricao: string }>(
      f.lancarGuia,
      { mes: "2026-10", tributo: "iss", municipio: "3550308" },
    );
    expect(guia).toMatchObject({
      valor: 5000,
      descricao: "ISS 10/2026 São Paulo",
    });
    await expect(
      call(f.lancarGuia, {
        mes: "2026-10",
        tributo: "iss",
        municipio: "3550308",
      }),
    ).rejects.toThrow(/já lançada/);
    // The withheld one is a separate guide for the same município.
    expect(
      await call(f.lancarGuia, {
        mes: "2026-10",
        tributo: "iss_retido",
        municipio: "3550308",
      }),
    ).toMatchObject({ valor: 2000 });

    // Cancellation: the service leaves the ISS and the PIS base.
    const cancel = `<evento><infEvento><pedRegEvento><infPedReg><chNFSe>${prestada.chave}</chNFSe><e101101><xDesc>Cancelamento</xDesc></e101101></infPedReg></pedRegEvento></infEvento></evento>`;
    expect(
      (
        await call<{ situacao: string }[]>(f.importar, {
          arquivos: [{ nome: "c.xml", xml: cancel }],
        })
      )[0]?.situacao,
    ).toBe("cancelada");
    const b = await ap();
    expect(b.iss.map((l) => l.tributo)).toEqual(["iss_retido"]);
    expect(b.linhas.find((l) => l.tributo === "pis")?.debito).toBe(1300);
  });

  test("NFS-e: withheld PIS/COFINS, discount, substitution, stale guide", async () => {
    const f = mod.appRouter.fiscal;
    const mes = "2026-09";
    const base = { prest: CNPJ, toma: "99888777000100", tpRet: "1", mes };
    const importar = (...xs: string[]) =>
      call<{ situacao: string; aviso?: string }[]>(f.importar, {
        arquivos: xs.map((xml, i) => ({ nome: `${i}.xml`, xml })),
      });
    type Linha = {
      tributo: string;
      debito: number;
      retido: number;
      aRecolher: number;
      guia: { divergente: boolean } | null;
    };
    const linha = async (t: string) =>
      (await call<{ linhas: Linha[] }>(f.apuracao, { mes })).linhas.find(
        (l) => l.tributo === t,
      );

    // 10000.00 less 1000.00 unconditional discount; tomador withheld
    // PIS 30.00 and COFINS 100.00.
    await importar(
      nfse(20, {
        ...base,
        vServ: "10000.00",
        iss: "0.00",
        desc: "1000.00",
        pis: "30.00",
        cofins: "100.00",
      }).xml,
    );
    // PIS 0.65% of 9000.00 = 58.50, less 30.00 withheld.
    expect(await linha("pis")).toMatchObject({
      debito: 5850,
      retido: 3000,
      aRecolher: 2850,
    });
    expect(await linha("cofins")).toMatchObject({
      debito: 27000,
      retido: 10000,
      aRecolher: 17000,
    });
    await call(f.lancarGuia, { mes, tributo: "pis" });
    expect((await linha("pis"))?.guia?.divergente).toBe(false);

    // Substitute first: the original is not here yet, so it is noted, and
    // the original comes in already cancelled.
    const original = nfse(21, { ...base, vServ: "2000.00", iss: "0.00" });
    const subst = nfse(22, {
      ...base,
      vServ: "1500.00",
      iss: "0.00",
      subst: original.chave,
    });
    const [s1] = await importar(subst.xml);
    expect(s1?.aviso).toMatch(/ainda não foi importada/);
    const [o1] = await importar(original.xml);
    expect(o1).toMatchObject({ situacao: "importada" });
    expect(o1?.aviso).toMatch(/entrou cancelada/);

    // Original first, then the substitute: the original is cancelled.
    const antes = nfse(23, { ...base, vServ: "100.00", iss: "0.00" });
    await importar(antes.xml);
    await importar(
      nfse(24, { ...base, vServ: "100.00", iss: "0.00", subst: antes.chave })
        .xml,
    );
    const docs = await call<{ chave: string; canceladaEm: unknown }[]>(
      f.listar,
      { mes },
    );
    const cancelada = (ch: string) =>
      Boolean(docs.find((d) => d.chave === ch)?.canceladaEm);
    expect([original.chave, antes.chave].map(cancelada)).toEqual([true, true]);
    expect(cancelada(subst.chave)).toBe(false);

    // Revenue 9000 + 1500 + 100: PIS 68.90 - 30.00. The guide of 28.50 is
    // now stale.
    expect(await linha("pis")).toMatchObject({
      aRecolher: 3890,
      guia: expect.objectContaining({ divergente: true }),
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

  test("the accountant reclassifies items until a guide is launched", async () => {
    const f = mod.appRouter.fiscal;
    const dia = "2026-12-10";
    const venda = nfe(20, {
      emit: CNPJ,
      dest: "99888777000100",
      icms: "180.00",
      vProd: "1000.00",
      dia,
    });
    const compra = nfe(21, {
      emit: "99888777000100",
      dest: CNPJ,
      icms: "90.00",
      vProd: "500.00",
      dia,
    });
    await call(f.importar, {
      arquivos: [
        { nome: "v.xml", xml: venda.xml },
        { nome: "c.xml", xml: compra.xml },
      ],
    });
    type Item = {
      id: string;
      classe: string | null;
      sugerida: string;
      incluiTotalAjuste: boolean | null;
    };
    const item = async (mes: string, lado: string) => {
      const docs = await call<{ id: string }[]>(f.listar, { mes, lado });
      return (await call<Item[]>(f.itens, { id: docs[0]?.id }))[0] as Item;
    };
    const linha = async (tributo: string) =>
      (
        await call<{
          linhas: { tributo: string; debito: number; credito: number }[];
        }>(f.apuracao, { mes: "2026-12" })
      ).linhas.find((l) => l.tributo === tributo);
    const vendido = await item("2026-12", "saida");
    const comprado = await item("2026-12", "entrada");
    expect(comprado).toMatchObject({ classe: null, sugerida: "credito" });
    expect(await linha("icms")).toMatchObject({ debito: 18000, credito: 9000 });

    // Used by the company itself: no credit.
    expect(
      await call(f.reclassificar, {
        id: comprado.id,
        classe: "outro",
        incluiTotal: null,
      }),
    ).toMatchObject({ classe: "outro", sugerida: "credito" });
    expect(await linha("icms")).toMatchObject({ credito: 0 });
    await expect(
      call(f.reclassificar, {
        id: comprado.id,
        classe: "receita",
        incluiTotal: null,
      }),
    ).rejects.toThrow(/inválida para nota de entrada/);

    // An old note without indTot: the item stays out of the revenue base.
    await call(f.reclassificar, {
      id: vendido.id,
      classe: null,
      incluiTotal: false,
    });
    expect(await linha("pis")).toMatchObject({ debito: 0 });
    expect(await item("2026-12", "saida")).toMatchObject({
      incluiTotalAjuste: false,
    });
    // null goes back to the XML / CFOP.
    for (const id of [vendido.id, comprado.id]) {
      await call(f.reclassificar, { id, classe: null, incluiTotal: null });
    }
    expect(await linha("pis")).toMatchObject({ debito: 650 });
    expect(await linha("icms")).toMatchObject({ credito: 9000 });

    // A launched guide of the month (or a later one) blocks it.
    const guia = await call<{ id: string }>(f.lancarGuia, {
      mes: "2026-12",
      tributo: "pis",
    });
    const reclassificar = (id: string) =>
      call(f.reclassificar, { id, classe: "outro", incluiTotal: null });
    await expect(reclassificar(comprado.id)).rejects.toThrow(
      /Cancele antes as guias já lançadas de 12\/2026/,
    );
    const novembro = await item("2026-11", "entrada");
    await expect(reclassificar(novembro.id)).rejects.toThrow(
      /11\/2026, 12\/2026/,
    );
    await call(mod.appRouter.pagar.cancelar, { id: guia.id });
    await expect(reclassificar(comprado.id)).resolves.toBeTruthy();

    // Cancelled notes stay as they are.
    const cancelada = await item("2026-11", "saida");
    await expect(
      call(f.reclassificar, {
        id: cancelada.id,
        classe: "outro",
        incluiTotal: null,
      }),
    ).rejects.toThrow(/Nota cancelada/);

    const { auditLog } = await import("@gestor-financeiro/db/schema/audit");
    const logs = await mod.db
      .select()
      .from(auditLog)
      .where(mod.eq(auditLog.entityId, comprado.id));
    expect(logs.map((l) => l.action)).toContain("reclassificar");
  });

  test("SPED files: company data required, structure and totals", async () => {
    const h = await mod.signUp(`s${run}@teste.dev`);
    const org = await mod.auth.api.createOrganization({
      headers: h,
      body: {
        name: `Pão ${run}`,
        slug: `s${run}`,
        cnpj: CNPJ,
        regimeTributario: "presumido",
      },
    });
    const c = async <O = unknown>(
      fn: Parameters<typeof mod.call>[0],
      input: unknown,
    ) =>
      mod.call(fn, input as never, {
        context: await mod.ctx(h),
      }) as Promise<O>;
    const f = mod.appRouter.fiscal;
    await c(f.importar, {
      arquivos: [
        nfe(11, {
          emit: CNPJ,
          dest: "99888777000100",
          icms: "1800.00",
          vProd: "10000.00",
        }),
        nfe(12, {
          emit: "99888777000100",
          dest: CNPJ,
          icms: "900.00",
          vProd: "5000.00",
        }),
        // CT-e: D100/D190 (ICMS/IPI) and D100/D101/D105 (Contribuições).
        cte(13, "99888777000100", CNPJ, "60.00", "2026-11-12"),
      ].map((n, i) => ({ nome: `${i}.xml`, xml: n.xml })),
    });
    const baixar = async (arquivo: string) =>
      new Uint8Array(
        await (
          await c<File>(f.sped, { mes: "2026-11", arquivo })
        ).arrayBuffer(),
      );
    await expect(baixar("icms-ipi")).rejects.toThrow(
      /Complete o cadastro da empresa: UF, Inscrição estadual/,
    );
    type Pend = { tipo: string; acao: string; mensagem: string }[];
    const pendencias = (arquivo: string) =>
      c<Pend>(f.spedPendencias, { mes: "2026-11", arquivo });
    expect(await pendencias("contribuicoes")).toEqual([
      {
        tipo: "bloqueio",
        acao: "empresa",
        mensagem: expect.stringContaining("Município do contador (IBGE)"),
      },
    ]);

    const atualizar = (data: Record<string, string>) =>
      mod.auth.api.updateOrganization({
        headers: h,
        body: { organizationId: org?.id as string, data: data as never },
      });
    await expect(atualizar({ uf: "XX" })).rejects.toThrow(/UF inválido/);
    await atualizar({
      uf: "sp",
      inscricaoEstadual: "123.456.789.012",
      codigoMunicipio: "3550308",
      cep: "01001-000",
      endereco: "Praça da Sé",
      numero: "1",
      bairro: "Sé",
      contadorNome: "Ana Contadora",
      contadorCpf: "529.982.247-25",
      contadorCrc: "SP 123456",
      contadorEmail: "ana@contab.dev",
      contadorCodigoMunicipio: "3550308",
    });
    expect(await pendencias("icms-ipi")).toEqual([]);

    const linhas = (bytes: Uint8Array) =>
      new TextDecoder("latin1")
        .decode(bytes)
        .split("\r\n")
        .filter(Boolean)
        .map((l) => l.slice(1, -1).split("|"));
    const confere = (regs: string[][]) => {
      expect(regs.at(-1)).toEqual(["9999", String(regs.length)]);
      const conta = new Map<string, number>();
      for (const [r] of regs) conta.set(r ?? "", (conta.get(r ?? "") ?? 0) + 1);
      expect(
        new Map(
          regs.filter(([r]) => r === "9900").map(([, r, n]) => [r, Number(n)]),
        ),
      ).toEqual(conta);
    };
    type Ap = { linhas: { tributo: string; aRecolher: number }[] };
    const ap = await c<Ap>(f.apuracao, { mes: "2026-11" });
    const aRecolher = (t: string) =>
      (ap.linhas.find((l) => l.tributo === t)?.aRecolher ?? 0) / 100;
    const brl = (n: number) => n.toFixed(2).replace(".", ",");

    const icms = await baixar("icms-ipi");
    // Latin-1: "ã" is one byte (0xe3), not UTF-8's two.
    expect(icms.includes(0xe3)).toBe(true);
    expect([...icms].some((b) => b === 0xc3)).toBe(false);
    const ri = linhas(icms);
    confere(ri);
    expect(ri[0]?.slice(0, 2)).toEqual(["0000", "020"]);
    expect(ri[0]?.slice(8, 11)).toEqual(["SP", "123456789012", "3550308"]);
    expect(ri.find(([r]) => r === "E110")?.[12]).toBe(brl(aRecolher("icms")));
    expect(ri.filter(([r]) => r === "C100")).toHaveLength(2);
    const d100 = ri.find(([r]) => r === "D100");
    expect(d100?.slice(1, 6)).toEqual(["0", "1", "99888777000100", "57", "00"]);
    expect(d100?.slice(-2)).toEqual(["3550308", "3304557"]);
    // Credits of C190 + D190 (the CT-e's 60,00) are E110's.
    const credito = ri
      .filter(
        ([r, , cfop]) =>
          (r === "C190" || r === "D190") && /^[123]/.test(cfop ?? ""),
      )
      .reduce((t, r) => t + Number(r[6]?.replace(",", ".")), 0);
    expect(credito).toBe(960);
    expect(ri.find(([r]) => r === "E110")?.[5]).toBe("960,00");

    const rc = linhas(await baixar("contribuicoes"));
    confere(rc);
    const m200 = rc.find(([r]) => r === "M200");
    expect(m200?.[12]).toBe(brl(aRecolher("pis")));
    expect(rc.find(([r]) => r === "M600")?.[12]).toBe(brl(aRecolher("cofins")));
    expect(aRecolher("pis")).toBe(65); // 0,65% of 10.000,00

    // NFS-e: block A (A100/A170) with the same revenue M200 takes from the
    // apuração; the CT-e taken goes in D100/D101 without credit (Presumido).
    await c(f.importar, {
      arquivos: [
        {
          nome: "s.xml",
          xml: nfse(90, {
            prest: CNPJ,
            toma: "99888777000100",
            tpRet: "1",
            vServ: "1000.00",
            iss: "50.00",
            mes: "2026-11",
          }).xml,
        },
      ],
    });
    const rs = linhas(await baixar("contribuicoes"));
    confere(rs);
    expect(rs.filter(([r]) => r === "C100")).toHaveLength(2);
    expect(rs.filter(([r]) => r === "A100")).toHaveLength(1);
    // DT_DOC: the issue date; DT_EXE_SERV: the competência.
    expect(rs.find(([r]) => r === "A100")?.slice(9, 11)).toEqual([
      "08112026",
      "05112026",
    ]);
    expect(rs.find(([r]) => r === "A170")?.slice(8, 12)).toEqual([
      "01",
      "1000,00",
      "0,6500",
      "6,50",
    ]);
    // Presumido takes no freight credit: no D100 in this file.
    expect(rs.filter(([r]) => r === "D100")).toHaveLength(0);
    expect(rs.find(([r]) => r === "M200")?.[12]).toBe("71,50"); // 0,65% of 11.000

    // Documents imported before 0036: the SPED names the CT-e to import
    // again, and importing the same XML fills the route and the address.
    const { documentoFiscal } = await import(
      "@gestor-financeiro/db/schema/fiscal"
    );
    const { and } = await import("drizzle-orm");
    const daOrg = (chave: string) =>
      and(
        mod.eq(documentoFiscal.organizationId, org?.id as string),
        mod.eq(documentoFiscal.chave, chave),
      );
    const frete = cte(13, "99888777000100", CNPJ, "60.00", "2026-11-12");
    const servico = nfse(90, {
      prest: CNPJ,
      toma: "99888777000100",
      tpRet: "1",
      vServ: "1000.00",
      iss: "50.00",
      mes: "2026-11",
    });
    await mod.db
      .update(documentoFiscal)
      .set({ transporte: null })
      .where(daOrg(frete.chave));
    await mod.db
      .update(documentoFiscal)
      .set({ participante: null, emitidaEm: null })
      .where(daOrg(servico.chave));
    await expect(baixar("icms-ipi")).rejects.toThrow(
      /Importe de novo o XML destes CT-e para ler o trajeto e o frete: 13/,
    );
    await c(f.importar, {
      arquivos: [
        { nome: "c.xml", xml: frete.xml },
        { nome: "s.xml", xml: servico.xml },
      ],
    });
    const [lido] = await mod.db
      .select()
      .from(documentoFiscal)
      .where(daOrg(servico.chave));
    expect(lido?.participante?.codigoMunicipio).toBe("3304557");
    expect(lido?.emitidaEm).toBe("2026-11-08");
    confere(linhas(await baixar("icms-ipi")));
  });

  test("Simples: NFS-e prestadas are service revenue in the DAS and the RBT12", async () => {
    const SIMPLES = "11444777000161";
    const dono = await mod.signUp(`ns${run}@teste.dev`);
    await mod.auth.api.createOrganization({
      headers: dono,
      body: {
        name: `ns${run}`,
        slug: `ns${run}`,
        cnpj: SIMPLES,
        regimeTributario: "simples",
      },
    });
    const f = mod.appRouter.fiscal;
    const c = async <O = unknown>(
      fn: Parameters<typeof mod.call>[0],
      input: unknown,
    ) =>
      mod.call(fn, input as never, {
        context: await mod.ctx(dono),
      }) as Promise<O>;
    await c(f.salvarConfig, {
      anexo: 1,
      anexoServico: 3,
      fatorR: false,
      folha12: null,
      rbt12Ajuste: 0,
      referencia: null,
      atividadeMei: "comercio",
    });
    const base = { mes: "2026-08", iss: "200.00", vServ: "10000.00" };
    await c(f.importar, {
      arquivos: [
        nfse(91, { ...base, prest: SIMPLES, toma: CNPJ, tpRet: "1" }),
        // Withheld by the company as tomador: due even in the Simples.
        nfse(92, { ...base, prest: CNPJ, toma: SIMPLES, tpRet: "2" }),
      ].map((n, i) => ({ nome: `${i}.xml`, xml: n.xml })),
    });
    type Ap = {
      das: {
        receitaMes: number;
        rbt12: number;
        parcelas: { tipo: string; anexo: number }[];
      };
      iss: { tributo: string }[];
    };
    const ago = await c<Ap>(f.apuracao, { mes: "2026-08" });
    expect(ago.das.receitaMes).toBe(1_000_000);
    expect(ago.das.parcelas).toEqual([
      expect.objectContaining({ tipo: "servico", anexo: 3 }),
    ]);
    // Own ISS is inside the DAS; only the withheld one is a guide.
    expect(ago.iss.map((l) => l.tributo)).toEqual(["iss_retido"]);
    // RBT12 of September counts August's services, annualized as the only
    // month of activity (LC 123 art. 18 §2º): 10.000 × 12.
    expect((await c<Ap>(f.apuracao, { mes: "2026-09" })).das.rbt12).toBe(
      12_000_000,
    );
  });

  test("Simples and MEI: the DAS of the month, launched once", async () => {
    const SIMPLES = "11444777000161";
    const dono = await mod.signUp(`d${run}@teste.dev`);
    const org = await mod.auth.api.createOrganization({
      headers: dono,
      body: {
        name: `d${run}`,
        slug: `d${run}`,
        cnpj: SIMPLES,
        regimeTributario: "simples",
      },
    });
    const { organization } = await import("@gestor-financeiro/db/schema/auth");
    const f = mod.appRouter.fiscal;
    const c = async <O = unknown>(
      fn: Parameters<typeof mod.call>[0],
      input: unknown,
    ) =>
      mod.call(fn, input as never, {
        context: await mod.ctx(dono),
      }) as Promise<O>;

    // 500.000 of revenue in the 12 months, outside the notes; 50.000 now.
    await c(f.salvarConfig, {
      anexo: 1,
      anexoServico: null,
      fatorR: false,
      folha12: null,
      rbt12Ajuste: 50_000_000,
      referencia: "2026-11",
      atividadeMei: "comercio",
    });
    // Fator R only makes sense for the anexos III and V.
    await expect(
      c(f.salvarConfig, {
        anexo: 1,
        anexoServico: null,
        fatorR: true,
        folha12: null,
        rbt12Ajuste: 0,
        referencia: null,
        atividadeMei: "comercio",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // The setup is a company setting: a financeiro member cannot change it.
    const fin = await mod.signUp(`f${run}@teste.dev`);
    const { member } = await import("@gestor-financeiro/db/schema/auth");
    const [u] = await mod.db
      .select({ id: mod.user.id })
      .from(mod.user)
      .where(mod.eq(mod.user.email, `f${run}@teste.dev`));
    await mod.db.insert(member).values({
      id: `m${run}`,
      organizationId: org?.id as string,
      userId: u?.id as string,
      role: "financeiro",
      createdAt: new Date(),
    });
    await mod.auth.api.setActiveOrganization({
      headers: fin,
      body: { organizationId: org?.id as string },
    });
    // The financeiro member reads it (active company set), but cannot save.
    await mod.call(f.config, {}, { context: await mod.ctx(fin) });
    await expect(
      mod.call(
        f.salvarConfig,
        {
          anexo: 2,
          anexoServico: null,
          fatorR: false,
          folha12: null,
          rbt12Ajuste: 0,
          referencia: null,
          atividadeMei: "comercio",
        },
        { context: await mod.ctx(fin) },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await c(f.config, {})).toMatchObject({
      anexo: 1,
      referencia: "2026-11",
    });
    await c(f.importar, {
      arquivos: [
        {
          nome: "v.xml",
          xml: nfe(7, {
            emit: SIMPLES,
            dest: "99888777000100",
            icms: "0",
            vProd: "50000.00",
          }).xml,
        },
      ],
    });
    type Ap = {
      linhas: unknown;
      das: { tipo: string; valor: number; guia: unknown } & Record<
        string,
        unknown
      >;
    };
    const ap = await c<Ap>(f.apuracao, { mes: "2026-11" });
    expect(ap.linhas).toBeNull();
    // RBT12 500.000, anexo I faixa 3: 6,728% of 50.000 = 3.364,00
    expect(ap.das).toMatchObject({
      tipo: "simples",
      rbt12: 50_000_000,
      receitaMes: 5_000_000,
      valor: 336_400,
      vencimento: "2026-12-20",
      guia: null,
    });

    const guia = await c<{
      id: string;
      valor: number;
      descricao: string;
      vencimento: string;
    }>(f.lancarGuia, { mes: "2026-11", tributo: "das" });
    expect(guia).toMatchObject({
      valor: 336_400,
      descricao: "DAS 11/2026",
      vencimento: "2026-12-20",
    });
    await expect(
      c(f.lancarGuia, { mes: "2026-11", tributo: "das" }),
    ).rejects.toThrow(/já lançada/);
    await expect(
      c(f.lancarGuia, { mes: "2026-11", tributo: "icms" }),
    ).rejects.toThrow(/não apurado/);
    expect((await c<Ap>(f.apuracao, { mes: "2026-11" })).das.guia).toBeTruthy();

    // A CT-e issued is freight revenue: anexo III without ISS plus the ICMS
    // of the anexo I (art. 18 §5º-E). IBS/CBS stay informative-only (none).
    await c(f.importar, {
      arquivos: [
        {
          nome: "frete.xml",
          xml: cte(8, SIMPLES, "99888777000100", "0", "2026-11-15").xml,
        },
      ],
    });
    const comFrete = await c<Ap & { reforma: unknown }>(f.apuracao, {
      mes: "2026-11",
    });
    expect(comFrete.reforma).toBeNull();
    // 1.000 × (9,972% × 67,5% + 6,728% × 33,5%) = 89,85
    expect(comFrete.das.parcelas).toEqual([
      expect.objectContaining({ tipo: "mercadoria", valor: 336_400 }),
      expect.objectContaining({ tipo: "transporte", anexo: 3, valor: 8_985 }),
    ]);
    // The accountant's class wins over the CFOP, once the guide is cancelled.
    const [doc] = await c<{ id: string; modelo: string }[]>(f.listar, {
      mes: "2026-11",
    }).then((d) => d.filter((x) => x.modelo === "57"));
    const [item] = await c<{ id: string }[]>(f.itens, { id: doc?.id });
    const sair = () =>
      c(f.reclassificar, { id: item?.id, classe: "outro", incluiTotal: null });
    await expect(sair()).rejects.toThrow(/Cancele antes/);
    await c(mod.appRouter.pagar.cancelar, { id: guia.id });
    await sair();
    expect((await c<Ap>(f.apuracao, { mes: "2026-11" })).das.parcelas).toEqual([
      expect.objectContaining({ tipo: "mercadoria" }),
    ]);

    // The adjustment was informed for 11/2026: two months later it is ignored.
    const jan = await c<Ap>(f.apuracao, { mes: "2027-01" });
    expect(jan.das).toMatchObject({ rbt12Ajuste: 0 });
    expect(String(jan.das.avisos)).toMatch(/não valem em 01\/2027/);

    // MEI: fixed value by activity, and the year's revenue past the limit.
    await mod.db
      .update(organization)
      .set({ regimeTributario: "mei" })
      .where(mod.eq(organization.id, org?.id as string));
    const mei = await c<Ap>(f.apuracao, { mes: "2026-11" });
    expect(mei.das).toMatchObject({
      tipo: "mei",
      valor: 8_205,
      receitaAno: 5_000_000,
      avisos: [],
    });
    // No minimum wage for the year: the guide is blocked, not guessed.
    await expect(
      c(f.lancarGuia, { mes: "2027-01", tributo: "das" }),
    ).rejects.toThrow(/2027 não cadastrado/);
    // The presumido company has no DAS.
    await expect(
      call(f.lancarGuia, { mes: "2026-11", tributo: "das" }),
    ).rejects.toThrow(/não apurado/);
  });
});
