import type { RoleName } from "@gestor-financeiro/auth/permissions";
import { perfilSugerido } from "@gestor-financeiro/auth/socios";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { client } from "@/utils/orpc";
import { Retry, UserError, useAction } from "../company/common";
import { profiles } from "../company/profiles";
import { workspace } from "../company/shell";
import { Moldura, SociosEmpresa } from "./socios";

type Link = Awaited<ReturnType<typeof client.socios.convidar>>[number];

/**
 * "Convide os sócios": an e-mail and a profile per partner left, then one
 * link each to copy or send on WhatsApp. No e-mail goes out; a blank
 * e-mail leaves that partner out. Optional: reached after the first steps
 * and from the panel.
 */
export function ConvidarSocios() {
  const { active } = workspace.useRouteContext();
  const navigate = useNavigate();
  const action = useAction();
  const [linhas, setLinhas] = useState<
    Record<string, { email: string; papel?: RoleName }>
  >({});
  const [links, setLinks] = useState<Link[] | null>(null);
  const [copiado, setCopiado] = useState("");
  const dados = useQuery({
    queryKey: ["socios", "convidaveis", active?.id],
    queryFn: () => client.socios.convidaveis(),
  });
  const painel = () => navigate({ to: "/dashboard" });
  if (dados.isError) return <Retry />;
  if (!dados.data) return <Moldura>Carregando…</Moldura>;
  const { pessoas, empresas, papeis } = dados.data;
  // The suggestion, or the closest profile this person can give.
  const sugerido = (q: string | null) => {
    const p = perfilSugerido(q);
    return papeis.includes(p) ? p : (papeis.at(-1) ?? "leitor");
  };
  const nome = (id: string) => pessoas.find((p) => p.id === id)?.nome ?? "";

  if (links)
    return (
      <Moldura>
        <h1>
          Compartilhe <em>os convites.</em>
        </h1>
        <p>
          Nenhum e-mail foi enviado. Compartilhe cada link apenas com a pessoa
          indicada.
        </p>
        <ul id="socios" className="links">
          {links.map((l) => (
            <li key={l.id}>
              <p>
                <b>{nome(l.socioId)}</b> · {profiles[l.papel][0]}
                <small>{l.email}</small>
              </p>
              <Input
                readOnly
                value={l.link}
                aria-label={`Link do convite de ${nome(l.socioId)}`}
                onFocus={(e) => e.currentTarget.select()}
              />
              <div className="row">
                <Button
                  variant="outline"
                  onClick={async () => {
                    await navigator.clipboard.writeText(l.link).catch(() => {});
                    setCopiado(l.id);
                  }}
                >
                  {copiado === l.id ? "Copiado" : "Copiar"}
                </Button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Convite para ${active?.name ?? "a empresa"} no Konto: ${l.link}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Enviar no WhatsApp
                </a>
              </div>
            </li>
          ))}
        </ul>
        <div className="actions">
          <button type="button" className="primary" onClick={painel}>
            Ir ao painel
          </button>
        </div>
      </Moldura>
    );

  return (
    <Moldura>
      <form
        id="socios"
        onSubmit={(e) => {
          e.preventDefault();
          const convites = pessoas.flatMap((p) => {
            const l = linhas[p.id];
            const email = l?.email.trim();
            return email
              ? [
                  {
                    socioId: p.id,
                    email,
                    papel: l?.papel ?? sugerido(p.qualificacao),
                  },
                ]
              : [];
          });
          action.run(async () => {
            if (!convites.length)
              throw new UserError(
                "Informe pelo menos um e-mail para gerar o convite.",
              );
            setLinks(await client.socios.convidar({ convites }));
          }, "Não foi possível gerar os convites. Confira os e-mails.");
        }}
      >
        <h1>
          Convide <em>os sócios.</em>
        </h1>
        {pessoas.length ? (
          <p>
            Preencha o e-mail de quem quiser convidar. Você envia o link e cada
            sócio confirma seus dados ao aceitar.
          </p>
        ) : (
          <p>Todos os sócios já estão na empresa ou foram convidados.</p>
        )}
        {pessoas.map((p) => {
          const l = linhas[p.id] ?? { email: "" };
          const mudar = (patch: Partial<typeof l>) =>
            setLinhas({ ...linhas, [p.id]: { ...l, ...patch } });
          return (
            <fieldset key={p.id}>
              <legend>
                <b>{p.nome}</b>
                {p.qualificacao && ` · ${p.qualificacao}`}
              </legend>
              <div className="grade">
                <Label>
                  E-mail
                  <Input
                    type="email"
                    autoComplete="off"
                    placeholder="nome@empresa.com"
                    value={l.email}
                    onChange={(e) => mudar({ email: e.target.value })}
                  />
                </Label>
                <Label>
                  Acesso
                  <Select
                    aria-label={`Acesso de ${p.nome}`}
                    value={l.papel ?? sugerido(p.qualificacao)}
                    onValueChange={(v) => mudar({ papel: v as RoleName })}
                  >
                    {papeis.map((r) => (
                      <SelectItem key={r} value={r}>
                        {profiles[r][0]}
                      </SelectItem>
                    ))}
                  </Select>
                </Label>
              </div>
              {p.tipo === "estrangeiro" && (
                <p className="note">
                  Sem CPF no cadastro: entra como leitor até um administrador
                  revisar o acesso.
                </p>
              )}
            </fieldset>
          );
        })}
        <SociosEmpresa socios={empresas} />
        {action.feedback}
        <div className="actions">
          {pessoas.length > 0 && (
            <button type="submit" className="primary" disabled={action.busy}>
              {action.busy ? "Gerando…" : "Gerar convites"}
            </button>
          )}
          <button type="button" className="link" onClick={painel}>
            {pessoas.length ? "Pular por agora" : "Ir ao painel"}
          </button>
        </div>
      </form>
    </Moldura>
  );
}
