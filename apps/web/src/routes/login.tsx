import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Separator } from "@gestor-financeiro/ui/components/separator";
import { createFileRoute } from "@tanstack/react-router";
import { Eye, EyeOff } from "lucide-react";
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
  const [visible, setVisible] = useState(false);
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
      <p className="intro">
        {signup
          ? "Use seu e-mail de trabalho para cadastrar sua empresa ou aceitar um convite."
          : "Acesse o financeiro da sua empresa."}
      </p>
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
      <div className="separator text-muted-foreground text-sm">
        <Separator />
        ou use seu e-mail
        <Separator />
      </div>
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
                const created = unwrap(
                  await authClient.signUp.email({
                    ...credentials,
                    name: String(f.get("name")),
                    callbackURL,
                  }),
                );
                // No token: the e-mail must be confirmed first.
                if (created.token) location.assign(callbackURL);
                else setSentTo(credentials.email);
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
          <Label>
            Nome
            <Input name="name" required autoComplete="name" />
          </Label>
        )}
        <Label>
          E-mail
          <Input
            placeholder="nome@empresa.com.br"
            name="email"
            type="email"
            required
            autoComplete="email"
          />
        </Label>
        <div>
          <Label htmlFor="password">Senha</Label>
          <span className="password-field">
            <Input
              id="password"
              name="password"
              autoComplete={signup ? "new-password" : "current-password"}
              type={visible ? "text" : "password"}
              required
              minLength={8}
              placeholder={signup ? "Pelo menos 8 caracteres" : ""}
            />
            <Button
              variant="ghost"
              className="reveal-password"
              type="button"
              aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </Button>
          </span>
        </div>
        {action.feedback}
        <Button type="submit" disabled={action.busy}>
          {action.busy ? "Aguarde…" : signup ? "Criar conta" : "Entrar"}
        </Button>
      </form>
      <Button
        variant="ghost"
        className="switch-mode"
        disabled={action.busy}
        onClick={() => {
          setVisible(false);
          toggle(!signup);
        }}
      >
        <span>
          {signup ? "Já tenho conta. " : "Ainda não tenho conta. "}
          <strong>{signup ? "Entrar" : "Criar conta"}</strong>
        </span>
      </Button>
    </Center>
  );
}
