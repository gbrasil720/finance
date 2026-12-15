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
    // Back here after signing in.
    if (!session)
      throw redirect({
        href: `/login?redirect=${encodeURIComponent(location.href)}`,
      });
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
      !["/primeiros-passos", "/configuracoes/seguranca"].includes(
        location.pathname,
      )
    )
      // No company yet: the first steps start by creating it.
      throw redirect({ to: "/primeiros-passos" });
    // By id, not by the session's active company: read right after a
    // company is created or switched, the session may not show it yet
    // (Better Auth answers 400 "no active organization").
    const member = active
      ? unwrap(
          await org.getActiveMemberRole({
            query: { organizationId: active.id },
          }),
        )
      : null;
    return { user: session.user, active, companies, role: member?.role ?? "" };
  },
});
