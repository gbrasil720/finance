import { createFileRoute, redirect } from "@tanstack/react-router";
import { authClient } from "@/features/auth/lib/auth-client";
import { org, Retry, unwrap } from "@/features/company/common";
import { Shell } from "@/features/company/shell";
export const Route = createFileRoute("/_auth")({
  component: Shell,
  errorComponent: Retry,
  beforeLoad: async ({ location }) => {
    const { data: session, error } = await authClient.getSession();
    if (error) throw error;
    if (!session) throw redirect({ to: "/login" });
    const companies = unwrap(await org.list());
    let active = companies.find(
      (c) => c.id === session.session.activeOrganizationId,
    );
    if (!active && companies[0]) {
      active = companies[0];
      unwrap(await org.setActive({ organizationId: active.id }));
    }
    if (
      !active &&
      !["/onboarding/empresa", "/configuracoes/seguranca"].includes(
        location.pathname,
      )
    )
      throw redirect({ to: "/onboarding/empresa" });
    const member = active ? unwrap(await org.getActiveMember()) : null;
    return { user: session.user, active, companies, role: member?.role ?? "" };
  },
});
