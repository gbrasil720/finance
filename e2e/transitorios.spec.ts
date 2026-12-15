// The server going down and coming back, as the panel lives through it:
// reads retry by themselves, a longer outage shows one toast (not one per
// query) and recovers, offline shows a quiet note, and an expired session
// goes to the login keeping the page. API answers come from the demo data.
import { expect, type Page, test } from "@playwright/test";
import { demoResponse } from "../apps/web/demo-data";

/** The demo API, with `/rpc` answering `falha` while `fora(path)` says so. */
async function servidor(
  page: Page,
  fora: (path: string) => boolean,
  falha: "gateway" | "sessao" = "gateway",
) {
  await page.route(/\/(api\/auth|rpc)\//, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/rpc/") && fora(path)) {
      return falha === "sessao"
        ? route.fulfill({
            status: 401,
            json: {
              json: {
                defined: false,
                code: "UNAUTHORIZED",
                status: 401,
                message: "Unauthorized",
              },
            },
          })
        : // Cloudflare's own page: HTML, not our JSON.
          route.fulfill({
            status: 503,
            contentType: "text/html",
            body: "<html><body>Service Unavailable</body></html>",
          });
    }
    const json = demoResponse(path, request.postDataJSON()?.json);
    return json === undefined
      ? route.fulfill({ status: 403 })
      : route.fulfill({ json });
  });
}

const toast = (page: Page) =>
  page.locator("[data-sonner-toast]", {
    hasText: "O servidor está indisponível no momento",
  });

test("a short outage is retried without the person noticing", async ({
  page,
}) => {
  // The panel's own query fails twice: the third try (3 s later) works.
  let falhas = 0;
  await servidor(page, (p) => p.endsWith("/fluxo/caixa") && falhas++ < 2);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible({
    timeout: 10_000,
  });
  expect(falhas).toBe(3);
  await expect(toast(page)).toHaveCount(0);
  await expect(page.getByText("Não foi possível carregar")).toHaveCount(0);
});

test("a longer outage shows one toast and recovers when the server is back", async ({
  page,
}) => {
  let caido = true;
  await servidor(page, () => caido);
  await page.goto("/contas-a-pagar");
  // Every query gives up after its retries: still a single toast.
  await expect(toast(page)).toHaveCount(1, { timeout: 15_000 });
  await page.waitForTimeout(1500);
  await expect(toast(page)).toHaveCount(1);

  caido = false;
  await toast(page).getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.locator("main h1").first()).toBeVisible();
  await expect(page.getByText("Não foi possível carregar")).toHaveCount(0, {
    timeout: 10_000,
  });
});

test("offline shows a quiet note that goes away on reconnecting", async ({
  page,
  context,
}) => {
  await servidor(page, () => false);
  await page.goto("/dashboard");
  await expect(
    page.getByRole("heading", { name: "Visão geral" }),
  ).toBeVisible();
  const nota = page.getByRole("status").filter({ hasText: "Sem internet" });
  await context.setOffline(true);
  await expect(nota).toBeVisible();
  await context.setOffline(false);
  await expect(nota).toHaveCount(0);
});

test("an expired session goes to the login and keeps the page", async ({
  page,
}) => {
  let expirou = false;
  await servidor(page, () => expirou, "sessao");
  await page.goto("/contas-a-pagar");
  await expect(page.locator("main h1").first()).toBeVisible();
  expirou = true;
  await page.reload();
  await expect(page).toHaveURL(/\/login\?redirect=%2Fcontas-a-pagar/);
});
