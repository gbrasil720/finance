// End to end against a running app (server + web + database), not the demo
// build: sign up, create the company, go through the first steps, land on
// the panel with the simulation saved.
//   E2E_APP_URL=http://localhost:3191 E2E_SERVER_LOG=/path/server.log \
//   pnpm exec playwright test e2e/primeiros-passos.spec.ts --config e2e/live.config.ts
// The server must run without RESEND_API_KEY: it then logs the e-mail link.
// E2E_SHOTS=dir also saves a screenshot of every screen.
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

const app = process.env.E2E_APP_URL;
const log = process.env.E2E_SERVER_LOG;
const shots = process.env.E2E_SHOTS;

async function shot(page: Page, width: number, name: string) {
  if (!shots) return;
  // Let entrances, the curve and counters settle.
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${shots}/${width}-${name}.png` });
}

async function verificationLink(email: string) {
  for (let i = 0; i < 40; i++) {
    const line = readFileSync(log as string, "utf8")
      .split("\n")
      .findLast((l) => l.includes(`[email] ${email}:`));
    const url = line?.split(" -> ")[1]?.trim();
    if (url) return url;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No verification link for ${email}`);
}

/** Signs up through the UI, confirms the e-mail and creates Alfa Comércio. */
async function newCompany(page: Page, prefix: string) {
  const email = `${prefix}-${Date.now()}@teste.dev`;

  await page.goto(`${app}/login`);
  await page.getByRole("button", { name: /Criar conta/ }).click();
  await page.getByLabel("Nome").fill("Ana Martins");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
  await page.getByRole("button", { name: "Criar conta", exact: true }).click();
  await expect(page.getByText("Confirme seu e-mail")).toBeVisible();
  await page.goto(await verificationLink(email));
  if (!page.url().includes("/onboarding/empresa")) {
    await page.goto(`${app}/login`);
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
  }

  await expect(page).toHaveURL(/\/onboarding\/empresa/);
  await page.getByLabel("CNPJ").fill("11222333000181");
  await page.getByLabel("Nome da empresa").fill("Alfa Comércio");
  await page.getByLabel("Identificador da empresa").fill(`alfa-${Date.now()}`);
  await page.getByRole("combobox", { name: "Regime tributário" }).click();
  await page.getByRole("option", { name: "Simples Nacional" }).click();
  await page.getByRole("button", { name: "Criar empresa" }).click();
}

