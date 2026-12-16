# gestor-financeiro

This project was created with [kubojs](https://github.com/albuquerquesz/kubo), a modern TypeScript stack that combines React, TanStack Router, Hono, ORPC, and more.

## Features

- **TypeScript** - For type safety and improved developer experience
- **Resend** - Transactional email via packages/email
- **AraraHQ** - WhatsApp messaging through the official Node SDK
- **TanStack Router** - File-based routing with full type safety
- **TailwindCSS** - Utility-first CSS for rapid UI development
- **Shared UI package** - shadcn/ui primitives live in `packages/ui`
- **Hono** - Lightweight, performant server framework
- **oRPC** - End-to-end type-safe APIs with OpenAPI integration
- **Node.js** - Runtime environment
- **Drizzle** - TypeScript-first ORM
- **PostgreSQL** - Database engine
- **Authentication** - Better-Auth
- **AbacatePay** - Hosted checkout with webhook-driven payment reconciliation
- **Turborepo** - Optimized monorepo build system
- **Biome** - Linting and formatting
- **S3-compatible Storage** - Typed bucket abstraction for AWS S3, Cloudflare R2, MinIO, and Backblaze

## Getting Started

First, install the dependencies:

```bash
pnpm install
```
## Database Setup

This project uses PostgreSQL with Drizzle ORM.

1. Make sure you have a PostgreSQL database set up.
2. Update your `apps/server/.env` file with your PostgreSQL connection details.

3. Apply the schema to your database:
```bash
pnpm run db:push
```

## AbacatePay Setup

This project includes a sample hosted-checkout integration for AbacatePay.

1. Configure these variables in `apps/server/.env`:

- `ABACATEPAY_API_KEY`: your AbacatePay API key for server-to-server checkout creation
- `ABACATEPAY_WEBHOOK_SECRET`: shared secret used in the webhook URL query string
- `ABACATEPAY_PUBLIC_KEY`: public key used to verify `X-Webhook-Signature`
- `ABACATEPAY_RETURN_URL`: where AbacatePay sends users when they leave checkout
- `ABACATEPAY_COMPLETION_URL`: success page that reads local checkout status after webhook reconciliation

2. Make sure `CORS_ORIGIN` in `apps/server/.env` matches your local web app URL.

3. Apply the schema before testing checkout:
```bash
pnpm run db:push
```

4. Build from the project root after env is configured:
```bash
pnpm run build
```

5. Start the app and trigger the sample hosted checkout from the generated UI.

6. Configure this webhook URL in AbacatePay:
   `http://localhost:3000/api/payments/abacatepay/webhook?webhookSecret=YOUR_WEBHOOK_SECRET`

7. After payment, verify the success page and status endpoint reflect the locally stored checkout state instead of trusting the redirect alone.

### Production note

The scaffold keeps a placeholder `prod_your_product_id` in `packages/payments/src/lib/abacatepay.ts`. Replace that hardcoded product ID in code before using this integration for real transactions.

## First steps (onboarding)

After a company is created, `/dashboard` sends its admin to `/primeiros-passos`
once: balance, revenue band and recurring bills, a 30/60-day cash projection,
then a soft paywall during the 14-day trial. The projection runs in the browser
(`packages/auth/src/primeiros-passos.ts`); the draft stays in `localStorage`
per company, and "Continuar depois" stops the redirect in that browser.

Concluding calls `onboarding.concluir` once per company and writes a row to
`onboarding` (`concluido` or `pulado`). Only with "Usar estes valores" does it
save the simulation: a "Conta principal" with the opening balance (when the
company has no account yet) and 12 monthly títulos per bill, marked as
estimates in `observacao`. "Só explorar" saves nothing. There is no
ready-made example: the steps run on the company's own numbers.
Companies that existed before the migration are marked `pulado`.

Picking a plan stores it in `onboarding.plano`. When that plan is on sale
(`ABACATEPAY_PRODUTO_*` set), the app then opens the AbacatePay checkout through
`assinatura.assinar`; otherwise the choice stays an intention and the trial
goes on. "Decidir depois" goes to the panel with no plan.

The paywall art's position lives in one block of CSS variables at the end of
`apps/web/src/features/onboarding/onboarding.css`.

End to end, against a running server (no `RESEND_API_KEY`, so it logs the
e-mail link) and web app:

```bash
E2E_APP_URL=http://localhost:3001 E2E_SERVER_LOG=server.log \
  pnpm exec playwright test --config e2e/live.config.ts
```

## Resend Setup

This project includes a `packages/email` helper powered by [Resend](https://resend.com).

Keys are **optional for local first run** — the app starts without them. `sendEmail` throws only when you call it without `RESEND_API_KEY`.

1. Create an API key at [resend.com/api-keys](https://resend.com/api-keys).
2. Set `RESEND_API_KEY` (and optionally `RESEND_FROM_EMAIL`) in the server `.env`.
3. For production, verify a domain and replace the default test From address (`onboarding@resend.dev`).

```ts
import { sendEmail } from "@your-project/email";

await sendEmail({
  to: "user@example.com",
  subject: "Hello",
  html: "<strong>It works!</strong>",
});
```

See the [Node.js guide](https://resend.com/docs/send-with-nodejs).

## AraraHQ Setup

This project includes the official [AraraHQ Node SDK](https://docs.ararahq.com/sdks/node) for WhatsApp messaging.

1. Create an AraraHQ API key.
2. Set `ARARA_API_KEY` in `the server .env`.
3. Use the SDK only from server code. AraraHQ is not generated for browser code or Edge/Workers runtimes.
4. With Convex, call the generated `api.arara.execute` Node Action.

```ts
import { arara } from "@gestor-financeiro/arara";

await arara.sendMessage({
  receiver: "whatsapp:+5511999999999",
  body: "Olá!",
});

await arara.getMessage("ara_msg_xxx");
await arara.listTemplates();
```

The package also exposes template creation and template-status helpers. See the [official SDK docs](https://docs.ararahq.com/sdks/node).

Then, run the development server:

```bash
pnpm run dev
```

Open [http://localhost:3001](http://localhost:3001) in your browser to see the web application.
The API is running at [http://localhost:3000](http://localhost:3000).

## UI Customization

React web apps in this stack share shadcn/ui primitives through `packages/ui`.

- Change design tokens and global styles in `packages/ui/src/styles/globals.css`
- Update shared primitives in `packages/ui/src/components/*`
- Adjust shadcn aliases or style config in `packages/ui/components.json` and `apps/web/components.json`

### Add more shared components

Run this from the project root to add more primitives to the shared UI package:

```bash
npx shadcn@latest add accordion dialog popover sheet table -c packages/ui
```

Import shared components like this:

```tsx
import { Button } from "@gestor-financeiro/ui/components/button";
```

### Add app-specific blocks

If you want to add app-specific blocks instead of shared primitives, run the shadcn CLI from `apps/web`.

## Deployment

### Docker Compose

- Target: web + server
- Config: `docker-compose.yml` (app Dockerfiles live in `apps/*/Dockerfile`)
- Build images: pnpm run docker:build
- Start: pnpm run docker:up
- Logs: pnpm run docker:logs
- Stop: pnpm run docker:down

Environment variables are read from each app's `.env` file (baked into web builds for public variables) and overridden in `docker-compose.yml` for container networking.

For more details, see the guide on [Deploying with Docker Compose](https://www.kubojs.dev/docs/guides/docker).

## Git Hooks and Formatting

- Run checks: `pnpm run check`

## Project Structure

```
gestor-financeiro/
├── apps/
│   ├── web/         # Frontend application (React + TanStack Router)
│   └── server/      # Backend API (Hono, ORPC)
├── packages/
│   ├── ui/          # Shared shadcn/ui components and styles
│   ├── api/         # API layer / business logic
│   ├── auth/        # Authentication configuration & logic
│   ├── db/          # Database schema & queries
│   └── payments/    # AbacatePay runtime and webhook helpers
│   └── storage/     # S3-compatible object storage adapter
```

## Available Scripts

- `pnpm run dev`: Start all applications in development mode
- `pnpm run build`: Build all applications
- `pnpm run dev:web`: Start only the web application
- `pnpm run dev:server`: Start only the server
- `pnpm run check-types`: Check TypeScript types across all apps
- `pnpm run db:push`: Push schema changes to database
- `pnpm run db:generate`: Generate database client/types
- `pnpm run db:migrate`: Run database migrations
- `pnpm run db:studio`: Open database studio UI
- `pnpm run check`: Run Biome formatting and linting
- `pnpm run docker:build`: Build the Docker Compose images
- `pnpm run docker:up`: Build and start the Docker Compose stack
- `pnpm run docker:logs`: Tail logs from the Docker Compose stack
- `pnpm run docker:down`: Stop the Docker Compose stack
