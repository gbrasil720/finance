export default {
  "version": "0.7.2",
  "createdAt": "2026-12-12T21:40:08.046Z",
  "layout": {
    "preset": "standard"
  },
  "architecture": "feature",
  "database": "postgres",
  "orm": "drizzle",
  "backend": "hono",
  "runtime": "node",
  "frontend": [
    "tanstack-router"
  ],
  "addons": [
    "turborepo",
    "biome",
    "lefthook",
    "s3-storage"
  ],
  "examples": [],
  "testing": [
    "vitest",
    "playwright"
  ],
  "auth": "better-auth",
  "payments": [
    "abacatepay"
  ],
  "observability": [],
  "communication": [
    "resend",
    "arara"
  ],
  "packageManager": "pnpm",
  "dbSetup": "docker",
  "api": "orpc",
  "webDeploy": "docker",
  "serverDeploy": "docker"
};
