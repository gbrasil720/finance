import { expect, it } from "vitest";
import { apiBase } from "./model";

it("preserva o caminho do servidor sem duplicar a barra", () => {
  for (const suffix of ["", "/", "//"]) {
    expect(apiBase(`https://exemplo.com/financeiro${suffix}`)).toBe(
      "https://exemplo.com/financeiro/api/v1",
    );
  }
});
