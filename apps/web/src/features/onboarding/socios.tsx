import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@gestor-financeiro/ui/components/collapsible";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import {
  RadioGroup,
  RadioGroupItem,
} from "@gestor-financeiro/ui/components/radio-group";
import { type ReactNode, useEffect, useRef } from "react";
import { CompanyIcon, Reconcile } from "../company/icons";
import { Chevron, Marca } from "./comum";
import type { SocioRascunho } from "./rascunho";
import "./onboarding.css";

/**
 * "Qual destes sócios é você?": the partner's place in the QSA, "nao" (not
 * a partner) or nothing yet. The CPF lives only in this state, never in the
 * draft, and goes to the server to be checked.
 */
export type Escolha = {
  socio: number | "nao" | null;
  cpf: string;
  estado: "cpf" | "conferindo" | "erro" | "conferido";
  erro?: string;
};
export const semEscolha = (): Escolha => ({
  socio: null,
  cpf: "",
  estado: "cpf",
});

/** A partner with a CPF was picked and not checked yet. */
export const socioPendente = (socios: SocioRascunho[], e: Escolha) =>
  typeof e.socio === "number" &&
  socios[e.socio]?.tipo === "pf" &&
  e.estado !== "conferido";

/** 00012345601 → 000.123.456-01, as it is typed. */
export const mascaraCpf = (v: string) =>
  v
    .replace(/\D/g, "")
    .slice(0, 11)
    .replace(
      /^(\d{3})(\d{1,3})?(\d{1,3})?(\d{1,2})?$/,
      (_, a, b, c, d) =>
        a + (b ? `.${b}` : "") + (c ? `.${c}` : "") + (d ? `-${d}` : ""),
    );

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
      aria-label="Qual destes sócios é você?"
      value={valor}
      onValueChange={(v) => mudar(String(v))}
    >
      {socios.map((s) => (
        <label key={s.chave}>
          <RadioGroupItem value={s.chave} />
          <span>
            {s.nome}
            <small>{s.qualificacao}</small>
          </span>
        </label>
      ))}
      {naoSocio && (
        <label>
          <RadioGroupItem value="nao" />
          <span>
            Não sou sócio
            <small>Contador, funcionário ou procurador</small>
          </span>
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

/** The CPF, and what the check does and does not say. */
export function CampoCpf({
  valor,
  mudar,
  conta,
}: {
  valor: string;
  mudar: (v: string) => void;
  conta: string;
}) {
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => campo.current?.focus(), []);
  return (
    <div className="cpf">
      <Label htmlFor="cpf">Seu CPF</Label>
      <Input
        id="cpf"
        ref={campo}
        inputMode="numeric"
        autoComplete="off"
        placeholder="000.000.000-00"
        value={mascaraCpf(valor)}
        aria-describedby="cpf-nota"
        onChange={(e) => mudar(e.target.value.replace(/\D/g, "").slice(0, 11))}
      />
      <p id="cpf-nota" className="note">
        Comparamos o nome da conta ({conta}) e seis dígitos públicos do CPF com
        o cadastro da empresa. Isso não comprova sua identidade.
      </p>
    </div>
  );
}

/** Level 1, on "Confira os dados": who is creating the company. */
export function QualSocio({
  socios,
  conta,
  escolha,
  escolher,
}: {
  socios: SocioRascunho[];
  conta: string;
  escolha: Escolha;
  escolher: (e: Escolha) => void;
}) {
  const atual =
    typeof escolha.socio === "number" ? socios[escolha.socio] : null;
  return (
    <section className="qsa">
      <h2>Qual destes sócios é você?</h2>
      <ListaSocios
        naoSocio
        socios={socios.flatMap((s, i) =>
          s.tipo === "pj"
            ? []
            : [
                {
                  chave: String(i),
                  nome: s.nome,
                  qualificacao:
                    s.tipo === "estrangeiro"
                      ? `${s.qualificacao} · sem CPF no cadastro`
                      : s.qualificacao,
                },
              ],
        )}
        valor={escolha.socio === null ? null : String(escolha.socio)}
        mudar={(v) =>
          escolher({
            ...semEscolha(),
            socio: v === "nao" ? "nao" : Number(v),
          })
        }
      />
      <SociosEmpresa socios={socios.filter((s) => s.tipo === "pj")} />
      {atual?.tipo === "pf" &&
        (escolha.estado === "erro" ? (
          <>
            <p role="alert" className="note warn">
              {escolha.erro}
            </p>
            <button
              type="button"
              className="link"
              onClick={() => escolher({ ...escolha, estado: "cpf" })}
            >
              Corrigir CPF
            </button>
          </>
        ) : escolha.estado === "conferido" ? (
          <p className="note ok" role="status">
            <Reconcile />
            Sócio confirmado pelo nome e pelos seis dígitos públicos do CPF.
          </p>
        ) : (
          <CampoCpf
            valor={escolha.cpf}
            conta={conta}
            mudar={(cpf) => escolher({ ...escolha, cpf })}
          />
        ))}
      {atual?.tipo === "estrangeiro" && (
        <p className="note">
          Sem CPF no cadastro, não há o que conferir. Você continua sem o selo
          de sócio.
        </p>
      )}
      {escolha.socio === "nao" && (
        <p className="note">
          Você continua sem o selo de sócio e pode convidar os sócios pelo
          painel.
        </p>
      )}
    </section>
  );
}

/** The onboarding's fjord frame around a single column (invitations, acceptance). */
export function Moldura({ children }: { children: ReactNode }) {
  return (
    <div className="onb">
      <div id="canvas" className="empty" data-stage={-1}>
        <div id="frame">
          <img src="/fjord.webp" alt="Veleiro no fiorde sob o sol laranja" />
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
