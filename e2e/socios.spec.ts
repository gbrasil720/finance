// End to end: partners (QSA) on the first steps and in the invitations,
// against a running app, like primeiros-passos.spec.ts (same variables):
//   E2E_APP_URL=http://localhost:3202 E2E_SERVER_URL=http://localhost:3201 \
//   E2E_SERVER_LOG=/path/server.log E2E_BRASILAPI_PORT=3203 E2E_SHOTS=dir \
//   pnpm exec playwright test e2e/socios.spec.ts --config e2e/live.config.ts
// The lookup comes from brasilapi-mock.ts: Alfa (branch 0001, a fresh base
// each run) lists Ana Martins, Bruno Lima and Beta Participações, a company.
// Inviting takes a confirmed company: the server trusts the test CA of
// icp-teste.ts (ICP_TESTE=1 and ICP_TESTE_PEM), and E2E_ICP points the specs at it.
import { readFileSync } from "node:fs";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { brasilApiMock, mascara, novoCnpj } from "./brasilapi-mock";
import { confirmar, icp } from "./certificado";

const app = process.env.E2E_APP_URL;
const server = process.env.E2E_SERVER_URL;
const log = process.env.E2E_SERVER_LOG;
const shots = process.env.E2E_SHOTS;
const mockPort = Number(process.env.E2E_BRASILAPI_PORT);

let mock: Awaited<ReturnType<typeof brasilApiMock>> | undefined;
test.beforeAll(async () => {
  if (mockPort) mock = await brasilApiMock(mockPort, 100);
});
test.afterAll(() => mock?.close());

async function shot(page: Page, name: string, settle = 700) {
  if (!shots) return;
  await page.waitForTimeout(settle);
  const width = page.viewportSize()?.width;
  await page.screenshot({ path: `${shots}/qsa-${name}-${width}.png` });
}

