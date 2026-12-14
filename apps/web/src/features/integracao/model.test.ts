import { expect, it } from "vitest";
import { apiBase, operationLabel } from "./model";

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