for (const [width, height] of [
  [390, 844],
  [1440, 900],
  [2000, 1200],
] as const) {
  test(`account, company, first steps and panel at ${width}`, async ({
    page,
  }) => {
    test.skip(!app || !log, "needs E2E_APP_URL and E2E_SERVER_LOG");
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    // The widest run also covers reduced motion: every state lands at once.
    if (width === 2000) await page.emulateMedia({ reducedMotion: "reduce" });
    await newCompany(page, `onb${width}`);

    // A new company starts with its first steps.
    await expect(page).toHaveURL(/\/primeiros-passos/);
    await expect(
      page.getByRole("heading", { name: /Em 1 minuto, veja quando/ }),
    ).toBeVisible();
    await expect(
      page.getByText("Alfa Comércio já está no Konto."),
    ).toBeVisible();
    await shot(page, width, "00-boas-vindas");

    await page.getByRole("button", { name: "Começar" }).click();
    await expect(
      page.getByRole("heading", { name: "Quanto você tem em caixa?" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Informe o saldo, mesmo que seja zero, ou use o exemplo.",
    );
    await shot(page, width, "01-saldo");
    await page.getByRole("button", { name: "R$ 20 mil" }).click();

    await expect(
      page.getByRole("heading", { name: "Quanto a empresa fatura por mês?" }),
    ).toBeVisible();
    await shot(page, width, "02-porte");
    await page.getByRole("button", { name: "R$ 30 a 100 mil" }).click();
    await expect(page.getByText("≈ R$ 15.000 · dia 5")).toBeVisible();
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, width, "03-contas");

    // Taxes on and off again; then a manual edit wins over the band.
    await page.getByRole("button", { name: "Impostos", exact: true }).click();
    await expect(page.getByText("≈ R$ 6.000 · dia 20")).toBeVisible();
    await page.getByRole("button", { name: "Impostos", exact: true }).click();
    await page
      .getByRole("button", { name: /Aluguel/ })
      .last()
      .click();
    await shot(page, width, "04-ajuste");
    await page.getByRole("button", { name: "Pronto" }).click();

    // The draft survives a reload, on the same step.
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Quanto a empresa fatura por mês?" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Ver projeção" }).click();
    await expect(
      page.getByRole("heading", { name: "O caixa aperta em 05/01." }),
    ).toBeVisible();
    await expect(page.getByText("Faltam R$ 7.000,00 em 05/01.")).toBeVisible();
    await expect(page.locator("#amount")).toHaveText("R$ 12.200,00");
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, width, "05-projecao");
    await page.getByRole("button", { name: "60 dias" }).click();
    await expect(
      page.getByRole("heading", { name: "Próximos 60 dias" }),
    ).toBeVisible();
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, width, "06-60dias");
    await page.getByRole("button", { name: "30 dias" }).click();
    await page.getByRole("radio", { name: /Usar estes valores/ }).check();
    await page.locator(".consent").scrollIntoViewIfNeeded();
    await shot(page, width, "07-consentimento");

    // Pause and resume.
    await page.getByRole("button", { name: "Continuar depois" }).click();
    await expect(
      page.getByRole("heading", { name: "Seu progresso está salvo." }),
    ).toBeVisible();
    await shot(page, width, "08-pausa");
    await page.getByRole("button", { name: "Retomar simulação" }).click();
    await expect(
      page.getByRole("heading", { name: "O caixa aperta em 05/01." }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Conhecer planos" }).click();
    await expect(
      page.getByRole("heading", { name: /Seu caixa aperta em 05\/01\./ }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Estimativa · Concilie o recebimento de R$ 24.000,00 previsto para 10/01. Por isso, sugerimos o Profissional.",
      ),
    ).toBeVisible();
    // Full screen, no scroll.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight <= innerHeight + 1,
      ),
    ).toBe(true);
    await shot(page, width, "09-plano");
    if (width < 961) {
      await page.getByRole("button", { name: "Mostrar Essencial" }).click();
      await shot(page, width, "10-essencial");
      await page.getByRole("button", { name: "Mostrar Empresarial" }).click();
      await shot(page, width, "10-empresarial");
      await page.getByRole("button", { name: "Mostrar Profissional" }).click();
    }
    await page.getByRole("button", { name: "Comparar planos" }).click();
    await expect(
      page.getByRole("dialog", { name: "Comparar planos" }),
    ).toBeVisible();
    await shot(page, width, "11-comparar");
    await page.getByRole("button", { name: "Fechar" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    // No plan on sale locally: the choice is kept as an intention.
    await page.getByRole("button", { name: "Escolher Profissional" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(
      page.getByRole("heading", { name: "Visão geral" }),
    ).toBeVisible();
    await expect(page.getByText("R$ 20.000,00").first()).toBeVisible();
    await shot(page, width, "12-painel");

    // The bills became the company's forecast.
    await page.goto(`${app}/contas-a-pagar`);
    await expect(page.getByText("Folha").first()).toBeVisible();
    await expect(page.getByText("Fornecedor").first()).toBeVisible();

    // Once per company: the first steps do not come back.
    await page.goto(`${app}/primeiros-passos`);
    await expect(page).toHaveURL(/\/dashboard/);
  });
}

test("the example saves nothing, and skipping goes straight to the panel", async ({
  page,
}) => {
  test.skip(!app || !log, "needs E2E_APP_URL and E2E_SERVER_LOG");
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await newCompany(page, "onbskip");
  await expect(page).toHaveURL(/\/primeiros-passos/);

  await page.getByRole("button", { name: "Usar exemplo" }).click();
  await expect(
    page.getByRole("heading", { name: "O caixa aperta em 05/01." }),
  ).toBeVisible();
  await expect(page.getByText("Exemplo fictício")).toBeVisible();
  await expect(page.locator("#amount")).toHaveText("R$ 10.400,00");
  // No consent to give: example values are never saved.
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.getByRole("button", { name: "Usar meus valores" }).click();
  await expect(
    page.getByRole("heading", { name: "Quanto você tem em caixa?" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Contas" })).toBeDisabled();

  await page.getByRole("button", { name: "Voltar" }).click();
  await page.getByRole("button", { name: "Pular e ir ao painel" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText("R$ 0,00").first()).toBeVisible();
  await page.goto(`${app}/primeiros-passos`);
  await expect(page).toHaveURL(/\/dashboard/);
});
