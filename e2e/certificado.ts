// The e-CNPJ in the E2E: holder certificates from the test CA of
// icp-teste.ts (E2E_ICP), written as .pfx files to upload.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import {
  type AcDeTeste,
  acDePem,
  pkiDeTeste,
} from "../packages/auth/src/certificado-teste";

export const icp = process.env.E2E_ICP;
let ac: AcDeTeste | undefined;
const pasta = mkdtempSync(join(tmpdir(), "e2e-icp-"));
export const SENHA = "senha-do-certificado";

/** A .pfx for `cnpj`; `outraAc` signs it with an untrusted CA. */
export function certificado(
  cnpj: string,
  { vencido = false, outraAc = false } = {},
) {
  ac ??= acDePem(readFileSync(icp as string, "utf8"));
  const { pfx } = pkiDeTeste(cnpj, {
    vencido,
    ...(outraAc ? {} : { ac }),
  });
  const arquivo = join(
    pasta,
    `${cnpj}${vencido ? "-vencido" : ""}${outraAc ? "-outra" : ""}.pfx`,
  );
  writeFileSync(arquivo, pfx);
  return arquivo;
}

/** In the open panel: picks the file and signs with the password. */
export async function assinar(page: Page, arquivo: string, senha = SENHA) {
  const painel = page.locator(".confirmar");
  const escolher = painel.getByRole("button", {
    name: /Certificado digital \(e-CNPJ\)/,
  });
  if (await escolher.isVisible()) await escolher.click();
  await painel.locator('input[type="file"]').setInputFiles(arquivo);
  await painel.getByLabel("Senha").fill(senha);
  await painel.getByRole("button", { name: "Assinar e confirmar" }).click();
}

/** The whole confirmation, from the open panel to "Empresa confirmada". */
export async function confirmar(page: Page, cnpj: string) {
  await expect(
    page.getByRole("heading", {
      name: "Confirme que você representa a empresa",
    }),
  ).toBeVisible();
  await assinar(page, certificado(cnpj));
  await expect(
    page.getByRole("heading", { name: "Empresa confirmada" }),
  ).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.locator(".confirmar")).toHaveCount(0);
}
