import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@gestor-financeiro/ui/components/collapsible";
import {
  RadioGroup,
  RadioGroupItem,
} from "@gestor-financeiro/ui/components/radio-group";
import type { ReactNode } from "react";
import { CompanyIcon, Members } from "../company/icons";
import { Chevron, Marca } from "./comum";
import type { SocioRascunho } from "./rascunho";
import "./onboarding.css";

/**
 * "Quem é você nesta empresa?": the partner's place in the QSA, "nao" (not
 * a partner) or nothing yet. A declaration: it grants nothing.
 */
export type Escolha = number | "nao" | null;

/** The company's registry folded under its name, opened on demand. */
export function Cadastro({
  titulo,
  children,
}: {
  titulo: string;
  children: ReactNode;
}) {
  return (
    <Collapsible className="cadastro">
      <CollapsibleTrigger className="link">
        <Chevron />
        {titulo} · Ver cadastro
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** Initials for a partner's avatar: first and last names. */
export function iniciais(nome: string) {
  const p = nome.trim().split(/\s+/);
  return (
    (p[0]?.[0] ?? "") + (p.length > 1 ? (p.at(-1)?.[0] ?? "") : "")
  ).toUpperCase();
}

/** Partners to choose from; a company partner is listed apart, as a note. */
export function ListaSocios({
  socios,
  valor,
  mudar,
  naoSocio = false,
}: {
  socios: { chave: string; nome: string; qualificacao: string | null }[];
  valor: string | null;
  mudar: (v: string) => void;
  naoSocio?: boolean;
}) {
  return (
    <RadioGroup
      className="socios"
      aria-label="Vínculo com a empresa"
      value={valor}
      onValueChange={(v) => mudar(String(v))}
    >
      {socios.map((s) => (
        <label key={s.chave}>
          <span className="avatar" aria-hidden="true">
            {iniciais(s.nome)}
          </span>
          <span className="grow">
            {s.nome}
            <small>{s.qualificacao}</small>
          </span>
          <RadioGroupItem value={s.chave} />
        </label>
      ))}
      {naoSocio && (
        <label>
          <span className="avatar" aria-hidden="true">
            <Members />
          </span>
          <span className="grow">
            Não sou sócio
            <small>Faço parte da equipe ou presto serviços</small>
          </span>
          <RadioGroupItem value="nao" />
        </label>
      )}
    </RadioGroup>
  );
}

export function SociosEmpresa({
  socios,
}: {
  socios: { nome: string; qualificacao: string | null }[];
}) {
  return socios.map((s) => (
    <p key={s.nome} className="note pj">
      <CompanyIcon />
      <span>
        {s.nome}
        {s.qualificacao && ` · ${s.qualificacao}`}
        <br />
        Empresa sem convite individual.
      </span>
    </p>
  ));
}

/** Level 1, on "Confira os dados": who is creating the company. */
export function QualSocio({
  socios,
  escolha,
  escolher,
}: {
  socios: SocioRascunho[];
  escolha: Escolha;
  escolher: (e: Escolha) => void;
}) {
  return (
    <section className="qsa">
      <h2>Quem é você nesta empresa?</h2>
      <p className="note">Selecione seu nome ou indique que não é sócio.</p>
      <ListaSocios
        naoSocio
        socios={socios.flatMap((s, i) =>
          s.tipo === "pj"
            ? []
            : [
                {
                  chave: String(i),
                  nome: s.nome,
                  qualificacao: s.qualificacao,
                },
              ],
        )}
        valor={escolha === null ? null : String(escolha)}
        mudar={(v) => escolher(v === "nao" ? "nao" : Number(v))}
      />
      <SociosEmpresa socios={socios.filter((s) => s.tipo === "pj")} />
      <p className="note">
        Essa declaração não confirma a empresa nem altera suas permissões.
      </p>
    </section>
  );
}

/** The onboarding's fjord frame around a single column (invitations, acceptance). */
export function Moldura({ children }: { children: ReactNode }) {
  return (
    <div className="onb">
      <div id="canvas" className="empty" data-stage={-1}>
        <div id="frame">
          <div id="fjord">
            <img
              src="/onboarding/fiorde-etapa-1.webp"
              alt="Veleiro no fiorde sob o sol laranja"
            />
          </div>
        </div>
        <div id="content">
          <div className="row">
            <Marca />
          </div>
          <div id="work">{children}</div>
        </div>
      </div>
    </div>
  );
}
