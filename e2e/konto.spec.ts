import { expect, test } from "@playwright/test";

for (const width of [375, 1440]) {
  test(`Konto – projeção e acesso em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 880 });
    await page.route("**/api/auth/get-session**", (route) =>
      route.fulfill({ json: null }),
    );
    await page.goto("/");
    await expect(page).toHaveTitle(/Konto/);
    await expect(page.locator(".cover img")).toHaveJSProperty(
      "naturalWidth",
      1536,
    );
    const fits = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    expect(await fits()).toBe(true);
    for (const label of ["Pagamentos", "Orçamento", "Saldos"]) {
      const button = page.getByRole("button", { name: label, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      const preview = page.locator("#guia picture img");
      await expect
        .poll(() =>
          preview.evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBeGreaterThan(0);
      expect(await fits()).toBe(true);
    }
    await page.getByRole("link", { name: /Ver bancos/ }).click();
    await expect(page.locator("#compatibilidade h2")).toBeInViewport();
    await expect(page.locator("#compatibilidade")).toContainText(
      "Conectores previstos",
    );
    const logos = page.locator(".connectors img");
    await expect(logos).toHaveCount(4);
    for (const logo of await logos.all()) {
      await logo.evaluate((img: HTMLImageElement) => img.decode());
    }
    await page.getByText("Simular conciliação").click();
    await page.getByText("Conciliado · Desfazer").click();
    const download = page.waitForEvent("download");
    await page.getByText("Baixar modelo CSV").click();
    expect((await download).suggestedFilename()).toBe("cadastros.csv");
    const question = page.getByRole("button", {
      name: "Posso usar os dados da minha empresa?",
    });
    await question.click();
    await expect(page.getByText(/O simulador desta página/)).toBeVisible();
    await question.press("Enter");
    await expect(question).toHaveAttribute("aria-expanded", "false");
    await page.getByText("Simular meu caixa").click();
    const metrics = page.locator(".gf-metrics");
    await expect(metrics).toContainText("222.000");
    await page.getByRole("checkbox").check();
    await expect(metrics).toContainText("182.000");
    await page.getByRole("button", { name: "60 dias" }).click();
    await expect(metrics).toContainText("196.000");
    await page.getByRole("button", { name: "90 dias" }).click();
    await expect(metrics).toContainText("263.000");
    await page.getByRole("link", { name: "Entrar" }).click();
    await expect(
      page.getByRole("heading", { name: "Entrar na sua conta" }),
    ).toBeVisible();
    await page.getByText(/Ainda não tenho conta/).click();
    await expect(
      page.getByRole("heading", { name: "Criar conta" }),
    ).toBeVisible();
    expect(await fits()).toBe(true);
  });
}
