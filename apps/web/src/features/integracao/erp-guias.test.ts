import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { guiasErp } from "./erp-guias";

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
