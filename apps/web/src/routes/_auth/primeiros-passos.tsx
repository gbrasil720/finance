import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { PrimeirosPassos } from "@/features/onboarding/primeiros-passos";
import { client } from "@/utils/orpc";

export const Route = createFileRoute("/_auth/primeiros-passos")({
  component: PrimeirosPassos,
  // Once per company, by whoever can manage it.
  beforeLoad: async ({ context }) => {
    if (!hasPermission(context.role, { organization: ["update"] }))
      throw redirect({ to: "/dashboard" });
    if ((await client.onboarding.status()).feito)
      throw redirect({ to: "/dashboard" });
  },
});
