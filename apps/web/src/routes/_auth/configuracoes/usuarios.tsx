import {
  hasPermission,
  type RoleName,
  roleNames,
} from "@gestor-financeiro/auth/permissions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@gestor-financeiro/ui/components/alert-dialog";
import { Badge } from "@gestor-financeiro/ui/components/badge";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@gestor-financeiro/ui/components/dialog";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { Skeleton } from "@gestor-financeiro/ui/components/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@gestor-financeiro/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { org, Retry, unwrap, useAction } from "@/features/company/common";
import { profiles } from "@/features/company/profiles";
export const Route = createFileRoute("/_auth/configuracoes/usuarios")({
  component: Users,
});
const options = roleNames.map((r) => (
  <SelectItem key={r} value={r}>
    {profiles[r][0]}
  </SelectItem>
));
function Users() {
  const { active, user, role } = Route.useRouteContext();
  const manage = hasPermission(role, { member: ["update", "delete"] });
  const invite = hasPermission(role, { invitation: ["create", "cancel"] });
  const [open, setOpen] = useState(false);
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
    <Dialog open={open} onOpenChange={setOpen}>
      <div className="line">
        <h1>Usuários</h1>
        {invite && (
          <DialogTrigger asChild>
            <Button>Convidar</Button>
          </DialogTrigger>
        )}
      </div>
      {action.feedback}
      <Card className="panel">
        <h2>Membros da empresa</h2>
        {members.isError ? (
          <Retry />
        ) : members.isPending ? (
          <Skeleton className="h-24" aria-label="Carregando membros…" />
        ) : (
          <>
            <div className="scroll">
              <Table aria-label="Membros da empresa">
                <TableHeader>
                  <TableRow>
                    <TableHead>Nome e e-mail</TableHead>
                    <TableHead>Perfil</TableHead>
                    <TableHead>Entrada</TableHead>
                    {manage && (
                      <TableHead className="member-action">Ações</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.data.members.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell>
                        <b>{m.user.name}</b>
                        <p>{m.user.email}</p>
                      </TableCell>
                      <TableCell>
                        {manage && m.userId !== user.id ? (
                          <Select
                            disabled={action.busy}
                            aria-label={`Perfil de ${m.user.email}`}
                            value={m.role}
                            onValueChange={(value) => {
                              const role = value as RoleName;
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
                          </Select>
                        ) : (
                          <Badge variant="secondary" className="rounded-full">
                            {profiles[m.role as RoleName]?.[0] ?? m.role}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="joined">
                        {new Date(m.createdAt).toLocaleDateString("pt-BR")}
                      </TableCell>
                      {manage && (
                        <TableCell className="member-action">
                          {m.userId !== user.id && (
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button
                                  disabled={action.busy}
                                  variant="destructive"
                                  aria-label={`Remover ${m.user.name}`}
                                >
                                  Remover
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent className="workspace modal">
                                <AlertDialogTitle>
                                  Remover membro?
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  {m.user.email} perderá o acesso a esta
                                  empresa.
                                </AlertDialogDescription>
                                <div className="line">
                                  <AlertDialogCancel asChild>
                                    <Button variant="outline">Cancelar</Button>
                                  </AlertDialogCancel>
                                  <AlertDialogAction asChild>
                                    <Button
                                      variant="destructive"
                                      onClick={() => {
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
                                  </AlertDialogAction>
                                </div>
                              </AlertDialogContent>
                            </AlertDialog>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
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
      </Card>
      {invite && (
        <>
          <Card className="panel">
            <h2>Convites pendentes</h2>
            {invitations.isError ? (
              <Retry />
            ) : invitations.isPending ? (
              <Skeleton className="h-24" aria-label="Carregando convites…" />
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
          </Card>
          <DialogContent className="workspace modal">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const email = String(new FormData(form).get("email"));
                send.run(async () => {
                  unwrap(await org.inviteMember({ email, role: profile }));
                  setOpen(false);
                  form.reset();
                  select("leitor");
                  await invitations.refetch();
                }, "Não foi possível enviar o convite. Confira se o e-mail já está na lista.");
              }}
            >
              <DialogTitle>Convidar para a empresa</DialogTitle>
              <Label>
                E-mail
                <Input
                  placeholder="nome@empresa.com.br"
                  name="email"
                  type="email"
                  required
                />
              </Label>
              <Label>
                Perfil de acesso
                <Select
                  value={profile}
                  aria-label="Perfil de acesso"
                  onValueChange={(value) => select(value as RoleName)}
                >
                  {options}
                </Select>
              </Label>
              <DialogDescription aria-live="polite">
                {profiles[profile][1]}
              </DialogDescription>
              {send.feedback}
              <div className="line">
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => setOpen(false)}
                >
                  Voltar
                </Button>
                <Button type="submit" disabled={send.busy}>
                  {send.busy ? "Enviando…" : "Enviar convite"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </>
      )}
    </Dialog>
  );
}
