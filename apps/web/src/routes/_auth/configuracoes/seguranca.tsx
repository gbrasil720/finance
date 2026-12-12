import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { createFileRoute } from "@tanstack/react-router";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { Verification } from "@/features/auth/components/verification";
import { authClient } from "@/features/auth/lib/auth-client";
import { unwrap, useAction } from "@/features/company/common";
export const Route = createFileRoute("/_auth/configuracoes/seguranca")({
  component: Security,
});
function Security() {
  const { user } = Route.useRouteContext();
  const enabled = user.twoFactorEnabled;
  const action = useAction();
  const [setup, set] = useState<{ totpURI: string; backupCodes: string[] }>();
  const [verified, finish] = useState(false);
  return (
    <>
      <h1>Segurança</h1>
      <Card className="panel settings">
        <h2>Verificação em duas etapas</h2>
        {setup ? (
          verified ? (
            <>
              <p>
                Verificação ativada. Guarde estes códigos de recuperação em um
                local seguro. Cada código só pode ser usado uma vez.
              </p>
              <div className="codes">
                {setup.backupCodes.map((c) => (
                  <code key={c}>{c}</code>
                ))}
              </div>
              <Button onClick={() => location.reload()}>
                Já guardei os códigos
              </Button>
            </>
          ) : (
            <>
              <p>Escaneie o QR Code com seu aplicativo autenticador.</p>
              <QRCodeSVG
                role="img"
                title="QR Code para configurar o aplicativo autenticador"
                value={setup.totpURI}
                size={188}
                marginSize={4}
              />
              <Verification onVerified={() => finish(true)} />
            </>
          )
        ) : (
          <>
            <p>
              {enabled
                ? "Ativada. Para desativar, confirme sua senha."
                : "Adicione um código do aplicativo autenticador ao acesso com senha."}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const password = String(
                  new FormData(e.currentTarget).get("password"),
                );
                action.run(async () => {
                  if (enabled) {
                    unwrap(await authClient.twoFactor.disable({ password }));
                    location.reload();
                  } else
                    set(
                      unwrap(await authClient.twoFactor.enable({ password })),
                    );
                }, "Não foi possível alterar a verificação. Confira sua senha.");
              }}
            >
              <Label>
                Senha atual
                <Input
                  type="password"
                  autoComplete="current-password"
                  name="password"
                  required
                />
              </Label>
              {action.feedback}
              <Button disabled={action.busy} type="submit">
                {enabled ? "Desativar" : "Ativar"} verificação
              </Button>
            </form>
          </>
        )}
      </Card>
    </>
  );
}
