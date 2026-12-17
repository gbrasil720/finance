// End to end against a running app (server + web + database), not the demo
// build: sign up, create the company in the first steps (CNPJ lookup or no
// CNPJ), go through them, land on the panel with the simulation saved.
//   E2E_APP_URL=http://localhost:3193 E2E_SERVER_LOG=/path/server.log \
//   E2E_BRASILAPI_PORT=3194 \
//   pnpm exec playwright test e2e/primeiros-passos.spec.ts --config e2e/live.config.ts
// The server must run without RESEND_API_KEY (it then logs the e-mail link)
// and with BRASILAPI_URL=http://127.0.0.1:$E2E_BRASILAPI_PORT: this spec
// serves the lookup itself (brasilapi-mock.ts), never the real BrasilAPI.
// E2E_SHOTS=dir also saves a screenshot of every screen.
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { brasilApiMock, mascara, novoCnpj } from "./brasilapi-mock";

const app = process.env.E2E_APP_URL;
const log = process.env.E2E_SERVER_LOG;
const shots = process.env.E2E_SHOTS;
const mockPort = Number(process.env.E2E_BRASILAPI_PORT);

let mock: Awaited<ReturnType<typeof brasilApiMock>> | undefined;
test.beforeAll(async () => {
  if (mockPort) mock = await brasilApiMock(mockPort);
});
test.afterAll(() => mock?.close());

async function shot(page: Page, width: number, name: string, settle = 900) {
  if (!shots) return;
  // Let entrances, the curve and counters settle.
  await page.waitForTimeout(settle);
  await page.screenshot({ path: `${shots}/${width}-${name}.png` });
}

