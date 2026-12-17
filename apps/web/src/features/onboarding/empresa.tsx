import {
  isValidCnpj,
  normalizeCnpj,
  regimesTributarios,
  ufs,
} from "@gestor-financeiro/auth/cnpj";
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { client } from "@/utils/orpc";
import { friendlyError, MSG_CNPJ_CERTIFICADO } from "../company/common";
import { mask } from "../company/company";
import { PainelConfirmacao } from "../company/confirmacao";
import { CompanyIcon, Statement } from "../company/icons";
import { Arrow, Back } from "./comum";
import { arrive, reduced } from "./motion";
import { type DadosEmpresa, type SocioRascunho, semDados } from "./rascunho";
import { Cadastro, type Escolha, QualSocio } from "./socios";
import { faixaSugerida } from "./sugestao";

type Modo =
  | "vazio"
  | "invalido"
  | "buscando"
  | "conferir"
  | "editar"
  | "solo"
  | "erro";

const nomesRegime: Record<string, string> = {
  mei: "MEI",
  simples: "Simples Nacional",
  presumido: "Lucro Presumido",
  real: "Lucro Real",
};
const nomesPorte: Record<string, string> = {
  micro: "Microempresa",
  pequeno: "Pequeno porte",
  demais: "Demais",
};
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const dataBR = (d: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split("-").reverse().join("/") : d;
function endereco(d: DadosEmpresa) {
  const rua = [d.logradouro, d.numero].filter(Boolean).join(", ");
  const cidade = [d.municipio, d.uf].filter(Boolean).join(", ");
  const cep =
    d.cep.length === 8 ? `${d.cep.slice(0, 5)}-${d.cep.slice(5)}` : d.cep;
  return [rua, d.bairro, cidade, cep].filter(Boolean).join(" · ");
}
const inativa = (d: DadosEmpresa) => /baixada|inapta/i.test(d.situacao);

/** The lookup as the draft keeps it: every field a string, "" when unknown. */
function deConsulta(
  r: Awaited<ReturnType<typeof client.empresa.consultarCnpj>>,
): DadosEmpresa {
  return {
    razaoSocial: r.razaoSocial,
    nomeFantasia: r.nomeFantasia,
    regime: r.regimeSugerido ?? "",
    porte: r.porte ?? "",
    cnae: r.cnae ?? "",
    atividade: r.atividade ?? "",
    logradouro: r.endereco.logradouro ?? "",
    numero: r.endereco.numero ?? "",
    bairro: r.endereco.bairro ?? "",
    municipio: r.endereco.municipio ?? "",
    uf: r.endereco.uf ?? "",
    cep: r.endereco.cep ?? "",
    codigoMunicipio: r.endereco.codigoMunicipio ?? "",
    abertura: r.abertura ?? "",
    situacao: r.situacao ?? "",
  };
}

/**
 * Empresa: look the CNPJ up, check or edit what came back, then create the
 * company. Without a CNPJ, the business name is enough. Motion follows the
 * prototype: a 900 ms trace at least, a wave and a beacon while waiting, then
 * the fields arrive in groups 75 ms apart. Reduced motion shows each state
 * whole, with no minimum wait.
 */
export function EtapaEmpresa({
  cnpj,
  dados,
  socios,
  escolha,
  escolher,
  mudar,
  confirmar,
  voltar,
  busy,
  feedback,
  exigeCertificado = false,
}: {
  cnpj: string;
  dados: DadosEmpresa | null;
  socios: SocioRascunho[];
  escolha: Escolha;
  escolher: (e: Escolha) => void;
  mudar: (
    cnpj: string,
    dados: DadosEmpresa | null,
    socios?: SocioRascunho[],
  ) => void;
  confirmar: () => void;
  voltar: () => void;
  busy: boolean;
  feedback: ReactNode;
  /**
   * Creating the company asked for the certificate: another account has
   * this CNPJ. Said neutrally, never that it is a customer.
   */
  exigeCertificado?: boolean;
}) {
  const [painel, setPainel] = useState(false);
  const [modo, setModo] = useState<Modo>(dados ? "conferir" : "vazio");
  const [aviso, setAviso] = useState("");
  /** "saindo": the search fades out; "chegando": the answer comes in. */
  const [fase, setFase] = useState<"" | "saindo" | "sucesso" | "chegando">("");
  const consulta = useRef(0);
  const form = useRef<HTMLFormElement>(null);

  // Each view but an answer slides in, as the prototype's form does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new view only
  useLayoutEffect(() => {
    if (fase !== "chegando") arrive(form.current, 0, 10);
    if (modo === "invalido") document.getElementById("doc")?.focus();
  }, [modo]);

  function ir(m: Modo) {
    consulta.current++;
    setFase("");
    setModo(m);
  }

  async function buscar() {
    if (!isValidCnpj(cnpj)) return ir("invalido");
    const id = ++consulta.current;
    setFase("");
    setModo("buscando");
    const movimento = !reduced();
    const [r] = await Promise.all([
      client.empresa.consultarCnpj({ cnpj }).then(
        (d) => ({ d }),
        (e: { code?: string }) => ({ e }),
      ),
      espera(movimento ? 900 : 0),
    ]);
    if (id !== consulta.current) return;
    if (movimento) {
      setFase("d" in r ? "sucesso" : "saindo");
      await espera(160);
      if (id !== consulta.current) return;
    }
    setFase(movimento ? "chegando" : "");
    if ("d" in r) {
      mudar(
        cnpj,
        deConsulta(r.d),
        r.d.socios.map(({ nome, qualificacao, tipo }) => ({
          nome,
          qualificacao: qualificacao ?? "",
          tipo,
        })),
      );
      setModo("conferir");
      return;
    }
    const code = r.e.code;
    setAviso(
      code === "NOT_FOUND"
        ? "Não encontramos este CNPJ na Receita. Confira os números ou preencha os dados à mão."
        : code === "TOO_MANY_REQUESTS"
          ? `${friendlyError(r.e)} Ou preencha os dados à mão.`
          : "A consulta demorou demais. Tente de novo ou preencha os dados manualmente.",
    );
    setModo("erro");
  }

  const back = (
    <button
      type="button"
      className="link"
      onClick={() =>
        modo === "vazio" || modo === "invalido" || modo === "erro"
          ? voltar()
          : ir(modo === "editar" ? "conferir" : "vazio")
      }
    >
      <Back />
      Voltar
    </button>
  );
  const enviar = (texto: string) => (
    <button type="submit" className="primary" disabled={busy}>
      {texto}
      <Arrow />
    </button>
  );
  const d = dados ?? semDados();
  const campo = (
    k: keyof DadosEmpresa,
    rotulo: string,
    extra: { wide?: boolean } & ComponentProps<"input"> = {},
  ) => {
    const { wide, ...props } = extra;
    return (
      <label className={wide ? "wide" : undefined}>
        {rotulo}
        <input
          name={k}
          defaultValue={d[k]}
          maxLength={k === "atividade" ? 200 : k === "numero" ? 10 : 150}
          {...props}
        />
      </label>
    );
  };
  const lista = (
    opcoes: Record<string, string> | readonly string[],
    k: keyof DadosEmpresa,
    rotulo: string,
  ) => (
    <label>
      {rotulo}
      <select name={k} defaultValue={d[k]}>
        <option value="">Não sei</option>
        {(Array.isArray(opcoes)
          ? opcoes.map((v) => [v, v])
          : Object.entries(opcoes)
        ).map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );

  let corpo: ReactNode;
  if (exigeCertificado && modo === "conferir") {
    corpo = (
      <>
        <h1>
          Qual é o CNPJ <em>da sua empresa?</em>
        </h1>
        <label>
          CNPJ
          <input readOnly value={mask(cnpj)} />
        </label>
        <div className="empresa-linha">
          <span className="tile">
            <CompanyIcon />
          </span>
          <span>
            <b>{d.razaoSocial || d.nomeFantasia}</b>
            <small>{mask(cnpj)}</small>
          </span>
        </div>
        <hr />
        <p className="note">{MSG_CNPJ_CERTIFICADO}</p>
        {feedback}
        <button
          type="button"
          className="metodo"
          onClick={() => setPainel(true)}
        >
          <span className="tile">
            <Statement />
          </span>
          <span className="grow">
            Certificado digital (e-CNPJ)
            <small>Arquivo .pfx ou .p12</small>
          </span>
          <Arrow />
        </button>
        <div className="actions">
          <button
            type="button"
            className="link"
            onClick={() => {
              mudar("", null);
              ir("vazio");
            }}
          >
            Informar outro CNPJ
          </button>
        </div>
        <PainelConfirmacao
          aberto={painel}
          fechar={() => setPainel(false)}
          comecarNoArquivo
          pedir={() => client.confirmacao.desafioCadastro({ cnpj })}
          enviar={(a) => client.confirmacao.certificadoCadastro(a)}
          sucesso={{
            texto: `O certificado digital corresponde ao CNPJ da ${d.razaoSocial || d.nomeFantasia}.`,
            botao: "Criar minha empresa",
          }}
          concluir={() => {
            setPainel(false);
            confirmar();
          }}
        />
      </>
    );
  } else if (modo === "buscando") {
    corpo = (
      <>
        <div role="status">
          <h1>
            Buscando <em>sua empresa…</em>
          </h1>
          <p>Consultando o CNPJ {mask(cnpj)}</p>
          <svg
            className="search"
            color="#37627b"
            viewBox="0 0 360 76"
            aria-hidden="true"
          >
            <path
              className="curve"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              pathLength={1}
              d="M4 56 Q55 0 115 46 T220 40 T320 36"
            />
            <path
              className="wave"
              fill="none"
              stroke="white"
              strokeWidth="2"
              pathLength={1}
              d="M4 56 Q55 0 115 46 T220 40 T320 36"
            />
            <circle cx="320" cy="36" r="30" fill="#ef6423" opacity=".18" />
            <circle cx="320" cy="36" r="17" fill="#be4014" />
            <g transform="translate(311 27)" color="white">
              <CompanyIcon />
            </g>
          </svg>
        </div>
        <div className="actions">{back}</div>
      </>
    );
  } else if (modo === "conferir") {
    // Groups enter 75 ms apart: names, regime and size, CNAE and
    // activity, address, opening and status.
    const linhas: [string, string, number, boolean?][] = [
      [cnpj ? "Razão social" : "Nome do negócio", d.razaoSocial, 0],
      ["Nome fantasia", d.nomeFantasia, 0],
      ["Regime sugerido", nomesRegime[d.regime] ?? "", 1],
      ["Porte", nomesPorte[d.porte] ?? "", 1],
      ["CNAE principal", d.cnae, 2, true],
      ["Atividade principal", d.atividade, 2, true],
      ["Endereço", endereco(d), 3, true],
      ["Abertura", dataBR(d.abertura), 4],
      ["Situação cadastral", d.situacao, 4],
    ];
    // The question only for a company with partners to be: not a MEI, not
    // without CNPJ, not without a QSA.
    const pergunta =
      !!cnpj && d.regime !== "mei" && socios.some((x) => x.tipo !== "pj");
    const cadastro = (
      <>
        <dl id="details">
          {linhas
            .filter(([, v]) => v)
            .map(([rotulo, valor, grupo, wide]) => (
              <div
                key={rotulo}
                className={wide ? "wide" : undefined}
                style={{ "--delay": `${grupo * 75}ms` } as CSSProperties}
              >
                <dt>{rotulo}</dt>
                <dd>{valor}</dd>
              </div>
            ))}
        </dl>
        {faixaSugerida(d) !== null && (
          <p className="note">
            Em Contas, vamos sugerir uma faixa de faturamento pelo porte e pelo
            CNAE. Você pode alterá-la.
          </p>
        )}
      </>
    );
    corpo = (
      <>
        <h1>
          Confira <em>os dados.</em>
        </h1>
        <p className="note">{cnpj ? mask(cnpj) : "Cadastro sem CNPJ"}</p>
        {inativa(d) && (
          <p role="alert" className="warn note">
            A situação cadastral exige atenção. Confira o CNPJ. Você pode
            continuar a simulação.
          </p>
        )}
        {pergunta ? (
          <>
            <Cadastro titulo={d.razaoSocial || d.nomeFantasia}>
              {cadastro}
            </Cadastro>
            <QualSocio socios={socios} escolha={escolha} escolher={escolher} />
          </>
        ) : (
          cadastro
        )}
        {feedback}
        <div className="actions">
          {back}
          {enviar(busy ? "Criando empresa…" : "Confirmar")}
          <button
            type="button"
            className="link"
            onClick={() => ir(cnpj ? "editar" : "solo")}
          >
            Editar dados
          </button>
        </div>
      </>
    );
  } else if (modo === "editar" || modo === "solo") {
    const solo = modo === "solo";
    corpo = (
      <>
        <h1>
          {solo ? (
            <>
              Como chama <em>seu negócio?</em>
            </>
          ) : (
            <>
              Edite <em>os dados.</em>
            </>
          )}
        </h1>
        <p className="note">
          {solo
            ? "Se você trabalha por conta própria ou ainda vai abrir a empresa, use seu nome. Pode incluir o CNPJ depois."
            : `${cnpj ? `${mask(cnpj)} · ` : ""}Só a razão social é obrigatória.`}
        </p>
        <div id="edit" className="formGrid">
          {solo ? (
            campo("razaoSocial", "Seu nome ou o do negócio", {
              wide: true,
              required: true,
              pattern: ".*\\S.*",
              autoComplete: "organization",
            })
          ) : (
            <>
              {campo("razaoSocial", "Razão social", {
                wide: true,
                required: true,
                pattern: ".*\\S.*",
              })}
              {campo("nomeFantasia", "Nome fantasia", { wide: true })}
              {lista(
                Object.fromEntries(
                  regimesTributarios.map((r) => [r, nomesRegime[r] ?? r]),
                ),
                "regime",
                "Regime",
              )}
              {lista(nomesPorte, "porte", "Porte")}
              {campo("cnae", "CNAE principal", { placeholder: "0000-0/00" })}
              {campo("abertura", "Abertura", { type: "date" })}
              {campo("atividade", "Atividade principal", { wide: true })}
              {campo("logradouro", "Endereço", { wide: true, maxLength: 60 })}
              {campo("numero", "Número")}
              {campo("bairro", "Bairro", { maxLength: 60 })}
              {campo("municipio", "Cidade", { maxLength: 60 })}
              {lista(ufs, "uf", "UF")}
              {campo("cep", "CEP", {
                inputMode: "numeric",
                placeholder: "00000-000",
              })}
              {campo("situacao", "Situação cadastral", { maxLength: 20 })}
            </>
          )}
        </div>
        <div className="actions">
          {back}
          {enviar(solo ? "Continuar" : "Revisar dados")}
        </div>
      </>
    );
  } else {
    const erro = modo === "erro";
    corpo = (
      <>
        <h1>
          Qual é o CNPJ <em>da sua empresa?</em>
        </h1>
        <p>Vamos preencher os dados para você conferir.</p>
        <label>
          CNPJ
          <input
            id="doc"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="00.000.000/0000-00"
            maxLength={18}
            aria-describedby="hint"
            aria-invalid={modo === "invalido"}
            value={mask(cnpj)}
            onChange={(e) => {
              mudar(normalizeCnpj(e.target.value).slice(0, 14), null);
              if (modo !== "vazio") ir("vazio");
            }}
          />
        </label>
        <p
          id="hint"
          role="alert"
          className={`note ${erro || modo === "invalido" ? "warn" : ""}`}
        >
          {erro
            ? aviso
            : modo === "invalido"
              ? "CNPJ inválido. Confira os 14 dígitos."
              : "Encontramos razão social, endereço e atividade na Receita."}
        </p>
        <div className="actions">
          {back}
          {enviar(erro ? "Tentar de novo" : "Buscar empresa")}
          {erro ? (
            <button
              type="button"
              onClick={() => {
                mudar(cnpj, null);
                ir("editar");
              }}
            >
              Preencher à mão
            </button>
          ) : (
            <button
              type="button"
              className="link"
              onClick={() => {
                mudar("", null);
                ir("solo");
              }}
            >
              Não tenho CNPJ
            </button>
          )}
        </div>
      </>
    );
  }

  return (
    <form
      id="company"
      ref={form}
      // Typing after an error must not remount the CNPJ field.
      key={["vazio", "invalido", "erro"].includes(modo) ? "doc" : modo}
      noValidate={modo === "vazio" || modo === "invalido" || modo === "erro"}
      className={
        fase === "saindo"
          ? "lookupExit"
          : fase === "sucesso"
            ? "lookupExit success"
            : fase === "chegando"
              ? "arrival"
              : undefined
      }
      onSubmit={(e) => {
        e.preventDefault();
        if (modo === "editar" || modo === "solo") {
          const f = new FormData(e.currentTarget);
          const lido = Object.fromEntries(
            Object.keys(semDados()).map((k) => [
              k,
              String(f.get(k) ?? d[k as keyof DadosEmpresa]).trim(),
            ]),
          ) as DadosEmpresa;
          if (modo === "editar") lido.cep = lido.cep.replace(/\D/g, "");
          mudar(
            modo === "solo" ? "" : cnpj,
            {
              ...(modo === "solo" ? semDados() : lido),
              razaoSocial: lido.razaoSocial,
            },
            modo === "solo" ? [] : socios,
          );
          return ir("conferir");
        }
        if (modo === "conferir") return confirmar();
        void buscar();
      }}
    >
      {corpo}
    </form>
  );
}
