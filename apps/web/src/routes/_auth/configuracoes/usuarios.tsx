import {
  hasPermission,
  type RoleName,
  roleNames,
} from "@gestor-financeiro/auth/permissions";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { org, Retry, unwrap, useAction } from "@/features/company/common";
import { profiles } from "@/features/company/profiles";
export const Route = createFileRoute("/_auth/configuracoes/usuarios")({
  component: Users,
});
const options = roleNames.map((r) => (
  <option key={r} value={r}>
    {profiles[r][0]}
  </option>
));
function Users() {
  const { active, user, role } = Route.useRouteContext();
  const manage = hasPermission(role, { member: ["update", "delete"] });
  const invite = hasPermission(role, { invitation: ["create", "cancel"] });
  const dialog = useRef<HTMLDialogElement>(null);
  const [profile, select] = useState<RoleName>("leitor");
  const [offset, page] = useState(0);
  const action = useAction();
  const send = useAction();
  const members = useQuery({
    queryKey: ["members", active?.id, offset],
    queryFn: async () =>
      unwrap(await org.listMembers({ query: { limit: 25, offset } })),
  });
  const invitations = useQuery({
    enabled: invite,
    queryKey: ["invites", active?.id],
    queryFn: async () => unwrap(await org.listInvitations()),
  });
  const pending =
    invitations.data?.filter(
      (i) => i.status === "pending" && new Date(i.expiresAt) > new Date(),
    ) ?? [];
  return (
    <>
      <div className="line">
        <h1>Usuários</h1>
        {invite && (
          <Button onClick={() => dialog.current?.showModal()}>Convidar</Button>
        )}
      </div>
      {action.feedback}
      <section className="panel">
        <h2>Membros da empresa</h2>
        {members.isError ? (
          <Retry />
        ) : members.isPending ? (
          <p role="status">Carregando membros…</p>
        ) : (
          <>
            <div className="scroll">
              <table aria-label="Membros da empresa">
                <thead>
                  <tr>
                    <th>Nome e e-mail</th>
                    <th>Perfil</th>
                    <th>Entrada</th>
                    {manage && <th className="member-action">Ações</th>}
                  </tr>
                </thead>
                <tbody>
                  {members.data.members.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <b>{m.user.name}</b>
                        <p>{m.user.email}</p>
                      </td>
                      <td>
                        {manage && m.userId !== user.id ? (
                          <select
                            disabled={action.busy}
                            aria-label={`Perfil de ${m.user.email}`}
                            value={m.role}
                            onChange={(e) => {
                              const role = e.target.value as RoleName;
                              action.run(async () => {
                                unwrap(
                                  await org.updateMemberRole({
                                    memberId: m.id,
                                    role,
                                  }),
                                );
                                await members.refetch();
                              });
                            }}
                          >
                            {options}
                          </select>
                        ) : (
                          (profiles[m.role as RoleName]?.[0] ?? m.role)
                        )}
                      </td>
                      <td className="joined">
                        {new Date(m.createdAt).toLocaleDateString("pt-BR")}
                      </td>
                      {manage && (
                        <td className="member-action">
                          {m.userId !== user.id && (
                            <Button
                              disabled={action.busy}
                              variant="destructive"
                              aria-label={`Remover ${m.user.name}`}
                              onClick={() => {
                                if (
                                  confirm(`Remover ${m.user.email} da empresa?`)
                                )
                                  action.run(async () => {
                                    unwrap(
                                      await org.removeMember({
                                        memberIdOrEmail: m.id,
                                      }),
                                    );
                                    if (
                                      offset &&
                                      members.data.members.length === 1
                                    )
                                      page(offset - 25);
                                    else await members.refetch();
                                  });
                              }}
                            >
                              Remover
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="line pagination">
              {offset > 0 && (
                <Button variant="outline" onClick={() => page(offset - 25)}>
                  Anterior
                </Button>
              )}
              {offset + 25 < members.data.total && (
                <Button variant="outline" onClick={() => page(offset + 25)}>
                  Próxima
                </Button>
              )}
            </div>
          </>
        )}
      </section>
      {invite && (
        <>
          <section className="panel">
            <h2>Convites pendentes</h2>
            {invitations.isError ? (
              <Retry />
            ) : invitations.isPending ? (
              <p role="status">Carregando convites…</p>
            ) : pending.length ? (
              pending.map((i) => (
                <div key={i.id} className="line">
                  <div>
                    {i.email}
                    <p>{profiles[i.role as RoleName]?.[0]}</p>
                  </div>
                  <Button
                    variant="outline"
                    disabled={action.busy}
                    onClick={() =>
                      action.run(async () => {
                        unwrap(
                          await org.cancelInvitation({ invitationId: i.id }),
                        );
                        await invitations.refetch();
                      })
                    }
                  >
                    Cancelar convite
                  </Button>
                </div>
              ))
            ) : (
              <p>Nenhum convite pendente.</p>
            )}
          </section>
          <dialog ref={dialog} aria-labelledby="invite-title">
            <form
              className="panel"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const email = String(new FormData(form).get("email"));
                send.run(async () => {
                  unwrap(await org.inviteMember({ email, role: profile }));
                  dialog.current?.close();
                  form.reset();
                  select("leitor");
                  await invitations.refetch();
                }, "Não foi possível enviar o convite. Confira se o e-mail já está na lista.");
              }}
            >
              <h2 id="invite-title">Convidar para a empresa</h2>
              <label>
                E-mail
                <Input
                  placeholder="nome@empresa.com.br"
                  name="email"
                  type="email"
                  required
                />
              </label>
              <label>
                Perfil de acesso
                <select
                  value={profile}
                  onChange={(e) => select(e.target.value as RoleName)}
                >
                  {options}
                </select>
              </label>
              <p aria-live="polite">{profiles[profile][1]}</p>
              {send.feedback}
              <div className="line">
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => dialog.current?.close()}
                >
                  Voltar
                </Button>
                <Button type="submit" disabled={send.busy}>
                  {send.busy ? "Enviando…" : "Enviar convite"}
                </Button>
              </div>
            </form>
          </dialog>
        </>
      )}
    </>
  );
}