async function verificationLink(email: string) {
  for (let i = 0; i < 80; i++) {
    const line = readFileSync(log as string, "utf8")
      .split("\n")
      .findLast((l) => l.includes(`[email] ${email}:`));
    const url = line?.split(" -> ")[1]?.trim();
    if (url) return url;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No verification link for ${email}`);
}

/** Signs up through the UI and confirms the e-mail: no company yet. */
async function newAccount(page: Page, prefix: string) {
  const email = `${prefix}-${Date.now()}@teste.dev`;

  await page.goto(`${app}/login`);
  await page.getByRole("button", { name: /Criar conta/ }).click();
  await page.getByLabel("Nome").fill("Ana Martins");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
  await page.getByRole("button", { name: "Criar conta", exact: true }).click();
  await expect(page.getByText("Confirme seu e-mail")).toBeVisible();
  await page.goto(await verificationLink(email));
  if (!page.url().includes("/primeiros-passos")) {
    await page.goto(`${app}/login`);
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
  }
  // No company yet: straight to the first steps, which create it.
  await expect(page).toHaveURL(/\/primeiros-passos/);
  await expect(
    page.getByRole("heading", { name: "Veja quando o caixa aperta." }),
  ).toBeVisible();
  await expect(
    page.getByText("Cadastre sua empresa e projete os próximos 30 dias."),
  ).toBeVisible();
}

for (const [width, height] of [
  [390, 844],
  [1440, 900],
  [2000, 1200],
] as const) {
  test(`account, company, first steps and panel at ${width}`, async ({
    page,
  }) => {
    test.skip(
      !app || !log || !mockPort,
      "needs E2E_APP_URL, E2E_SERVER_LOG and E2E_BRASILAPI_PORT",
    );
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    // The widest run also covers reduced motion: every state lands at once.
    const calmo = width === 2000;
    if (calmo) await page.emulateMedia({ reducedMotion: "reduce" });
    await newAccount(page, `onb${width}`);
    await shot(page, width, "00-boas-vindas");
    // No company, nothing to skip to.
    await expect(
      page.getByRole("button", { name: "Pular e ir ao painel" }),
    ).toHaveCount(0);
    // The person's own data only: no ready-made example.
    await expect(page.getByRole("button", { name: /exemplo/i })).toHaveCount(0);

    // Empresa: a wrong check digit, then the lookup down, then found.
    await page.getByRole("button", { name: "Começar" }).click();
    await expect(
      page.getByRole("heading", { name: "Qual é o CNPJ da sua empresa?" }),
    ).toBeVisible();
    await expect(page.getByText("1 de 5")).toBeVisible();
    await shot(page, width, "cnpj-vazio");
    const cnpj = page.getByLabel("CNPJ");
    await cnpj.fill("12345678000196");
    await expect(cnpj).toHaveValue("12.345.678/0001-96");
    await page.getByRole("button", { name: "Buscar empresa" }).click();
    await expect(
      page.getByText("CNPJ inválido. Confira os 14 dígitos."),
    ).toBeVisible();
    await expect(cnpj).toBeFocused();
    await cnpj.fill("11.222.333/0001-81");
    await page.getByRole("button", { name: "Buscar empresa" }).click();
    await expect(page.getByText(/A consulta demorou demais/)).toBeVisible({
      timeout: 15_000,
    });
    await shot(page, width, "cnpj-erro");
    await expect(
      page.getByRole("button", { name: "Preencher à mão" }),
    ).toBeVisible();

    // Without a QSA: the registry shows whole, no partner question
    // (socios.spec.ts covers those).
    // A fresh base: every account registers its own CNPJ.
    await cnpj.fill(mascara(novoCnpj("0004")));
    const inicio = Date.now();
    await page.getByRole("button", { name: "Buscar empresa" }).click();
    if (!calmo) {
      await expect(
        page.getByRole("heading", { name: "Buscando sua empresa…" }),
      ).toBeVisible();
      await shot(page, width, "cnpj-busca", 500);
    }
    await expect(
      page.getByRole("heading", { name: "Confira os dados." }),
    ).toBeVisible();
    // The trace runs 900 ms even when the answer is faster.
    if (!calmo) expect(Date.now() - inicio).toBeGreaterThanOrEqual(900);
    await expect(page.getByText("Pequeno porte")).toBeVisible();
    await expect(page.getByText("4712-1/00")).toBeVisible();
    await expect(
      page.getByText("Rua das Velas, 42 · Centro · Santos, SP · 11010-000"),
    ).toBeVisible();
    await expect(page.getByText("12/03/2018")).toBeVisible();
    await expect(page.getByText(/vamos sugerir uma faixa/)).toBeVisible();
    await shot(page, width, "cnpj-encontrado");
    await page.getByRole("button", { name: "Editar dados" }).click();
    await expect(
      page.getByRole("heading", { name: "Edite os dados." }),
    ).toBeVisible();
    await page.getByLabel("Nome fantasia").fill("Alfa Comércio");
    await shot(page, width, "cnpj-edicao");
    await page.getByRole("button", { name: "Revisar dados" }).click();
    await expect(
      page.getByText("Alfa Comércio", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Confirmar" }).click();

    await expect(
      page.getByRole("heading", { name: "Quanto você tem em caixa?" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Informe o saldo, mesmo que seja zero.",
    );
    await shot(page, width, "01-saldo");
    await page.getByRole("button", { name: "R$ 20 mil" }).click();

    await expect(
      page.getByRole("heading", { name: "Quanto a empresa fatura por mês?" }),
    ).toBeVisible();
    // Small retail: the band comes suggested, and says so.
    await expect(
      page.getByText(/Sugerimos a faixa pelo porte e pelo CNAE/),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "R$ 30 a 100 mil" }),
    ).toHaveAttribute("aria-pressed", "true");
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
    if (width > 960) {
      // The bottom bar ends before the lighthouse (lamp at x 1298 of 1600
      // in the art), leaving it free.
      const { fim, farol } = await page.evaluate(() => {
        const arte = document.querySelector(".coast")?.getBoundingClientRect();
        const barra = document.querySelector("#terms")?.getBoundingClientRect();
        return {
          fim: barra?.right ?? 0,
          farol: (arte?.left ?? 0) + ((arte?.width ?? 0) * 1298) / 1600,
        };
      });
      expect(fim).toBeLessThan(farol - 30);
    }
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
    // The company carries the legal name (SPED reads it), not the trade name.
    await expect(page.locator("section.overview > small")).toHaveText(
      "Alfa Comercio Ltda",
    );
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

test("without a CNPJ, and skipping to the panel", async ({ page }) => {
  test.skip(
    !app || !log || !mockPort,
    "needs E2E_APP_URL, E2E_SERVER_LOG and E2E_BRASILAPI_PORT",
  );
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await newAccount(page, "onbsem");

  // Nothing walks ahead of the company.
  await page.getByRole("button", { name: "Começar" }).click();
  await expect(
    page.getByRole("heading", { name: "Qual é o CNPJ da sua empresa?" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Saldo" })).toBeDisabled();

  // An unfit status warns and still lets one go on.
  await page.getByLabel("CNPJ").fill("12.345.678/0002-76");
  await page.getByRole("button", { name: "Buscar empresa" }).click();
  await expect(
    page.getByText(/A situação cadastral exige atenção/),
  ).toBeVisible();
  await expect(page.getByText("Inapta")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirmar" })).toBeEnabled();
  await page.getByRole("button", { name: "Voltar" }).click();

  await page.getByRole("button", { name: "Não tenho CNPJ" }).click();
  await expect(
    page.getByRole("heading", { name: "Como chama seu negócio?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Como chama seu negócio?" }),
  ).toBeVisible();
  await page.getByLabel("Seu nome ou o do negócio").fill("Ana Martins");
  await shot(page, 1440, "cnpj-sem");
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(page.getByText("Cadastro sem CNPJ")).toBeVisible();
  await expect(page.getByText("Nome do negócio")).toBeVisible();
  // Activating fails once after the company is created: the retry must not
  // create a second one.
  let criacoes = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/organization/create"))
      criacoes++;
  });
  let falhar = true;
  await page.route("**/organization/set-active", (route) => {
    if (!falhar) return route.continue();
    falhar = false;
    return route.fulfill({ status: 500, body: "{}" });
  });
  await page.getByRole("button", { name: "Confirmar" }).click();
  await expect(
    page.getByText(/Não foi possível criar a empresa/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirmar" }).click();

  // Created: back to the balance, and the panel is now one click away.
  await expect(
    page.getByRole("heading", { name: "Quanto você tem em caixa?" }),
  ).toBeVisible();
  expect(criacoes).toBe(1);
  await page.getByRole("button", { name: "R$ 5 mil" }).click();
  // No size or CNAE: the person picks the band.
  await expect(
    page.getByText(/Escolha uma faixa para estimar as contas/),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Empresa" })).toBeDisabled();
  await page.getByRole("button", { name: "Voltar" }).click();
  await page.getByRole("button", { name: "Voltar" }).click();
  await expect(
    page.getByText(
      "Ana Martins já está no Konto. Projete os próximos 30 dias.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Pular e ir ao painel" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText("R$ 0,00").first()).toBeVisible();
  await page.goto(`${app}/primeiros-passos`);
  await expect(page).toHaveURL(/\/dashboard/);

  // The company exists without a CNPJ, and its data still saves.
  await page.goto(`${app}/configuracoes/empresa`);
  await expect(page.getByLabel("Nome da empresa")).toHaveValue("Ana Martins");
});

test("the browser's back, forward and reload walk the steps", async ({
  page,
}) => {
  test.skip(
    !app || !log || !mockPort,
    "needs E2E_APP_URL, E2E_SERVER_LOG and E2E_BRASILAPI_PORT",
  );
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await newAccount(page, "onbhist");
  const titulo = (name: string) => page.getByRole("heading", { name });
  const saldo = titulo("Quanto você tem em caixa?");
  const contas = titulo("Quanto a empresa fatura por mês?");
  const projecao = titulo("O caixa aperta em 05/01.");
  const planos = titulo(/Seu caixa aperta em 05\/01\./);

  // Before the company, a link to a later step lands on the company.
  await page.goto(`${app}/primeiros-passos?etapa=projecao`);
  await expect(titulo("Qual é o CNPJ da sua empresa?")).toBeVisible();
  await page.getByRole("button", { name: "Não tenho CNPJ" }).click();
  await page.getByLabel("Seu nome ou o do negócio").fill("Ana Martins");
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByRole("button", { name: "Confirmar" }).click();
  await expect(saldo).toBeVisible();
  await expect(page).toHaveURL(/etapa=saldo/);

  // Past the furthest step reached: the furthest one allowed.
  await page.goto(`${app}/primeiros-passos?etapa=planos`);
  await expect(saldo).toBeVisible();
  await expect(page).toHaveURL(/etapa=saldo/);

  // Three steps ahead...
  await page.getByRole("button", { name: "R$ 20 mil" }).click();
  await expect(contas).toBeVisible();
  await page.getByRole("button", { name: "R$ 30 a 100 mil" }).click();
  await page.getByRole("button", { name: "Ver projeção" }).click();
  await expect(projecao).toBeVisible();
  await page.getByRole("button", { name: "Conhecer planos" }).click();
  await expect(planos).toBeVisible();

  // ...and three back, each on the step before.
  await page.goBack();
  await expect(projecao).toBeVisible();
  await page.goBack();
  await expect(contas).toBeVisible();
  await page.goBack();
  await expect(saldo).toBeVisible();
  await expect(page).toHaveURL(/\/primeiros-passos\?etapa=saldo/);

  await page.goForward();
  await expect(contas).toBeVisible();
  await page.reload();
  await expect(contas).toBeVisible();
  await expect(page).toHaveURL(/etapa=contas/);

  // The company exists: back from the balance (twice: the link above made
  // one more entry) is the welcome, not the company step again, and a link
  // to it lands there too.
  await page.goBack();
  await expect(saldo).toBeVisible();
  await page.goBack();
  await expect(saldo).toBeVisible();
  await page.goBack();
  await expect(
    page.getByText(
      "Ana Martins já está no Konto. Projete os próximos 30 dias.",
    ),
  ).toBeVisible();
  await page.goto(`${app}/primeiros-passos?etapa=empresa`);
  await expect(
    page.getByText(
      "Ana Martins já está no Konto. Projete os próximos 30 dias.",
    ),
  ).toBeVisible();
});
