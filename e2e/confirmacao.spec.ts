// End to end: confirming the company with the e-CNPJ, against a running
// app, like socios.spec.ts (same variables, E2E_ICP included):
//   apps/server/node_modules/.bin/tsx e2e/icp-teste.ts /tmp/ac.json > /tmp/raiz.pem
//   (server with ICP_TESTE=1 ICP_TESTE_PEM="$(cat /tmp/raiz.pem)", never in production)
//   E2E_APP_URL=… E2E_SERVER_URL=… E2E_SERVER_LOG=… E2E_BRASILAPI_PORT=…
//   E2E_ICP=/tmp/ac.json E2E_SHOTS=dir \
//   pnpm exec playwright test e2e/confirmacao.spec.ts --config e2e/live.config.ts
// Test certificates only, from a CA made for the run: never real ones.
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { brasilApiMock, mascara, novoCnpj } from "./brasilapi-mock";
import { assinar, certificado, icp, SENHA } from "./certificado";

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
  await page.screenshot({ path: `${shots}/confirmacao-${name}-${width}.png` });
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

async function conta(page: Page, nome: string, email: string) {
  await page.goto(`${app}/login`);
  await page.getByRole("button", { name: /Criar conta/ }).click();
  await page.getByLabel("Nome").fill(nome);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
  await page.getByRole("button", { name: "Criar conta", exact: true }).click();
  await expect(page.getByText("Confirme seu e-mail")).toBeVisible();
  await page.goto(await verificationLink(email));
  await expect(page).toHaveURL(/\/primeiros-passos|\/dashboard|\/convite/);
}

