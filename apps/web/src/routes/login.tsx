import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { authClient } from "@/features/auth/lib/auth-client";
import {
  Center,
  destination,
  unwrap,
  useAction,
} from "@/features/company/common";
export const Route = createFileRoute("/login")({ component: Login });
function Login() {
  const [signup, toggle] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const action = useAction();
  const callbackURL = location.origin + destination();
  if (sentTo)
    return (
      <Center title="Confirme seu e-mail">
        <p role="status">
          Enviamos um link de confirmação para {sentTo}. Abra o e-mail para
          ativar sua conta.
        </p>
      </Center>
    );
  return (
    <Center title={signup ? "Criar conta" : "Entrar na sua conta"}>
      <Button
        variant="outline"
        disabled={action.busy}
        onClick={() =>
          action.run(async () => {
            unwrap(
              await authClient.signIn.social({
                provider: "google",
                callbackURL,
              }),
            );
          }, "O acesso com Google está indisponível.")
        }
      >
        Continuar com Google
      </Button>
      <p className="separator">ou use seu e-mail</p>
      <form
        key={String(signup)}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const credentials = {
            email: String(f.get("email")),
            password: String(f.get("password")),
          };
          action.run(
            async () => {
              if (signup) {
                unwrap(
                  await authClient.signUp.email({
                    ...credentials,
                    name: String(f.get("name")),
                    callbackURL,
                  }),
                );
                setSentTo(credentials.email);
                return;
              }
              const res = await authClient.signIn.email({
                ...credentials,
                callbackURL,
              });
              if (res.error?.status === 403) {
                setSentTo(credentials.email);
                return;
              }
              const result = unwrap(res);
              if ("twoFactorRedirect" in result && result.twoFactorRedirect)
                return;
              location.assign(callbackURL);
            },
            signup
              ? "Não foi possível criar a conta. Confira o e-mail e a senha."
              : "Não foi possível entrar. Confira seu e-mail e sua senha.",
          );
        }}
      >
        {signup && (
          <label>
            Nome
            <Input name="name" required autoComplete="name" />
          </label>
        )}
        <label>
          E-mail
          <Input name="email" type="email" required autoComplete="email" />
        </label>
        <label>
          Senha
          <Input
            name="password"
            autoComplete={signup ? "new-password" : "current-password"}
            type="password"
            required
            minLength={8}
            placeholder={signup ? "Pelo menos 8 caracteres" : ""}
          />
        </label>
        {action.feedback}
        <Button type="submit" disabled={action.busy}>
          {signup ? "Criar conta" : "Entrar"}
        </Button>
      </form>
      <Button
        variant="ghost"
        disabled={action.busy}
        onClick={() => toggle(!signup)}
      >
        {signup
          ? "Já tenho conta. Entrar"
          : "Ainda não tenho conta. Criar conta"}
      </Button>
    </Center>
  );
}
