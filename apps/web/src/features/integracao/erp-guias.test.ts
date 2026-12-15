import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { avisosErp, guiasErp } from "./erp-guias";

it("toda imagem do guia existe em public e é descrita", () => {
  const imagens = guiasErp.flatMap((g) =>
    g.passos.flatMap((p) => (p.imagem ? [p.imagem] : [])),
  );
  expect(imagens.length).toBeGreaterThan(0);
  for (const m of imagens) {
    const arquivo = fileURLToPath(
      new URL(`../../../public${m.src}`, import.meta.url),
    );
    expect(existsSync(arquivo), m.src).toBe(true);
    expect(m.alt.length).toBeGreaterThan(20);
    expect(m.legenda).not.toBe("");
  }
});

it("só Protheus e SAP aparecem como beta", () => {
  expect(
    guiasErp
      .filter((g) => g.beta)
      .map((g) => g.erp)
      .sort(),
  ).toEqual(["sap", "totvs"]);
});

it("a conta corrente da Omie é obrigatória e o guia diz onde achar", () => {
  const omie = guiasErp.find((g) => g.erp === "omie");
  const campo = omie?.campos.find((c) => c.nome === "contaCorrente");
  expect(campo?.opcional).toBeFalsy();
  expect(omie?.passos.some((p) => /conta corrente/i.test(p.titulo))).toBe(true);
  // No address that was not checked.
  expect(JSON.stringify(omie?.passos)).not.toMatch(/https?:\/\//);
});

it("destaca escopos do Bling sem perder outros avisos", () => {
  const aviso =
    'O Bling recusou o acesso (HTTP 403): adicione o escopo "Notas Fiscais" no aplicativo do Bling e clique em Autorizar de novo.';
  const mensagem = [
    aviso,
    "Outra falha",
    aviso,
    aviso.replace("Notas Fiscais", "Borderôs"),
  ].join(" · ");
  expect(avisosErp("bling", mensagem)).toEqual({
    escopos: ["Notas Fiscais", "Borderôs"],
    erro: "Outra falha",
  });
  expect(avisosErp("omie", mensagem)).toEqual({ escopos: [], erro: mensagem });
});

it("o atalho de escopos leva às permissões financeiras e fiscais do Bling", () => {
  const passo = guiasErp
    .find((g) => g.erp === "bling")
    ?.passos.find((p) => p.escopos);
  for (const termo of [
    "Categorias Receitas e Despesas",
    "Notas Fiscais",
    "Notas de Entrada",
    "add-on Fiscal",
    "Autorizar de novo",
  ])
    expect(passo?.texto.join(" ")).toContain(termo);
});
