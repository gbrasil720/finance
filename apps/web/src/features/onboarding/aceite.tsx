import type { RoleName } from "@gestor-financeiro/auth/permissions";
import { client } from "@/utils/orpc";
import { activate, useAction } from "../company/common";
import { profiles } from "../company/profiles";
import { ListaSocios, Moldura } from "./socios";

const chave = (id: string) => `convite:${id}`;

/**
 * The secret of a partner invitation's link. It comes in the fragment
 * (#t=…), which never reaches a server, log or the sign-in redirect; kept
 * for this tab under the invitation's id and taken off the address.
 */
export function segredoDoConvite(id: string) {
  const t = new URLSearchParams(window.location.hash.slice(1)).get("t");
  if (t) {
    sessionStorage.setItem(chave(id), t);
    const { pathname, search } = window.location;
    history.replaceState(history.state, "", pathname + search);
  }
  return sessionStorage.getItem(chave(id)) ?? undefined;
}

type Socio = NonNullable<
  Awaited<ReturnType<typeof client.convite.ver>>["socio"]
>;

/**
 * Accepting a partner invitation: the admin who shared the link vouched for
 * who got it, and the profile is theirs to give. The person declares the
 * partner the invitation was made for: shown chosen, the only option.
 */
export function AceiteSocio({
  id,
  t,
  empresa,
  organizationId,
  papel,
  socio,
}: {
  id: string;
  /** The secret of the invitation link. */
  t: string;
  empresa: string;
  organizationId: string;
  papel: RoleName;
  socio: Socio | null;
}) {
  const action = useAction();
  const perfil = (profiles[papel]?.[0] ?? papel).toLowerCase();
  return (
    <Moldura>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          action.run(async () => {
            const r = await client.convite.aceitar({ id, t });
            sessionStorage.removeItem(chave(id));
            await activate(r.organizationId ?? organizationId);
          });
        }}
      >
        <h1>
          Você foi convidado para <em>{empresa}</em> como {perfil}.
        </h1>
        {socio && (
          <section className="qsa">
            <h2>Qual destes sócios é você?</h2>
            <ListaSocios
              socios={[
                {
                  chave: socio.id,
                  nome: socio.nome,
                  qualificacao: socio.qualificacao,
                },
              ]}
              valor={socio.id}
              mudar={() => {}}
            />
            <p className="note">
              Ao aceitar, você declara ser este sócio. Um administrador pode
              desfazer a declaração.
            </p>
          </section>
        )}
        {action.feedback}
        <div className="actions">
          <button type="submit" className="primary" disabled={action.busy}>
            {action.busy ? "Aceitando…" : "Aceitar convite"}
          </button>
        </div>
      </form>
    </Moldura>
  );
}
