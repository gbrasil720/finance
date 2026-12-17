import { defineConfig } from "@playwright/test";

/** Runs specs against an app that is already up (see primeiros-passos.spec.ts). */
export default defineConfig({
  testDir: ".",
  testMatch: [
    "primeiros-passos.spec.ts",
    "socios.spec.ts",
    "confirmacao.spec.ts",
  ],
  reporter: "list",
  workers: 1,
  use: { trace: "retain-on-failure" },
});
