import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createEnv } from "@t3-oss/env-core";
import { config } from "dotenv";
import { z } from "zod";

// Load monorepo package env relative to this file (not process.cwd()).
// Turbo/`bun run` from the workspace root would otherwise miss apps/*/ .env.
const envFilePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../apps/server/.env",
);
config({ path: envFilePath });

export const env = createEnv({
  server: {
    DATABASE_URL: z.string().min(1),
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.url(),

    ABACATEPAY_API_KEY: z.string().min(1),
    ABACATEPAY_WEBHOOK_SECRET: z.string().min(1),
    ABACATEPAY_PUBLIC_KEY: z.string().min(1),
    ABACATEPAY_RETURN_URL: z.url(),
    ABACATEPAY_COMPLETION_URL: z.url(),
    // Monthly products (prod_...) of each plan; unset = plan not for sale yet.
    ABACATEPAY_PRODUTO_ESSENCIAL: z.string().min(1).optional(),
    ABACATEPAY_PRODUTO_PROFISSIONAL: z.string().min(1).optional(),
    ABACATEPAY_PRODUTO_EMPRESARIAL: z.string().min(1).optional(),
    ABACATEPAY_PRODUTO_FISCAL: z.string().min(1).optional(),
    // CNPJ lookups; tests and the E2E point it at a local stand-in.
    BRASILAPI_URL: z.url().optional(),
    CORS_ORIGIN: z.url(),
    // Encrypts ERP credentials at rest (32+ random characters). Unset = ERP
    // connectors are off. Rotating it means every company connects again.
    ERP_CRED_KEY: z.string().min(32).optional(),
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
    RESEND_API_KEY: z.string().min(1).optional(),
    // Test-only default; replace with a verified domain sender for production.
    RESEND_FROM_EMAIL: z
      .string()
      .min(1)
      .default("Acme <onboarding@resend.dev>"),
  },
  runtimeEnv: process.env,
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  emptyStringAsUndefined: true,
});
