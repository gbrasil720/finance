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
import {
  AceiteSocio,
  esquecerConvite,
  segredoDoConvite,
} from "@/features/onboarding/aceite";
import { client } from "@/utils/orpc";
export const Route = createFileRoute("/convite/$id")({
  beforeLoad: async ({ location, params }) => {
    // The invitation's secret, read off the address before anything.
    segredoDoConvite(params.id);
    if (!(await authClient.getSession()).data)
      // Without the secret: it waits in this tab.
      throw redirect({
        href: `/login?redirect=${encodeURIComponent(location.pathname)}`,
      });
  },
  loader: async ({ params }) => {
    const t = segredoDoConvite(params.id);
    const [invite, socio] = await Promise.all([
      org.getInvitation({ query: { id: params.id } }).then(unwrap),
      // Checks the secret; for a partner invitation, the partner it was made for.
      client.convite.ver({ id: params.id, t }),
    ]);
    return { ...invite, ...socio, t: t ?? "" };
  },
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
  if (invite.deSocio)
    return (
      <AceiteSocio
        id={invite.id}
        t={invite.t}
        empresa={invite.organizationName}
        organizationId={invite.organizationId}
        papel={invite.role as RoleName}
        socio={invite.socio}
      />
    );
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
            const r = await client.convite.aceitar({
              id: invite.id,
              t: invite.t,
            });
            esquecerConvite(invite.id);
            await activate(r.organizationId);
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
