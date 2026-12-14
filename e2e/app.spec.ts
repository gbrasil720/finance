import { expect, test } from "@playwright/test";
import { financeDemo } from "./finance-demo";

for (const path of [
  "dashboard",
  "contas",
  "fluxo-caixa",
  "contas-a-pagar",
  "contas-a-receber",
  "orcamento",
  "relatorios",
  "conciliacao",
  "fiscal",
  "cadastros",
]) {
  for (const width of [1440, 375])
    test(`${path} ${width}`, async ({ page }) => {
      await financeDemo(page);
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`/${path}`);
      await page.waitForLoadState("networkidle");
      const body = await page.locator("body").textContent();

      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (path === "fluxo-caixa") {
        await page.getByRole("button", { name: "Simular cenário" }).click();
        await page
          .getByRole("slider", { name: "Recebimentos esperados" })
          .press("ArrowLeft");
        await expect(
          page.getByText(/Recebimentos esperados · 99%/),
        ).toBeVisible();
      }
      if (path === "orcamento" || path === "relatorios") {
        const year = page.getByRole("combobox", { name: "Ano", exact: true });
        await year.click();
        await page.keyboard.press("Escape");
        await expect(year).toHaveAttribute("aria-expanded", "false");
      }
      await expect(page.locator("main h1").first()).toBeVisible({
        timeout: 3000,
      });
      expect(body).not.toMatch(
        /Não foi possível carregar|NaN|undefined|Something went wrong/,
      );
    });
}
