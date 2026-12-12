import type { RoleName } from "@gestor-financeiro/auth/permissions";
import { Button } from "@gestor-financeiro/ui/components/button";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { authClient } from "@/features/auth/lib/auth-client";
import {
  activate,
  Center,
  org,
  unwrap,
  useAction,
} from "@/features/company/common";
import { profiles } from "@/features/company/profiles";
export const Route = createFileRoute("/convite/$id")({
  beforeLoad: async ({ location }) => {
    if (!(await authClient.getSession()).data)
      throw redirect({
        href: `/login?redirect=${encodeURIComponent(location.pathname)}`,
      });
  },
  loader: async ({ params }) =>
    unwrap(await org.getInvitation({ query: { id: params.id } })),
  errorComponent: () => (
    <Center title="Convite indisponível">
      <p>
        Confira se entrou com o e-mail convidado e se o convite ainda é válido.
      </p>
      <a href="/dashboard">Ir para minha conta</a>
    </Center>
  ),
  component: Invite,
});
function Invite() {
  const invite = Route.useLoaderData();
  const action = useAction();
  const data = { invitationId: invite.id };
  return (
    <Center title={invite.organizationName}>
      <p>
        Você recebeu um convite de {invite.inviterEmail} para participar como{" "}
        {profiles[invite.role as RoleName]?.[0] ?? invite.role}.
      </p>
      <p>
        Conta convidada
        <br />
        <strong>{invite.email}</strong>
      </p>
      {action.feedback}
      <Button
        disabled={action.busy}
        onClick={() =>
          action.run(async () => {
            unwrap(await org.acceptInvitation(data));
            await activate(invite.organizationId);
          })
        }
      >
        Aceitar convite
      </Button>
      <Button
        variant="outline"
        disabled={action.busy}
        onClick={() =>
          action.run(async () => {
            unwrap(await org.rejectInvitation(data));
            location.assign("/dashboard");
          })
        }
      >
        Recusar convite
      </Button>
    </Center>
  );
}
