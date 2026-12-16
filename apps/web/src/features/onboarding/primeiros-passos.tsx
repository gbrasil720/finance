import { hasPermission } from "@gestor-financeiro/auth/permissions";
import {
  type Categoria,
  categoria,
  categorias,
  faixas,
  iniciais,
  projetar,
  sugerido,
} from "@gestor-financeiro/auth/primeiros-passos";
import { useNavigate, useRouter } from "@tanstack/react-router";
import {
  type ComponentType,
  Fragment,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { client } from "@/utils/orpc";
import { org, unwrap, useAction } from "../company/common";
import { slugify } from "../company/company";
import {
  Bank,
  CashFlow,
  CompanyIcon,
  Fiscal,
  Members,
  Payable,
  Receivable,
  Records,
  Statement,
  Subscription,
} from "../company/icons";
import { workspace } from "../company/shell";
import { Arrow, Back, Check, Chevron, Marca } from "./comum";
import { EtapaEmpresa } from "./empresa";
import { Lake } from "./lake";
import { arrive, depart } from "./motion";
import { Planos } from "./planos";
import {
  carregar,
  dataCurta,
  descartar,
  dinheiro,
  etapas,
  hojeBR,
  type Linha,
  passo,
  type Rascunho,
  salvar,
  type Tela,
  telas,
} from "./rascunho";
import { Scene } from "./scene";
import { type Escolha, semEscolha } from "./socios";
import { faixaSugerida } from "./sugestao";
import "./onboarding.css";

const iconeDe: Record<Categoria, ComponentType> = {
  Aluguel: CompanyIcon,
  Folha: Members,
  Fornecedor: Payable,
  Impostos: Fiscal,
  "Cliente recorrente": Receivable,
  Energia: Statement,
};
const simbolos = [CompanyIcon, Bank, Records, CashFlow, Subscription];
const nomesEtapa = ["Empresa", "Saldo", "Contas", "Projeção", "Plano"];

const linhaSugerida = (faixa: number, nome: Categoria): Linha => ({
  nome,
  valor: sugerido(faixa, nome),
  dia: categoria(nome).dia,
  manual: false,
});
const previa = ({ valor, dia, manual }: Linha) =>
  `${manual ? "" : "≈ "}${dinheiro(valor).replace(",00", "")} · dia ${dia || "—"}`;
/** The step in the address (`?etapa=`), if it names one. */
const daUrl = (search: { etapa?: unknown }) =>
  telas.find((t) => t === search.etapa);
const diaValido = (d: number) => Number.isInteger(d) && d >= 1 && d <= 31;

export function PrimeirosPassos() {
  const { active, user, role } = workspace.useRouteContext();
  const orgId = active?.id ?? "";
  const empresa = active?.name ?? "sua empresa";
  // Until the company step creates the company, the draft is the person's.
  const pessoal = `u:${user.id}`;
  const chave = orgId || pessoal;
  const navigate = useNavigate();
  const router = useRouter();
  const [s, setS] = useState(() => carregar(chave));
  const set = (patch: Partial<Rascunho>) => setS((r) => ({ ...r, ...patch }));
  const [erro, setErro] = useState("");
  /** Level 1: who creates the company. Not in the draft: it holds the CPF. */
  const [escolha, escolher] = useState<Escolha>(semEscolha);
  const [editando, setEditando] = useState<number | null>(null);
  const [hoje] = useState(hojeBR);
  const action = useAction();
  const work = useRef<HTMLDivElement>(null);
  const entries = useRef<HTMLDivElement>(null);
  const dir = useRef(1);
  const focar = useRef<string | null>(null);
  const chegou = useRef<"linha" | "edicao" | "faixa" | null>(null);
  const montado = useRef(false);
  /** The company the Empresa step created, if a later call failed. */
  const criada = useRef<string | null>(null);
  /** Puts `tela` in the address: a new history entry unless `replace`. */
  const marcar = (tela: Tela, replace = false) =>
    void navigate({
      to: "/primeiros-passos",
      search: { etapa: tela },
      replace,
    });

  useEffect(() => salvar(chave, s), [chave, s]);
  // The company exists: its draft (saved above) takes over the person's.
  useEffect(() => {
    if (orgId) descartar(pessoal);
  }, [orgId, pessoal]);
  useEffect(() => {
    // Turning reduced motion on mid-animation jumps to the end state.
    const m = matchMedia("(prefers-reduced-motion: reduce)");
    const fim = () => {
      if (m.matches) for (const a of document.getAnimations()) a.finish();
    };
    m.addEventListener("change", fim);
    return () => m.removeEventListener("change", fim);
  }, []);

  const p = useMemo(
    () => projetar(s.saldo, s.linhas, hoje, s.dias),
    [s.saldo, s.linhas, hoje, s.dias],
  );
  const low = p.primeiroNegativo;
  const etapa = passo(s.tela);
  const data = (i: number) => dataCurta(hoje, i);

  // Steps slide in from the side they were reached from.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new step only
  useLayoutEffect(() => {
    if (!montado.current) {
      montado.current = true;
      return;
    }
    if (etapa < 0 || etapa > 2 || !work.current) return;
    for (const el of work.current.children)
      arrive(
        el,
        dir.current * 24,
        0,
        el.tagName === "H1" ? 0 : el.classList.contains("actions") ? 110 : 60,
      );
  }, [s.tela]);
  useLayoutEffect(() => {
    if (focar.current) {
      document.getElementById(focar.current)?.focus();
      focar.current = null;
    }
    const tipo = chegou.current;
    chegou.current = null;
    if (tipo === "linha") arrive(entries.current?.lastElementChild, 0, -8);
    if (tipo === "edicao" && editando !== null) {
      arrive(document.getElementById(`edit${editando}`), 0, -8);
      document.getElementById(`v${editando}`)?.focus();
    }
    if (tipo === "faixa" && matchMedia("(max-width: 960px)").matches)
      document.getElementById("options")?.scrollIntoView({
        block: "start",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  });

  function falhar(texto: string, id?: string) {
    setErro(texto);
    if (id) focar.current = id;
  }
  /** The current step's checks, as the prototype runs them. */
  function valido() {
    if (s.tela === "saldo" && !s.informado) {
      falhar("Informe o saldo, mesmo que seja zero.", "balance");
      return false;
    }
    if (s.tela === "contas") {
      if (s.faixa === null) {
        falhar("Escolha uma faixa para estimar suas contas.");
        return false;
      }
      for (const [i, l] of s.linhas.entries()) {
        const campo = !l.valor ? `v${i}` : !diaValido(l.dia) ? `d${i}` : null;
        if (!campo) continue;
        setEditando(i);
        falhar(
          !l.valor
            ? `Informe o valor de ${l.nome} ou remova a linha.`
            : `Escolha um dia de 1 a 31 para ${l.nome}.`,
          campo,
        );
        return false;
      }
    }
    return true;
  }
  /**
   * `conferir`: run the current step's checks before moving forward.
   * `historico`: a new history entry; false when the address shows `tela`
   * already (back, forward, a link), and then a refusal puts this step back.
   */
  function go(tela: Tela, conferir = true, historico = true) {
    const alvo = passo(tela);
    if (conferir && alvo > etapa && etapa >= 0 && !valido()) {
      if (!historico) marcar(s.tela, true);
      return;
    }
    // The plans only after a projection.
    const destino = tela === "planos" && s.max < 2 ? "saldo" : tela;
    dir.current = alvo > etapa || s.tela === "boas-vindas" ? 1 : -1;
    if (etapa >= 0 && etapa < 3 && alvo >= 0 && alvo < 3 && alvo !== etapa)
      depart(work.current, dir.current);
    setErro("");
    setEditando(null);
    setS((r) => ({
      ...r,
      tela: destino,
      max: alvo >= 0 ? Math.max(r.max, alvo) : r.max,
    }));
    if (historico && destino !== s.tela) marcar(destino);
    scrollTo(0, 0);
  }
  /**
   * Where an address may land: never past the furthest step reached, never
   * ahead of the company, and never back into creating it once it exists.
   */
  function permitida(t: Tela): Tela {
    if (t === "boas-vindas" || t === "pausa") return t;
    if (!orgId) return "empresa";
    if (t === "empresa") return "boas-vindas";
    return passo(t) > s.max ? (etapas[s.max + 1] ?? "saldo") : t;
  }
  /** A step reached through the address: back, forward, reload or a link. */
  function chegar(t: Tela | undefined) {
    const destino = t ? permitida(t) : s.tela;
    if (destino !== t) marcar(destino, true);
    if (destino !== s.tela) go(destino, true, false);
  }
  const seguir = useRef(chegar);
  seguir.current = chegar;
  // On arrival only. Leaving for the panel remounts this page (the shell
  // brings its menu back) while the address already says /dashboard.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on arrival only
  useEffect(() => {
    const { pathname, search } = router.state.location;
    if (pathname === "/primeiros-passos") seguir.current(daUrl(search));
  }, []);
  useEffect(
    () =>
      router.history.subscribe(({ location, action }) => {
        if (action.type === "PUSH" || action.type === "REPLACE") return;
        if (location.pathname !== "/primeiros-passos") return;
        seguir.current(daUrl(router.parseLocation(location).search));
      }),
    [router],
  );
  const proxima = () => go(etapas[Math.min(4, etapa + 2)] ?? "planos");

  function concluir(
    situacao: "concluido" | "pulado",
    plano: Rascunho["plano"],
  ) {
    // Without a company (a hand-typed link) there is nothing to save yet.
    if (!orgId) return go("empresa");
    action.run(async () => {
      const valores =
        situacao === "concluido" && s.usar && s.informado
          ? {
              saldo: s.saldo,
              // A row left half-typed (reached back through the stepper)
              // stays out rather than failing the whole save.
              contas: s.linhas
                .filter((l) => l.valor > 0 && diaValido(l.dia))
                .map(({ nome, valor, dia }) => ({ nome, valor, dia })),
            }
          : undefined;
      await client.onboarding
        .concluir({ situacao, plano, valores })
        .catch((e: { code?: string }) => {
          // Another tab finished first: nothing left to save.
          if (e.code !== "CONFLICT") throw e;
        });
      descartar(orgId);
      // Saved already: from here on a failure must not read as "not saved".
      if (plano) {
        // Checkout only for plans on sale; otherwise the choice stays an
        // intention (saved above) and the trial goes on.
        const url = await client.assinatura
          .status()
          .then(async ({ planos }) =>
            planos.some((x) => x.id === plano)
              ? (await client.assinatura.assinar({ plano })).url
              : null,
          )
          .catch(() => "/assinatura");
        if (url) {
          location.assign(url);
          return;
        }
      }
      // Partners left to invite: the optional last step, else the panel.
      const convidar =
        hasPermission(role, { invitation: ["create"] }) &&
        (await client.socios.convidaveis().then(
          (r) => r.pessoas.length > 0,
          () => false,
        ));
      await navigate({ to: convidar ? "/convidar-socios" : "/dashboard" });
    }, "Não foi possível salvar. Tente de novo.");
  }

  /** Creates the company from the company step, then moves on to the balance. */
  function criarEmpresa() {
    const d = s.dados;
    if (!d) return;
    action.run(async () => {
      // The legal name: SPED (0000 NOME) and the public API read org.name.
      const nome = (d.razaoSocial || d.nomeFantasia).trim();
      const fiscal = {
        uf: d.uf,
        cep: d.cep,
        endereco: d.logradouro,
        numero: d.numero,
        bairro: d.bairro,
        codigoMunicipio: d.codigoMunicipio,
      };
      // A retry after a failure past this point reuses the same company.
      criada.current ??= unwrap(
        await org.create({
          name: nome,
          slug: `${slugify(nome) || "empresa"}-${crypto.randomUUID().slice(0, 6)}`,
          ...(s.cnpj ? { cnpj: s.cnpj } : {}),
          ...(d.regime ? { regimeTributario: d.regime } : {}),
          ...Object.fromEntries(Object.entries(fiscal).filter(([, v]) => v)),
        }),
      ).id;
      const nova = { id: criada.current };
      unwrap(await org.setActive({ organizationId: nova.id }));
      // The answer to "Qual destes sócios é você?", checked again on the
      // server against the QSA the company kept. Never blocks the step.
      const { socio } = escolha;
      if (
        socio === "nao" ||
        (typeof socio === "number" &&
          (s.socios[socio]?.tipo === "estrangeiro" ||
            escolha.estado === "conferido"))
      )
        await client.socios
          .identificar({
            ordem: socio === "nao" ? null : socio,
            cpf: escolha.cpf,
          })
          .catch(() => {});
      escolher(semEscolha());
      // Size and CNAE pre-select the band, unless bills were set already.
      const j = faixaSugerida(d);
      const semear = j !== null && !s.semeado;
      const next: Rascunho = {
        ...s,
        tela: "saldo",
        ...(semear && {
          faixa: j,
          semeado: true,
          sugerida: true,
          linhas: iniciais.map((nome) => linhaSugerida(j, nome)),
        }),
      };
      // Saved under the company before the route reloads with it.
      salvar(nova.id, next);
      setS(next);
      // The company step leaves the history: back from here is the welcome.
      marcar("saldo", true);
      dir.current = 1;
      scrollTo(0, 0);
      await router.invalidate();
    }, "Não foi possível criar a empresa. Confira os dados e tente de novo.");
  }

  function escolherFaixa(j: number) {
    setS((r) => ({
      ...r,
      faixa: j,
      semeado: true,
      sugerida: false,
      linhas:
        !r.semeado && !r.linhas.length
          ? iniciais.map((nome) => linhaSugerida(j, nome))
          : r.linhas.map((l) => (l.manual ? l : linhaSugerida(j, l.nome))),
    }));
    setEditando(null);
    setErro("");
    chegou.current = "faixa";
  }
  function alternar(nome: Categoria) {
    const j = s.linhas.findIndex((l) => l.nome === nome);
    if (j >= 0) {
      depart(entries.current?.children[j], 1, true);
      set({ linhas: s.linhas.filter((_, i) => i !== j) });
    } else {
      set({
        linhas: [
          ...s.linhas,
          s.edicoes[nome] ?? linhaSugerida(s.faixa ?? 0, nome),
        ],
      });
      chegou.current = "linha";
    }
    setEditando(null);
    setErro("");
  }
  function editar(i: number) {
    setEditando(editando === i ? null : i);
    if (editando !== i) chegou.current = "edicao";
  }
  function mudar(i: number, patch: Partial<Linha>) {
    setErro("");
    setS((r) => {
      const linha = { ...r.linhas[i], ...patch, manual: true } as Linha;
      return {
        ...r,
        linhas: r.linhas.map((l, j) => (j === i ? linha : l)),
        edicoes: { ...r.edicoes, [linha.nome]: linha },
      };
    });
  }

  if (s.tela === "boas-vindas" || s.tela === "pausa")
    return (
      <div className="onb">
        <Abertura
          pausa={s.tela === "pausa"}
          empresa={orgId ? empresa : null}
          comecar={() => go(orgId ? "saldo" : "empresa")}
          retomar={() => go(s.retomar)}
          pular={() => concluir("pulado", null)}
          painel={orgId ? () => navigate({ to: "/dashboard" }) : null}
          busy={action.busy}
          feedback={action.feedback}
        />
      </div>
    );
  if (s.tela === "planos")
    return (
      <div className="onb">
        <Planos
          titulo={
            low === null
              ? "Seu saldo cobre o período."
              : `Seu caixa aperta em ${data(low)}.`
          }
          motivo={(() => {
            const entrada = p.eventos.find((e) => e.valor > 0);
            return `Estimativa · ${
              entrada
                ? `Concilie o recebimento de ${dinheiro(entrada.valor)} previsto para ${data(entrada.dia)}.`
                : "Confira os lançamentos do banco com a conciliação."
            } Por isso, sugerimos o Profissional.`;
          })()}
          voltar={() => go("projecao")}
          escolher={(plano) => concluir("concluido", plano)}
          depois={() => concluir("concluido", null)}
          busy={action.busy}
          feedback={action.feedback}
        />
      </div>
    );

  const voltar = (
    <button
      type="button"
      className="link"
      onClick={() => go(etapa ? (etapas[etapa] ?? "saldo") : "boas-vindas")}
    >
      <Back />
      Voltar
    </button>
  );
  const cta = (
    <button type="button" className="primary" onClick={proxima}>
      {["Continuar", "Ver projeção", "Conhecer planos"][etapa]}
      <Arrow />
    </button>
  );
  const valorRisco = low === null ? 0 : (p.saldos[low] ?? 0);

  return (
    <div className="onb">
      <div
        id="canvas"
        data-stage={etapa}
        className={
          etapa < 0 || (etapa === 0 && !s.informado) ? "empty" : undefined
        }
        style={
          {
            "--shift": `${[0, 2, -3][etapa] ?? 0}%`,
            "--lift": `${[0, -2, 2][etapa] ?? 0}%`,
            "--zoom": [1, 1.08, 1.13][etapa] ?? 1,
          } as React.CSSProperties
        }
      >
        <Lake
          saldos={p.saldos}
          low={low}
          etapa={etapa}
          ativo={s.informado}
          hoje={hoje}
        />
        <div id="content">
          <div className="row">
            <Marca />
            <button
              type="button"
              className="link"
              onClick={() => {
                set({ retomar: s.tela });
                go("pausa");
              }}
            >
              Continuar depois
            </button>
          </div>
          <nav id="nav" aria-label="Etapas">
            {nomesEtapa.map((nome, i) => {
              const Icone = simbolos[i] as ComponentType;
              const n = i - 1;
              return (
                <Fragment key={nome}>
                  {i > 0 && (
                    <i className={n - 1 < etapa ? "filled" : undefined} />
                  )}
                  <button
                    type="button"
                    title={nome}
                    aria-label={nome}
                    aria-current={n === etapa ? "step" : undefined}
                    // Once created, the company is edited in its settings;
                    // without one, nothing walks ahead of it.
                    disabled={n < 0 ? !!orgId : n > s.max || !orgId}
                    className={
                      n < etapa || (n < 0 && orgId) ? "done" : undefined
                    }
                    onClick={() => go(etapas[i] ?? "saldo")}
                  >
                    <Icone />
                  </button>
                </Fragment>
              );
            })}
            <small>{etapa + 2} de 5</small>
          </nav>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: Enter submits the step, as in a form */}
          <div
            id="work"
            ref={work}
            onKeyDown={(e) => {
              if (
                etapa >= 0 &&
                e.key === "Enter" &&
                (e.target as HTMLElement).tagName === "INPUT"
              ) {
                e.preventDefault();
                proxima();
              }
            }}
          >
            {etapa < 0 && (
              <EtapaEmpresa
                cnpj={s.cnpj}
                dados={s.dados}
                socios={s.socios}
                conta={user.name}
                escolha={escolha}
                escolher={escolher}
                mudar={(cnpj, dados, socios = []) => {
                  set({ cnpj, dados, socios });
                  if (cnpj !== s.cnpj || !socios.length) escolher(semEscolha());
                }}
                confirmar={criarEmpresa}
                voltar={() => go("boas-vindas")}
                busy={action.busy}
                feedback={action.feedback}
              />
            )}
            {etapa === 0 && (
              <>
                <h1>
                  Quanto você tem <em>em caixa?</em>
                </h1>
                <p>
                  Escolha um saldo aproximado para continuar ou informe o valor
                  exato da {empresa}.
                </p>
                <div className="picks">
                  {[5000, 20000, 50000, 100000].map((v) => (
                    <button
                      type="button"
                      key={v}
                      onClick={() => {
                        set({ saldo: v * 100, informado: true });
                        go("contas", false);
                      }}
                    >
                      R$ {v / 1000} mil
                      <Arrow />
                    </button>
                  ))}
                </div>
                <Saldo
                  saldo={s.saldo}
                  informado={s.informado}
                  mudar={(saldo, informado) => {
                    setErro("");
                    set({ saldo, informado });
                  }}
                />
              </>
            )}
            {etapa === 1 && (
              <>
                <h1>
                  Quanto a empresa <em>fatura por mês?</em>
                </h1>
                <p>
                  {s.sugerida
                    ? "Sugerimos a faixa pelo porte e pelo CNAE. Confirme ou escolha outra."
                    : "Escolha uma faixa para estimar as contas."}{" "}
                  Você pode ajustar os valores e os dias depois.
                </p>
                <div id="sizes" className="picks">
                  {faixas.map((f, i) => (
                    <button
                      type="button"
                      key={f.nome}
                      aria-pressed={s.faixa === i}
                      className={s.faixa === i ? "selected" : undefined}
                      onClick={() => escolherFaixa(i)}
                    >
                      {f.nome}
                      {s.faixa === i && <Check />}
                    </button>
                  ))}
                </div>
                <div id="options" hidden={s.faixa === null}>
                  <h2>Quais contas se repetem?</h2>
                  <div id="chips" className="chips">
                    {categorias.map(({ nome }) => {
                      const Icone = iconeDe[nome];
                      return (
                        <button
                          type="button"
                          key={nome}
                          aria-pressed={s.linhas.some((l) => l.nome === nome)}
                          onClick={() => alternar(nome)}
                        >
                          <Icone />
                          {nome}
                        </button>
                      );
                    })}
                  </div>
                  <small>
                    Toque numa conta abaixo para ajustar a estimativa.
                  </small>
                  <div id="entries" ref={entries}>
                    {s.linhas.length ? (
                      s.linhas.map((l, i) => {
                        const entrada = categoria(l.nome).entrada;
                        return (
                          <div className="estimate" key={l.nome}>
                            <button
                              type="button"
                              aria-expanded={editando === i}
                              onClick={() => editar(i)}
                            >
                              <span>
                                <b className={entrada ? "in" : "out"}>
                                  {entrada ? "+" : "−"}
                                </b>{" "}
                                {l.nome}
                              </span>
                              <small>{previa(l)}</small>
                              <Chevron />
                            </button>
                            {editando === i && (
                              <div id={`edit${i}`} className="editRow">
                                <label>
                                  Valor (R$)
                                  <input
                                    id={`v${i}`}
                                    inputMode="numeric"
                                    value={dinheiro(l.valor)}
                                    onFocus={(e) => e.currentTarget.select()}
                                    onChange={(e) =>
                                      mudar(i, {
                                        valor: Number(
                                          e.target.value
                                            .replace(/\D/g, "")
                                            .slice(0, 12),
                                        ),
                                      })
                                    }
                                  />
                                </label>
                                <label>
                                  {entrada ? "Recebe dia" : "Vence dia"}
                                  <input
                                    id={`d${i}`}
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    max={31}
                                    value={l.dia || ""}
                                    onFocus={(e) => e.currentTarget.select()}
                                    onChange={(e) =>
                                      mudar(i, { dia: Number(e.target.value) })
                                    }
                                  />
                                </label>
                                <button type="button" onClick={() => editar(i)}>
                                  Pronto
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <small>
                        Selecione uma conta para ver o efeito no caixa.
                      </small>
                    )}
                  </div>
                </div>
              </>
            )}
            {etapa === 2 && (
              <>
                <h1>
                  {low === null ? (
                    <>
                      Seu saldo cobre <em>o período.</em>
                    </>
                  ) : (
                    <>
                      O caixa aperta <em>em {data(low)}.</em>
                    </>
                  )}
                </h1>
                <p>
                  {low === null
                    ? `O saldo final previsto é ${dinheiro(p.final)}.`
                    : `Faltam ${dinheiro(-valorRisco)} em ${data(low)}. Tente antecipar uma entrada ou negociar um prazo.`}
                </p>
                <small>Estimativa com valores ajustáveis</small>
                <div id="result">
                  <div className="row">
                    <h2>Próximos {s.dias} dias</h2>
                    <div id="period">
                      {([30, 60] as const).map((d) => (
                        <button
                          type="button"
                          key={d}
                          aria-pressed={s.dias === d}
                          className={s.dias === d ? "selected" : undefined}
                          onClick={() => set({ dias: d })}
                        >
                          {d} dias
                        </button>
                      ))}
                    </div>
                  </div>
                  {p.eventos.length ? (
                    p.eventos.map((e) => {
                      const Icone = iconeDe[e.nome];
                      return (
                        <div
                          key={`${e.data}${e.nome}`}
                          className={`feature ${e.dia === low ? "risk" : e.valor > 0 ? "in" : ""}`}
                        >
                          <span>
                            <Icone />
                            {data(e.dia)} · {e.nome}
                          </span>
                          <b>
                            {e.valor > 0 ? "+" : ""}
                            {dinheiro(e.valor)}
                            <small>Saldo {dinheiro(e.saldo)}</small>
                          </b>
                        </div>
                      );
                    })
                  ) : (
                    <p>Sem contas mensais, o saldo fica estável.</p>
                  )}
                </div>
                <Consentimento
                  usar={s.usar}
                  mudar={(usar) => set({ usar })}
                  saldo={s.saldo}
                  contas={s.linhas.length}
                />
              </>
            )}
            {etapa >= 0 && (
              <>
                <div id="err" role="alert">
                  {erro}
                </div>
                {etapa === 2 && action.feedback}
                <div className="actions">
                  {voltar}
                  {cta}
                  {etapa === 2 && (
                    <button
                      type="button"
                      className="link"
                      disabled={action.busy}
                      onClick={() => concluir("concluido", null)}
                    >
                      Ir ao painel
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Balance typed as digits; a leading minus makes it negative. */
function Saldo({
  saldo,
  informado,
  mudar,
}: {
  saldo: number;
  informado: boolean;
  mudar: (saldo: number, informado: boolean) => void;
}) {
  const [texto, setTexto] = useState(informado ? dinheiro(saldo) : "");
  return (
    <label>
      Ou digite o saldo disponível hoje
      <input
        id="balance"
        placeholder="R$ 0,00"
        inputMode="numeric"
        value={texto}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "-") {
            setTexto(v);
            mudar(0, false);
            return;
          }
          const digitos = v.replace(/\D/g, "").slice(0, 12);
          const valor = Number(digitos) * (v.includes("-") ? -1 : 1);
          setTexto(digitos ? dinheiro(valor) : "");
          mudar(valor, !!digitos);
        }}
      />
    </label>
  );
}

/** "Usar estes valores" vs "Só explorar": what concluding will save. */
function Consentimento({
  usar,
  mudar,
  saldo,
  contas,
}: {
  usar: boolean;
  mudar: (usar: boolean) => void;
  saldo: number;
  contas: number;
}) {
  return (
    <fieldset className="consent">
      <div className="row">
        <legend>Ao concluir</legend>
        <div className="segmented">
          <label>
            <input
              type="radio"
              name="usar"
              checked={usar}
              onChange={() => mudar(true)}
            />
            Usar estes valores
          </label>
          <label>
            <input
              type="radio"
              name="usar"
              checked={!usar}
              onChange={() => mudar(false)}
            />
            Só explorar
          </label>
        </div>
      </div>
      <small aria-live="polite">
        {usar
          ? // The account is created only when the company has none yet.
            `Conta principal com ${dinheiro(saldo)}, se ainda não houver conta${
              contas
                ? `, e ${contas} ${contas === 1 ? "conta prevista" : "contas previstas"} por 12 meses`
                : ""
            }. Você ajusta tudo depois.`
          : "Nada desta simulação é salvo na empresa."}
      </small>
    </fieldset>
  );
}

function Abertura({
  pausa,
  empresa,
  comecar,
  retomar,
  pular,
  painel,
  busy,
  feedback,
}: {
  pausa: boolean;
  /** Null until the company exists. */
  empresa: string | null;
  comecar: () => void;
  retomar: () => void;
  pular: () => void;
  painel: (() => void) | null;
  busy: boolean;
  feedback: ReactNode;
}) {
  const intro = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!intro.current) return;
    Array.from(intro.current.children).forEach((el, i) => {
      arrive(el, 0, 12, [0, 60, 110, 150, 180, 200][i]);
    });
  }, []);
  return (
    <div id="rest">
      <div className="intro" ref={intro}>
        <Marca />
        {pausa ? (
          <>
            <h1>Seu progresso está salvo.</h1>
            <p>Continue neste navegador quando quiser.</p>
            <div className="actions">
              <button type="button" className="primary" onClick={retomar}>
                Retomar simulação
              </button>
              {painel && (
                <button type="button" className="link" onClick={painel}>
                  Ir ao painel
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <h1>
              Veja quando <em>o caixa aperta.</em>
            </h1>
            <p>
              {empresa
                ? `${empresa} já está no Konto. Projete os próximos 30 dias.`
                : "Cadastre sua empresa e projete os próximos 30 dias."}
            </p>
            <div className="journey">
              <span>
                <CompanyIcon />
                Sua empresa
              </span>
              <Arrow />
              <span>
                <Records />
                Saldo e contas
              </span>
              <Arrow />
              <span>
                <CashFlow />
                Veja a projeção
              </span>
            </div>
            <div className="actions">
              <button type="button" className="primary" onClick={comecar}>
                Começar
                <Arrow />
              </button>
            </div>
            {/* Without a company there is no panel to skip to. */}
            {empresa && (
              <div className="skip">
                <button
                  type="button"
                  className="link"
                  disabled={busy}
                  onClick={pular}
                >
                  Pular e ir ao painel
                </button>
                {feedback}
              </div>
            )}
          </>
        )}
      </div>
      <Scene />
    </div>
  );
}
