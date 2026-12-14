import { expect, it } from "vitest";
import { apiBase, blingAutorizado, operationLabel } from "./model";

it("preserva o caminho do servidor sem duplicar a barra", () => {
  for (const suffix of ["", "/", "//"]) {
    expect(apiBase(`https://exemplo.com/financeiro${suffix}`)).toBe(
      "https://exemplo.com/financeiro/api/v1",
    );
  }
});

it("separa envio de baixa, estorno e sincronização do ERP no log", () => {
  expect(operationLabel("erp:omie:baixa")).toBe("Baixa enviada ao Omie");
  expect(operationLabel("erp:omie:estorno")).toBe("Estorno de baixa no Omie");
  expect(operationLabel("erp:bling")).toBe("Sincronização Bling");
  expect(operationLabel("webhook")).toBe("Webhook");
});

it("diz em qual empresa o Bling foi autorizado", () => {
  const empresas = [
    { id: "a", name: "Padaria Exemplo" },
    { id: "b", name: "Mercado Bom Preço" },
  ];
  expect(blingAutorizado("a", "a", empresas)).toBe("Bling autorizado.");
  expect(blingAutorizado("a", "b", empresas)).toBe(
    "Bling autorizado na empresa Padaria Exemplo. Troque para ela para ver a conexão.",
  );
  // Forged or unknown company: nothing named.
  expect(blingAutorizado("x", "b", empresas)).toBe("Bling autorizado.");
  expect(blingAutorizado(undefined, "b", empresas)).toBe("Bling autorizado.");
});
