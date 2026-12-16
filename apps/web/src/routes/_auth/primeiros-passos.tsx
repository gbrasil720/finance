import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { PrimeirosPassos } from "@/features/onboarding/primeiros-passos";
import { telas } from "@/features/onboarding/rascunho";
import { client } from "@/utils/orpc";

export const Route = createFileRoute("/_auth/primeiros-passos")({
  component: PrimeirosPassos,
  // Each step is a history entry, so the browser's back and forward walk them.
  validateSearch: z.object({
    etapa: z.enum(telas).optional().catch(undefined),
  }),
  // Once per company, by whoever created it. Without a company yet, the
  // first step creates one (invited members always arrive with theirs).
  beforeLoad: async ({ context, cause }) => {
    // Moving between steps: checked on the way in already.
    if (cause === "stay" || !context.active) return;
    if (!hasPermission(context.role, { organization: ["update"] }))
      throw redirect({ to: "/dashboard" });
    const { feito, criador } = await client.onboarding.status();
    if (feito || !criador) throw redirect({ to: "/dashboard" });
  },
});
