import type { RoleName } from "@gestor-financeiro/auth/permissions";
import { useState } from "react";
import { authClient } from "@/features/auth/lib/auth-client";
import { client } from "@/utils/orpc";
import { activate, useAction } from "../company/common";
import { profiles } from "../company/profiles";
import { CampoCpf, ListaSocios, Moldura } from "./socios";

type Socio = Awaited<ReturnType<typeof client.convite.ver>>["socios"] extends
  | (infer S)[]
  | null
  ? S
  : never;

/**
 * Accepting a partner invitation: the person says which partner they are
 * and types the CPF; the server checks it against the QSA it keeps. A match
 * enters with the invitation's profile; anything else as leitor, and the
 * admin is told.
 */
export function AceiteSocio({
  id,
  t,
  empresa,
  organizationId,
  papel,
  socios,
}: {
  id: string;
  /** The secret of the invitation link. */
  t: string;
  empresa: string;
  organizationId: string;
  papel: RoleName;
  socios: Socio[];
}) {
  const { data: sessao } = authClient.useSession();
  const action = useAction();
  const [escolhido, escolher] = useState<string | null>(null);
  const [cpf, setCpf] = useState("");
  const [fim, setFim] = useState<{ confere: boolean; papel: string } | null>(
    null,
  );
  const perfil = (r: string) =>
    (profiles[r as RoleName]?.[0] ?? r).toLowerCase();
  const socio = socios.find((s) => s.id === escolhido);

  if (fim)
    return (
      <Moldura>
        <h1>{fim.confere ? "Os dados conferem." : "Os dados não conferem."}</h1>
        <p>
          Seu acesso à {empresa} é de {perfil(fim.papel)}.
          {!fim.confere && " Avisamos o administrador para revisar seu acesso."}
        </p>
        <div className="actions">
          <button
            type="button"
            className="primary"
            onClick={() => action.run(() => activate(organizationId))}
          >
            Entrar no painel
          </button>
        </div>
        {action.feedback}
      </Moldura>
    );

  return (
    <Moldura>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!socio) return;
          action.run(async () => {
            const r = await client.convite.aceitar({
              id,
              t,
              socioId: socio.id,
              cpf: socio.tipo === "pf" ? cpf : "",
            });
            setFim({ confere: r.resultado === "confere", papel: r.papel });
          });
        }}
      >
        <h1>
          Você foi convidado para <em>{empresa}</em> como {perfil(papel)}.
        </h1>
        <section className="qsa">
          <h2>Qual destes sócios é você?</h2>
          <ListaSocios
            socios={socios.map((s) => ({
              chave: s.id,
              nome: s.nome,
              qualificacao: s.qualificacao,
            }))}
            valor={escolhido}
            mudar={(v) => {
              escolher(v);
              setCpf("");
            }}
          />
          {socio?.tipo === "pf" && (
            <CampoCpf
              valor={cpf}
              mudar={setCpf}
              conta={sessao?.user.name ?? ""}
            />
          )}
          {socio?.tipo === "estrangeiro" && (
            <p className="note">
              Sem CPF no cadastro, não há o que conferir: você entra como leitor
              até um administrador revisar o acesso.
            </p>
          )}
          <p className="note">
            Se os dados não conferirem, você entra como leitor e avisamos o
            administrador.
          </p>
        </section>
        {action.feedback}
        <div className="actions">
          <button
            type="submit"
            className="primary"
            disabled={
              !socio || (socio.tipo === "pf" && cpf.length < 11) || action.busy
            }
          >
            {action.busy ? "Conferindo…" : "Aceitar convite"}
          </button>
        </div>
      </form>
    </Moldura>
  );
}