async function verificationLink(email: string) {
  for (let i = 0; i < 80; i++) {
    const line = readFileSync(log as string, "utf8")
      .split("\n")
      .findLast((l) => l.includes(`[email] ${email}: Confirme`));
    const url = line?.split(" -> ")[1]?.trim();
    if (url) return url;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No verification link for ${email}`);
}

/** Signs up through the UI as `nome` and confirms the e-mail. */
async function conta(page: Page, nome: string, email: string) {
  await page.goto(`${app}/login`);
  await page.getByRole("button", { name: /Criar conta/ }).click();
  await page.getByLabel("Nome").fill(nome);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
  await page.getByRole("button", { name: "Criar conta", exact: true }).click();
  await expect(page.getByText("Confirme seu e-mail")).toBeVisible();
  await page.goto(await verificationLink(email));
  await expect(page).toHaveURL(/\/primeiros-passos|\/dashboard/);
}

/** A second person, in their own browser. */
async function outraPessoa(browser: Browser, page: Page) {
  const ctx = await browser.newContext({ viewport: page.viewportSize() });
  return ctx.newPage();
}

async function buscar(page: Page, cnpj: string) {
  await page.getByRole("button", { name: "Começar" }).click();
  await page.getByLabel("CNPJ").fill(cnpj);
  await page.getByRole("button", { name: "Buscar empresa" }).click();
  await expect(
    page.getByRole("heading", { name: "Confira os dados." }),
  ).toBeVisible();
}

const skip = () =>
  test.skip(
    !app || !server || !log || !mockPort || !icp,
    "needs E2E_APP_URL, E2E_SERVER_URL, E2E_SERVER_LOG, E2E_BRASILAPI_PORT and E2E_ICP",
  );

for (const [width, height] of [
  [390, 844],
  [1440, 900],
  [2000, 1200],
] as const) {
  test(`partner operator, a secret invitation link and undoing a declaration at ${width}`, async ({
    page,
    browser,
  }) => {
    skip();
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height });
    const run = `${width}-${Date.now()}`;
    await conta(page, "Ana Martins", `ana-${run}@teste.dev`);
    const cnpj = novoCnpj("0001");
    await buscar(page, mascara(cnpj));

    // The registry folds under its name; the question takes the screen.
    await expect(
      page.getByRole("heading", { name: "Quem é você nesta empresa?" }),
    ).toBeVisible();
    await expect(page.getByText("Pequeno porte")).toBeHidden();
    await expect(
      page.getByText("Empresa sem convite individual."),
    ).toBeVisible();
    await expect(page.getByLabel(/CPF/)).toHaveCount(0);
    await shot(page, "empresa");
    await page.getByRole("button", { name: /Ver cadastro/ }).click();
    await expect(page.getByText("Pequeno porte")).toBeVisible();
    await shot(page, "cadastro");
    await page.getByRole("button", { name: /Ver cadastro/ }).click();
    await expect(page.getByText("Pequeno porte")).toBeHidden();

    // A declaration, not a check.
    await page.getByRole("radio", { name: /Ana Martins/ }).click();
    await expect(
      page.getByText(
        "Essa declaração não confirma a empresa nem altera suas permissões.",
      ),
    ).toBeVisible();
    await shot(page, "declaracao");
    await page.getByRole("button", { name: "Confirmar" }).click();
    await expect(
      page.getByRole("heading", { name: "Quanto você tem em caixa?" }),
    ).toBeVisible();

    // To the panel: the invitation shortcut waits there.
    await page.getByRole("button", { name: "Continuar depois" }).click();
    await page.getByRole("button", { name: "Ir ao painel" }).click();
    await expect(
      page.getByRole("heading", { name: "Visão geral" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Convide os sócios" }).click();
    await expect(
      page.getByRole("heading", { name: "Convide os sócios." }),
    ).toBeVisible();
    // Ana declared herself: only Bruno is left; the company gets no link.
    await expect(page.getByText("Ana Martins")).toHaveCount(0);
    await expect(page.getByText("Bruno Lima")).toBeVisible();
    await expect(page.getByLabel("Acesso de Bruno Lima")).toHaveText(/Leitor/);
    await shot(page, "restantes");
    await page.getByRole("button", { name: "Gerar convites" }).click();
    await expect(
      page.getByText("Informe pelo menos um e-mail para gerar o convite."),
    ).toBeVisible();
    await shot(page, "sem-email");
    const brunoEmail = `bruno-${run}@teste.dev`;
    await page.getByPlaceholder("nome@empresa.com").fill(brunoEmail);
    await page.getByLabel("Acesso de Bruno Lima").click();
    await page.getByRole("option", { name: "Administrador" }).click();
    // A company not confirmed yet invites nobody: the panel asks first.
    await page.getByRole("button", { name: "Gerar convites" }).click();
    await shot(page, "pedido-convite");
    await confirmar(page, cnpj);
    await page.getByRole("button", { name: "Gerar convites" }).click();
    await expect(
      page.getByRole("heading", { name: "Compartilhe os convites." }),
    ).toBeVisible();
    await expect(page.getByText(/Nenhum e-mail foi enviado/)).toBeVisible();
    const link = await page
      .getByLabel("Link do convite de Bruno Lima")
      .inputValue();
    expect(link).toMatch(/\/convite\/\w+#t=[\w-]+$/);
    await expect(
      page.getByRole("link", { name: "Enviar no WhatsApp" }),
    ).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=.*convite/);
    await shot(page, "links");
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "Copiar" }).click();
    await expect(page.getByRole("button", { name: "Copiado" })).toBeVisible();
    await shot(page, "copiado");
    await page.getByRole("button", { name: "Ir ao painel" }).click();
    // Nobody left to invite: the shortcut goes away.
    await expect(
      page.getByRole("heading", { name: "Visão geral" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Convide os sócios" }),
    ).toHaveCount(0);

    // Bruno opens the link signed out: the sign-in gets the invitation's
    // address without the secret, which waits in the tab.
    const bruno = await outraPessoa(browser, page);
    await bruno.goto(link);
    await expect(bruno).toHaveURL(/\/login\?redirect=%2Fconvite%2F\w+$/);
    await bruno.getByRole("button", { name: /Criar conta/ }).click();
    await bruno.getByLabel("Nome").fill("Bruno Lima");
    await bruno.getByLabel("E-mail").fill(brunoEmail);
    await bruno.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
    await bruno
      .getByRole("button", { name: "Criar conta", exact: true })
      .click();
    await expect(bruno.getByText("Confirme seu e-mail")).toBeVisible();
    await bruno.goto(await verificationLink(brunoEmail));
    await expect(
      bruno.getByRole("heading", {
        name: "Você foi convidado para Alfa Comercio Ltda como administrador.",
      }),
    ).toBeVisible();
    // The secret leaves the address once read.
    expect(bruno.url()).not.toContain("#t=");
    // The invitation's partner: Bruno says it is him (or not).
    await expect(bruno.getByRole("radio")).toHaveCount(0);
    await expect(bruno.locator(".socio-card")).toContainText("Bruno Lima");
    await expect(
      bruno.getByRole("button", { name: "Não sou este sócio" }),
    ).toBeVisible();
    await shot(bruno, "aceite");
    await bruno.getByRole("button", { name: "Sou eu" }).click();
    // The first steps are the creator's: an invited admin goes to the panel.
    await expect(
      bruno.getByRole("heading", { name: "Visão geral" }),
    ).toBeVisible();
    await expect(
      bruno.getByRole("link", { name: "Retomar primeiros passos" }),
    ).toHaveCount(0);
    await shot(bruno, "painel");
    await bruno.context().close();

    // Ana sees who declared whom, and undoes Bruno's declaration.
    await page.goto(`${app}/configuracoes/usuarios`);
    await expect(
      page.getByText("Bruno Lima declarou ser Bruno Lima."),
    ).toBeVisible();
    await shot(page, "declarados");
    await page
      .getByText("Bruno Lima declarou ser Bruno Lima.")
      .locator("..")
      .getByRole("button", { name: "Desfazer" })
      .click();
    await expect(
      page.getByText("Bruno Lima declarou ser Bruno Lima."),
    ).toHaveCount(0);
    await expect(
      page.getByText("Ana Martins declarou ser Ana Martins."),
    ).toBeVisible();
    await shot(page, "desfeito");
  });
}

test("not a partner: invitations after the plans, a leitor gives nothing above", async ({
  page,
  browser,
}) => {
  skip();
  test.setTimeout(150_000);
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
    [2000, 1200],
  ] as const) {
    await page.setViewportSize({ width, height });
    const run = `${width}-${Date.now()}`;
    await conta(page, "Carla Souza", `carla-${run}@teste.dev`);
    const cnpj = novoCnpj("0001");
    await buscar(page, mascara(cnpj));
    await page.getByRole("radio", { name: /Não sou sócio/ }).click();
    await shot(page, "operador");
    await page.getByRole("button", { name: "Confirmar" }).click();

    // Through the first steps to the plans, then the invitations.
    await page.getByRole("button", { name: "R$ 20 mil" }).click();
    await page.getByRole("button", { name: "Ver projeção" }).click();
    await page.getByRole("button", { name: "Conhecer planos" }).click();
    await page.getByRole("button", { name: "Decidir depois" }).click();
    await expect(page).toHaveURL(/\/convidar-socios/);
    await expect(page.getByLabel("Acesso de Ana Martins")).toHaveText(
      /Administrador/,
    );
    await expect(page.getByLabel("Acesso de Bruno Lima")).toHaveText(/Leitor/);
    await shot(page, "convites");
    const anaEmail = `ana2-${run}@teste.dev`;
    await page.getByPlaceholder("nome@empresa.com").first().fill(anaEmail);
    await page.getByLabel("Acesso de Ana Martins").click();
    await page.getByRole("option", { name: "Leitor" }).click();
    await page.getByRole("button", { name: "Gerar convites" }).click();
    await confirmar(page, cnpj);
    await page.getByRole("button", { name: "Gerar convites" }).click();
    const link = await page
      .getByLabel("Link do convite de Ana Martins")
      .inputValue();

    const ana = await outraPessoa(browser, page);
    await conta(ana, "Ana Martins", anaEmail);
    // The invited e-mail alone is not enough: without the link's secret,
    // nothing to see.
    await ana.goto(link.replace(/#t=.*/, ""));
    await expect(ana.getByText("Convite indisponível")).toBeVisible();
    await ana.goto(link);
    await expect(
      ana.getByRole("heading", {
        name: "Você foi convidado para Alfa Comercio Ltda como leitor.",
      }),
    ).toBeVisible();
    await ana.getByRole("button", { name: "Sou eu" }).click();
    await expect(
      ana.getByRole("heading", { name: "Visão geral" }),
    ).toBeVisible();
    await shot(ana, "leitor");

    // A leitor gives no profile, let alone one above their own.
    await ana.goto(`${app}/convidar-socios`);
    await expect(ana).toHaveURL(/\/dashboard/);
    const recusa = await ana.evaluate(async (server) => {
      const r = await fetch(`${server}/api/auth/organization/invite-member`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "x@teste.dev", role: "admin" }),
      });
      return r.status;
    }, server);
    expect(recusa).toBe(403);
    await ana.context().close();
    // Next width, a new person.
    await page.context().clearCookies();
  }
});

test("no question for a MEI, a company without QSA or without CNPJ", async ({
  page,
}) => {
  skip();
  test.setTimeout(120_000);
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
    [2000, 1200],
  ] as const) {
    await page.setViewportSize({ width, height });
    const run = `${width}-${Date.now()}`;
    await conta(page, "Ana Martins", `sem-${run}@teste.dev`);
    await page.getByRole("button", { name: "Começar" }).click();
    for (const [cnpj, nome] of [
      ["12.345.678/0003-57", "mei"],
      ["12.345.678/0004-38", "sem-qsa"],
    ] as const) {
      await page.getByLabel("CNPJ").fill(cnpj);
      await page.getByRole("button", { name: "Buscar empresa" }).click();
      await expect(
        page.getByRole("heading", { name: "Confira os dados." }),
      ).toBeVisible();
      await expect(page.getByText("Quem é você nesta empresa?")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Confirmar" }),
      ).toBeVisible();
      await shot(page, nome);
      await page.getByRole("button", { name: "Voltar" }).click();
    }
    await page.getByRole("button", { name: "Não tenho CNPJ" }).click();
    await page.getByLabel("Seu nome ou o do negócio").fill("Ana Martins");
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await expect(page.getByText("Cadastro sem CNPJ")).toBeVisible();
    await expect(page.getByText("Quem é você nesta empresa?")).toHaveCount(0);
    await shot(page, "sem-cnpj");
    await page.context().clearCookies();
  }
});
