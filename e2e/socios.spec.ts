// End to end: partners (QSA) on the first steps and in the invitations,
// against a running app, like primeiros-passos.spec.ts (same variables):
//   E2E_APP_URL=http://localhost:3202 E2E_SERVER_URL=http://localhost:3201 \
//   E2E_SERVER_LOG=/path/server.log E2E_BRASILAPI_PORT=3203 E2E_SHOTS=dir \
//   pnpm exec playwright test e2e/socios.spec.ts --config e2e/live.config.ts
// The lookup comes from brasilapi-mock.ts: Alfa (12.345.678/1xxx-xx) lists
// Ana Martins (CPF 000.123.456-01), Bruno Lima (000.654.321-93) and Beta
// Participações, a company. Fictitious numbers: only the six middle digits
// are published, and the check compares them with the account's name.
import { readFileSync } from "node:fs";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { brasilApiMock } from "./brasilapi-mock";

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

/**
 * Alfa under a fresh branch (the mock answers any from 1000): the daily cap
 * on checking a partner's CPF is per CNPJ, and runs must not share it.
 */
function alfaNova() {
  const base = `123456781${String(Math.floor(Math.random() * 1000)).padStart(3, "0")}`;
  const dv = (s: string) => {
    const pesos =
      s.length === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r =
      [...s].reduce((t, d, i) => t + Number(d) * (pesos[i] ?? 0), 0) % 11;
    return r < 2 ? "0" : String(11 - r);
  };
  const c = base + dv(base);
  const n = c + dv(c);
  return `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5, 8)}/${n.slice(8, 12)}-${n.slice(12)}`;
}

async function shot(page: Page, name: string, settle = 700) {
  if (!shots) return;
  await page.waitForTimeout(settle);
  const width = page.viewportSize()?.width;
  await page.screenshot({ path: `${shots}/qsa-${name}-${width}.png` });
}

