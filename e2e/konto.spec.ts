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
