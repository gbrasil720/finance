import type { RoleName } from "@gestor-financeiro/auth/permissions";
import { client } from "@/utils/orpc";
import { activate, useAction } from "../company/common";
import { profiles } from "../company/profiles";
import { iniciais, Moldura } from "./socios";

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

/** Drops this tab's copy of an invitation's secret, once used. */
export const esquecerConvite = (id: string) =>
  sessionStorage.removeItem(chave(id));

type Socio = NonNullable<
  Awaited<ReturnType<typeof client.convite.ver>>["socio"]
>;

/**
 * Accepting a partner invitation: the admin who shared the link vouched for
 * who got it, and the profile is theirs to give. The person says whether
 * they are the partner the invitation was made for ("Sou eu") or not:
 * accepted either way, declared only in the first.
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
  const aceitar = (souEu: boolean) =>
    action.run(async () => {
      const r = await client.convite.aceitar({ id, t, souEu });
      esquecerConvite(id);
      await activate(r.organizationId ?? organizationId);
    });
  return (
    <Moldura>
      <h1>
        Você foi convidado para <em>{empresa}</em> como {perfil}.
      </h1>
      {socio ? (
        <section className="qsa">
          <h2>Quem é você nesta empresa?</h2>
          <p className="note">O convite foi feito para este sócio.</p>
          <div className="socio-card">
            <span className="avatar" aria-hidden="true">
              {iniciais(socio.nome)}
            </span>
            <span className="grow">
              {socio.nome}
              <small>{socio.qualificacao}</small>
            </span>
          </div>
          <p className="note">
            Essa declaração não confirma a empresa nem altera suas permissões.
          </p>
          {action.feedback}
          <div className="actions escolha">
            <button
              type="button"
              className="primary"
              disabled={action.busy}
              onClick={() => aceitar(true)}
            >
              {action.busy ? "Aceitando…" : "Sou eu"}
            </button>
            <button
              type="button"
              disabled={action.busy}
              onClick={() => aceitar(false)}
            >
              Não sou este sócio
            </button>
          </div>
        </section>
      ) : (
        <>
          {action.feedback}
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={action.busy}
              onClick={() => aceitar(true)}
            >
              {action.busy ? "Aceitando…" : "Aceitar convite"}
            </button>
          </div>
        </>
      )}
    </Moldura>
  );
}