async function verificationLink(email: string) {
  for (let i = 0; i < 40; i++) {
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
    !app || !server || !log || !mockPort,
    "needs E2E_APP_URL, E2E_SERVER_URL, E2E_SERVER_LOG and E2E_BRASILAPI_PORT",
  );

for (const [width, height] of [
  [390, 844],
  [1440, 900],
  [2000, 1200],
] as const) {
  test(`partner operator, invitation without a match and review at ${width}`, async ({
    page,
    browser,
  }) => {
    skip();
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height });
    const run = `${width}-${Date.now()}`;
    await conta(page, "Ana Martins", `ana-${run}@teste.dev`);
    await buscar(page, alfaNova());

    // The registry folds under its name; the question takes the screen.
    await expect(
      page.getByRole("heading", { name: "Qual destes sócios é você?" }),
    ).toBeVisible();
    await expect(page.getByText("Pequeno porte")).toBeHidden();
    await expect(
      page.getByText("Empresa sem convite individual."),
    ).toBeVisible();
    await shot(page, "empresa");
    await page.getByRole("button", { name: /Ver cadastro/ }).click();
    await expect(page.getByText("Pequeno porte")).toBeVisible();
    await shot(page, "cadastro");
    await page.getByRole("button", { name: /Ver cadastro/ }).click();
    await expect(page.getByText("Pequeno porte")).toBeHidden();

    // A wrong CPF, then corrected.
    await page.getByRole("radio", { name: /Ana Martins/ }).click();
    await expect(
      page.getByText(/Isso não comprova sua identidade/),
    ).toBeVisible();
    await shot(page, "cpf");
    await page.getByLabel("Seu CPF").fill("00065432193");
    await expect(page.getByLabel("Seu CPF")).toHaveValue("000.654.321-93");
    await page.getByRole("button", { name: "Conferir CPF" }).click();
    await expect(
      page.getByText("O nome da conta ou o CPF não confere."),
    ).toBeVisible();
    await shot(page, "erro");
    await page.getByRole("button", { name: "Corrigir CPF" }).click();
    await page.getByLabel("Seu CPF").fill("000.123.456-01");
    await page.getByRole("button", { name: "Conferir CPF" }).click();
    await expect(
      page.getByText(/Sócio confirmado pelo nome e pelos seis dígitos/),
    ).toBeVisible();
    await shot(page, "confirmado");
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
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
    // Ana is matched already: only Bruno is left; the company gets no link.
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
    await page.getByRole("button", { name: "Gerar convites" }).click();
    await expect(
      page.getByRole("heading", { name: "Compartilhe os convites." }),
    ).toBeVisible();
    await expect(page.getByText(/Nenhum e-mail foi enviado/)).toBeVisible();
    const link = await page
      .getByLabel("Link do convite de Bruno Lima")
      .inputValue();
    expect(link).toMatch(/\/convite\/\w+\?t=[\w-]+$/);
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

    // Bruno accepts with a CPF that does not match: leitor.
    const bruno = await outraPessoa(browser, page);
    await conta(bruno, "Bruno Lima", brunoEmail);
    // The invited e-mail alone is not enough: without the link's secret,
    // nothing to see.
    await bruno.goto(link.replace(/\?t=.*/, ""));
    await expect(bruno.getByText("Convite indisponível")).toBeVisible();
    await bruno.goto(link);
    await expect(
      bruno.getByRole("heading", {
        name: "Você foi convidado para Alfa Comercio Ltda como administrador.",
      }),
    ).toBeVisible();
    await shot(bruno, "aceite");
    await bruno.getByRole("radio", { name: /Bruno Lima/ }).click();
    await bruno.getByLabel("Seu CPF").fill("00065432100");
    await shot(bruno, "aceite-cpf");
    await bruno.getByRole("button", { name: "Aceitar convite" }).click();
    await expect(
      bruno.getByRole("heading", { name: "Os dados não conferem." }),
    ).toBeVisible();
    await expect(
      bruno.getByText(/Seu acesso à Alfa Comercio Ltda é de leitor/),
    ).toBeVisible();
    await shot(bruno, "leitor");
    await bruno.getByRole("button", { name: "Entrar no painel" }).click();
    await expect(bruno.getByText("Seu acesso · Leitor")).toBeVisible();
    await shot(bruno, "painel-leitor");

    // A leitor gives no profile, let alone one above their own.
    await bruno.goto(`${app}/convidar-socios`);
    await expect(bruno).toHaveURL(/\/dashboard/);
    const recusa = await bruno.evaluate(async (server) => {
      const r = await fetch(`${server}/api/auth/organization/invite-member`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "x@teste.dev", role: "admin" }),
      });
      return r.status;
    }, server);
    expect(recusa).toBe(403);

    // Ana is told, and reviews.
    await page.reload();
    await expect(
      page.getByText("Bruno Lima entrou como leitor. Os dados não conferem."),
    ).toBeVisible();
    await shot(page, "aviso");
    await page.getByRole("link", { name: "Revisar acesso" }).click();
    await expect(page).toHaveURL(/\/configuracoes\/usuarios/);
    await expect(
      page.getByText(/O convite era para administrador/),
    ).toBeVisible();
    await shot(page, "revisao");
    await page.getByRole("button", { name: "Manter como leitor" }).click();
    await expect(page.getByText("Acessos para revisar")).toHaveCount(0);
    await page.goto(`${app}/dashboard`);
    await expect(page.getByText(/entrou como leitor/)).toHaveCount(0);
    await bruno.reload();
    await expect(bruno.getByText("Acesso revisado · Leitor")).toBeVisible();
    await shot(bruno, "revisado");
    await bruno.context().close();
  });
}

test("not a partner: invitations after the plans, a match keeps admin", async ({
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
    await buscar(page, alfaNova());
    await page.getByRole("radio", { name: /Não sou sócio/ }).click();
    await expect(page.getByText(/sem o selo de sócio/)).toBeVisible();
    await shot(page, "operador");
    await page.getByRole("button", { name: "Continuar", exact: true }).click();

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
    await page.getByRole("button", { name: "Gerar convites" }).click();
    const link = await page
      .getByLabel("Link do convite de Ana Martins")
      .inputValue();

    const ana = await outraPessoa(browser, page);
    await conta(ana, "Ana Martins", anaEmail);
    await ana.goto(link);
    await ana.getByRole("radio", { name: /Ana Martins/ }).click();
    await ana.getByLabel("Seu CPF").fill("00012345601");
    await ana.getByRole("button", { name: "Aceitar convite" }).click();
    await expect(
      ana.getByRole("heading", { name: "Os dados conferem." }),
    ).toBeVisible();
    await expect(
      ana.getByText("Seu acesso à Alfa Comercio Ltda é de administrador."),
    ).toBeVisible();
    await shot(ana, "aceito");
    await ana.getByRole("button", { name: "Entrar no painel" }).click();
    await expect(ana.getByText("Seu acesso · Administrador")).toBeVisible();
    await shot(ana, "admin");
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
      await expect(page.getByText("Qual destes sócios é você?")).toHaveCount(0);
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
    await expect(page.getByText("Qual destes sócios é você?")).toHaveCount(0);
    await shot(page, "sem-cnpj");
    await page.context().clearCookies();
  }
});