/** The company step of the first steps, for a CNPJ without partners. */
async function criarEmpresa(page: Page, cnpj: string) {
  await page.getByRole("button", { name: "Começar" }).click();
  await page.getByLabel("CNPJ").fill(mascara(cnpj));
  await page.getByRole("button", { name: "Buscar empresa" }).click();
  await expect(
    page.getByRole("heading", { name: "Confira os dados." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirmar" }).click();
}

async function aoPainel(page: Page) {
  await expect(
    page.getByRole("heading", { name: "Quanto você tem em caixa?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continuar depois" }).click();
  await page.getByRole("button", { name: "Ir ao painel" }).click();
  await expect(
    page.getByRole("heading", { name: "Visão geral" }),
  ).toBeVisible();
}

async function outraPessoa(browser: Browser, page: Page) {
  const ctx = await browser.newContext({ viewport: page.viewportSize() });
  return ctx.newPage();
}

const painel = (page: Page) => page.locator(".confirmar");

for (const [width, height] of [
  [390, 844],
  [1440, 900],
] as const) {
  test(`blocked until confirmed, the e-CNPJ, the invitation link and a taken CNPJ at ${width}`, async ({
    page,
    browser,
  }) => {
    test.skip(
      !app || !server || !log || !mockPort || !icp,
      "needs E2E_APP_URL, E2E_SERVER_URL, E2E_SERVER_LOG, E2E_BRASILAPI_PORT and E2E_ICP",
    );
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height });
    const run = `${width}-${Date.now()}`;
    const cnpj = novoCnpj("0004");
    await conta(page, "Ana Martins", `ana-${run}@teste.dev`);
    await criarEmpresa(page, cnpj);
    await aoPainel(page);

    // The server refuses an invitation from a company not confirmed.
    const recusa = await page.evaluate(async (server) => {
      const r = await fetch(`${server}/api/auth/organization/invite-member`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "x@teste.dev", role: "leitor" }),
      });
      return r.status;
    }, server);
    expect(recusa).toBe(403);

    // Inviting opens the panel instead.
    await page.goto(`${app}/configuracoes/usuarios`);
    await page.getByRole("button", { name: "Convidar" }).click();
    await expect(
      page.getByRole("heading", {
        name: "Confirme que você representa a empresa",
      }),
    ).toBeVisible();
    await expect(
      painel(page).getByText(/Para convidar pessoas para a empresa/),
    ).toBeVisible();
    // The ERP first, then the certificate.
    const opcoes = painel(page).locator(".metodo");
    await expect(opcoes.first()).toContainText("Conectar ERP");
    await expect(opcoes.first()).toContainText(/Pelo Bling, com uma nota/);
    await expect(opcoes.nth(1)).toContainText("Certificado digital (e-CNPJ)");
    await shot(page, "pedido");

    // Bling connected, no proof yet (the server's answer, changed here).
    await page.route("**/rpc/confirmacao/status*", async (rota) => {
      const r = await rota.fetch();
      const corpo = await r.json();
      corpo.json.erp = "conectado";
      await rota.fulfill({ response: r, json: corpo });
    });
    await page.reload();
    await page.getByRole("button", { name: "Convidar" }).click();
    await expect(opcoes.first()).toContainText("Bling conectado");
    await expect(opcoes.first()).toContainText(
      "A confirmação acontece quando encontrarmos uma nota fiscal emitida por este CNPJ no ERP.",
    );
    await expect(opcoes.nth(1)).toBeVisible();
    await shot(page, "erp-conectado");
    await page.unroute("**/rpc/confirmacao/status*");
    await painel(page)
      .getByRole("button", { name: /Certificado digital \(e-CNPJ\)/ })
      .click();
    await expect(
      page.getByRole("heading", { name: "Escolha o certificado digital" }),
    ).toBeVisible();
    await shot(page, "arquivo");

    // A token's certificate has no key in a file: said plainly.
    const cer = join(tmpdir(), `token-${run}.cer`);
    writeFileSync(cer, JSON.parse(readFileSync(icp as string, "utf8")).raizPem);
    await painel(page).locator('input[type="file"]').setInputFiles(cer);
    await shot(page, "senha-vazia");
    await painel(page).getByLabel("Senha").fill(SENHA);
    await painel(page)
      .getByRole("button", { name: "Assinar e confirmar" })
      .click();
    await expect(
      painel(page).getByText(/Certificados em token ou cartão/),
    ).toBeVisible();
    await shot(page, "token");

    // Each way a certificate fails.
    const falhas: [string, string, RegExp, string?][] = [
      [
        certificado(novoCnpj("0004")),
        "divergente",
        /CNPJ do certificado é diferente/,
      ],
      [certificado(cnpj), "senha", /Senha incorreta/, "errada"],
      [
        certificado(cnpj, { vencido: true }),
        "vencido",
        /Este certificado venceu/,
      ],
      [certificado(cnpj, { outraAc: true }), "cadeia", /cadeia ICP-Brasil/],
    ];
    for (const [arquivo, nome, texto, senha] of falhas) {
      const outro = painel(page).getByRole("button", {
        name: /Escolher outro arquivo|Trocar/,
      });
      if (await outro.first().isVisible()) await outro.first().click();
      await assinar(page, arquivo, senha);
      await expect(painel(page).getByText(texto)).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, nome);
    }

    // The right one.
    await painel(page).getByRole("button", { name: "Trocar" }).click();
    await assinar(page, certificado(cnpj));
    await expect(
      page.getByRole("heading", { name: "Empresa confirmada" }),
    ).toBeVisible({ timeout: 20_000 });
    await shot(page, "sucesso");
    await painel(page).getByRole("button", { name: "Continuar" }).click();
    await expect(painel(page)).toHaveCount(0);

    // The check by the company's name, with how and when.
    if (width < 801) await page.getByRole("button", { name: "Menu" }).click();
    const marca = page
      .getByRole("img", { name: /Confirmada pelo certificado digital em/ })
      .last();
    await expect(marca).toBeVisible();
    await marca.hover();
    await shot(page, "menu");
    if (width < 801) await page.keyboard.press("Escape");

    // Now the invitation: a secret link to copy.
    const convidado = `bia-${run}@teste.dev`;
    await page.getByRole("button", { name: "Convidar" }).click();
    await page.getByLabel("E-mail").fill(convidado);
    await page.getByRole("button", { name: "Criar convite" }).click();
    await expect(
      page.getByRole("heading", { name: "Link do convite" }),
    ).toBeVisible();
    const link = await page.getByRole("textbox", { name: "Link" }).inputValue();
    expect(link).toMatch(/\/convite\/\w+#t=[\w-]+$/);
    await shot(page, "link");
    await page.getByRole("button", { name: "Fechar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText(convidado)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Gerar novo link" }),
    ).toBeVisible();
    await shot(page, "usuarios");

    // Settings show it too.
    await page.goto(`${app}/configuracoes/empresa`);
    await expect(
      page.getByText(/Confirmada pelo certificado digital em/).last(),
    ).toBeVisible();
    await shot(page, "empresa");

    // The invited account accepts with the link, never without it.
    const bia = await outraPessoa(browser, page);
    await conta(bia, "Bia Souza", convidado);
    await bia.goto(link.replace(/#t=.*/, ""));
    await expect(bia.getByText("Convite indisponível")).toBeVisible();
    await bia.goto(link);
    await bia.getByRole("button", { name: "Aceitar convite" }).click();
    await expect(
      bia.getByRole("heading", { name: "Visão geral" }),
    ).toBeVisible();
    await bia.context().close();

    // Another account with the same CNPJ: neutral words, the certificate
    // creates its own company, born confirmed.
    const carla = await outraPessoa(browser, page);
    await conta(carla, "Carla Lima", `carla-${run}@teste.dev`);
    await criarEmpresa(carla, cnpj);
    await expect(
      carla.getByText(
        "Para continuar com este CNPJ, confirme que você representa a empresa com o certificado digital.",
      ),
    ).toBeVisible();
    await expect(
      carla.getByRole("heading", { name: "Qual é o CNPJ da sua empresa?" }),
    ).toBeVisible();
    await expect(carla.getByText(/cliente|outra conta/i)).toHaveCount(0);
    await shot(carla, "duplicado");
    await carla
      .getByRole("button", { name: /Certificado digital \(e-CNPJ\)/ })
      .click();
    await assinar(carla, certificado(cnpj));
    await expect(
      carla.getByRole("heading", { name: "Empresa confirmada" }),
    ).toBeVisible({ timeout: 20_000 });
    await shot(carla, "duplicado-sucesso");
    await carla.getByRole("button", { name: "Criar minha empresa" }).click();
    await aoPainel(carla);
    await carla.goto(`${app}/configuracoes/empresa`);
    await expect(
      carla.getByText(/Confirmada pelo certificado digital em/).last(),
    ).toBeVisible();

    // "Nova empresa" in the workspace: the same path, from the settings form.
    await carla.goto(`${app}/onboarding/empresa`);
    await carla.getByLabel("CNPJ").fill(mascara(cnpj));
    await expect(
      carla.getByText("Confira os dados antes de continuar."),
    ).toBeVisible();
    // The identifier is unique across accounts: one per run.
    await carla.getByLabel("Identificador da empresa").fill(`alfa-${run}`);
    await carla.getByRole("button", { name: "Criar empresa" }).click();
    await expect(
      carla.getByText(
        "Para continuar com este CNPJ, confirme que você representa a empresa com o certificado digital.",
      ),
    ).toBeVisible();
    await shot(carla, "nova-empresa");
    await carla
      .getByRole("button", { name: /Certificado digital \(e-CNPJ\)/ })
      .click();
    await assinar(carla, certificado(cnpj));
    await carla.getByRole("button", { name: "Criar minha empresa" }).click();
    // The panel sends a new company on to its first steps.
    await expect(carla).toHaveURL(/\/dashboard|\/primeiros-passos/);
    await carla.goto(`${app}/configuracoes/empresa`);
    await expect(
      carla.getByText(/Confirmada pelo certificado digital em/).last(),
    ).toBeVisible();
    await carla.context().close();
  });
}
