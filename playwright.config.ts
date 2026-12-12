import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:3001";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  webServer: {
    // Prefer the web-only workspace script when a monorepo task runner is present.
    command: "pnpm run dev:web",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
