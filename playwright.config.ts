import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:43871";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  webServer: {
    command:
      "pnpm --filter web build && pnpm --filter web serve --host 127.0.0.1 --port 43871 --strictPort",
    url: baseURL,
    reuseExistingServer: false,
  },
});
