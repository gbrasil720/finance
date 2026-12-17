import { Alert } from "@gestor-financeiro/ui/components/alert";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { ORPCError } from "@orpc/client";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { authClient } from "@/features/auth/lib/auth-client";
import { mensagemTransitoria, sessaoExpirada } from "@/utils/erros";
import "../landing/landing.css";
import { exigiuConfirmacao } from "./pedido-confirmacao";
import "./workspace.css";
export const org = authClient.organization;
const messages: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha incorretos.",
  INVALID_PASSWORD: "Senha incorreta.",
  EMAIL_NOT_VERIFIED:
    "Confirme seu e-mail antes de entrar. Enviamos um novo link para sua caixa de entrada.",
  PASSWORD_TOO_SHORT: "A senha precisa ter pelo menos 8 caracteres.",
  PASSWORD_TOO_LONG: "A senha é longa demais.",
  USER_ALREADY_EXISTS: "Já existe uma conta com este e-mail. Tente entrar.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
    "Já existe uma conta com este e-mail. Tente entrar.",
  INVALID_CODE: "Código incorreto. Confira o código no aplicativo.",
  INVALID_BACKUP_CODE: "Código de recuperação inválido ou já usado.",
  OTP_HAS_EXPIRED: "O código expirou. Gere um novo e tente de novo.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE:
    "Muitas tentativas. Aguarde um pouco e tente de novo.",
  ACCOUNT_TEMPORARILY_LOCKED:
    "Muitas tentativas incorretas. Sua conta foi bloqueada por alguns minutos.",
  INVALID_TWO_FACTOR_COOKIE:
    "Sua verificação expirou. Entre novamente com e-mail e senha.",
  ORGANIZATION_SLUG_ALREADY_TAKEN:
    "Este identificador já está em uso. Escolha outro.",
  ORGANIZATION_ALREADY_EXISTS:
    "Este identificador já está em uso. Escolha outro.",
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION:
    "Esta pessoa já faz parte da empresa.",
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION:
    "Já existe um convite pendente para este e-mail.",
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION:
    "Seu perfil não pode convidar pessoas.",
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE:
    "Seu perfil não pode convidar com este nível de acesso.",
  YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER:
    "Seu perfil não pode alterar este membro.",
  YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER:
    "Seu perfil não pode remover este membro.",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER:
    "A empresa precisa de pelo menos um administrador.",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER:
    "A empresa precisa de pelo menos um administrador.",
  INVITATION_NOT_FOUND: "Este convite não existe mais ou já expirou.",
  YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION:
    "Este convite foi enviado para outro e-mail. Entre com o e-mail convidado.",
  EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION:
    "Confirme seu e-mail antes de responder ao convite.",
  ORGANIZATION_MEMBERSHIP_LIMIT_REACHED:
    "A empresa atingiu o limite de usuários.",
  INVITATION_LIMIT_REACHED: "A empresa atingiu o limite de convites.",
  TOO_MANY_REQUESTS: "Muitas tentativas seguidas. Aguarde um minuto.",
  UNAUTHORIZED: "Sua sessão expirou. Entre novamente.",
  FORBIDDEN: "Seu perfil não tem permissão para esta ação.",
};

const GENERIC = "Não foi possível concluir a solicitação.";

/** Error with a message that is safe and useful to show the user. */
export class UserError extends Error {}

/** Creating a company whose CNPJ another account has: the certificate's path. */
export const MSG_CNPJ_CERTIFICADO =
  "Para continuar com este CNPJ, confirme que você representa a empresa com o certificado digital.";

export function friendlyError(error: unknown): string | undefined {
  if (error instanceof UserError) return error.message;
  const transitoria = mensagemTransitoria(error);
  if (transitoria) return transitoria;
  const e = (error ?? {}) as {
    code?: string;
    status?: number;
    message?: string;
  };
  if (e.code === "FORBIDDEN" && e.message?.startsWith("Recurso fora do plano "))
    return e.message;
  if (e.code && messages[e.code]) return messages[e.code];
  if (e.status === 429) return messages.TOO_MANY_REQUESTS;
  // Our own server errors are already written in Portuguese.
  if (e.message && /[ãçéêíóõú]|inválid|não /i.test(e.message)) return e.message;
  // Server validation and business errors carry a custom message; oRPC's
  // defaults ("Bad Request", "Conflict") just restate the code.
  // Better-Auth errors are English: only trust our oRPC errors here.
  if (
    error instanceof ORPCError &&
    e.status &&
    e.status < 500 &&
    e.message &&
    e.code !== e.message.toUpperCase().replace(/ /g, "_")
  )
    return e.message;
  return undefined;
}

export function unwrap<T>(r: { data: T | null; error: unknown }) {
  if (r.error || r.data === null) {
    throw new UserError(friendlyError(r.error) ?? GENERIC);
  }
  return r.data;
}
export function useAction() {
  const [busy, set] = useState(false);
  const [error, fail] = useState("");
  async function run(
    fn: () => Promise<void>,
    message = "Não foi possível concluir. Confira os dados e tente novamente.",
  ) {
    if (busy) return;
    set(true);
    fail("");
    try {
      await fn();
    } catch (error) {
      if (sessaoExpirada(error)) entrarDeNovo();
      // The confirmation panel opens and says why: no alert besides it.
      if (exigiuConfirmacao(error)) return;
      // Specific reason when we know it; the caller's message otherwise.
      const known = friendlyError(error);
      fail(known && known !== GENERIC ? known : message);
    } finally {
      set(false);
    }
  }
  return {
    busy,
    run,
    feedback: error && <Alert variant="destructive">{error}</Alert>,
  };
}
export function Brand() {
  return (
    <Link to="/" className="gf-brand brand">
      <img src="/konto.svg" width="30" height="30" alt="" />
      Konto
    </Link>
  );
}
export function Center({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="workspace center">
      <section>
        <Brand />
        <Card className="panel">
          <h1>{title}</h1>
          {children}
        </Card>
      </section>
    </main>
  );
}
export function Retry() {
  return (
    <Alert variant="destructive">
      Não foi possível carregar os dados.{" "}
      <Button variant="outline" onClick={() => location.reload()}>
        Tentar novamente
      </Button>
    </Alert>
  );
}
export async function activate(organizationId: string) {
  unwrap(await org.setActive({ organizationId }));
  location.assign("/dashboard");
}
/** Where to go after signing in: a page of this app, never another site. */
export function destination() {
  const path = new URLSearchParams(location.search).get("redirect") ?? "";
  return /^\/(?!login)[\w-]+(\/[\w-]+)*\/?(\?[\w=&%.-]*)?$/.test(path)
    ? path
    : "/dashboard";
}
/** The session ended mid-use: sign in again, then back to this page. */
export function entrarDeNovo() {
  if (location.pathname === "/login") return;
  location.assign(
    `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`,
  );
}
