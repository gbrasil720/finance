import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { ConvidarSocios } from "@/features/onboarding/convites";

export const Route = createFileRoute("/_auth/convidar-socios")({
  component: ConvidarSocios,
  beforeLoad: ({ context }) => {
    if (
      !context.active ||
      !hasPermission(context.role, { invitation: ["create"] })
    )
      throw redirect({ to: "/dashboard" });
  },
});
