import {
  type PlanoId,
  planos,
  type Recurso,
} from "@gestor-financeiro/auth/planos";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@gestor-financeiro/ui/components/dialog";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Back, Check, Marca } from "./comum";
import { move, reduced } from "./motion";

const ordem: PlanoId[] = ["essencial", "profissional", "empresarial"];
const cartao: Record<
  PlanoId,
  { ideal: string; itens: string[]; limite: string }
> = {
  essencial: {
    ideal: "organiza as entradas e saídas do dia a dia.",
    itens: [
      "Agenda de pagamentos",
      "Controle dos recebimentos",
      "Saldos das contas bancárias",
      "Previsão do fluxo de caixa",
    ],
    limite: "Até 2 usuários e 2 contas",
  },
  profissional: {
    ideal: "confere o extrato e planeja os gastos com a equipe.",
    itens: [
      "Conciliação de OFX e CSV",
      "Aprovação de pagamentos",
      "DRE e controle do orçamento",
      "Projeção diária de caixa",
    ],
    limite: "Até 10 usuários e 10 contas",
  },
  empresarial: {
    ideal: "conecta sistemas e acompanha várias equipes.",
    itens: [
      "Integração pela API",
      "Google Sheets e Looker Studio",
      "Conciliação e aprovações",
      "DRE e orçamento",
    ],
    limite: "Usuários e contas ilimitados",
  },
};

/**
 * Soft paywall: the trial goes on whatever the choice. Three plans side by
 * side (a snapping carousel on phones), the professional one recommended
 * with the reason taken from the projection.
 */
export function Planos({
  titulo,
  motivo,
  voltar,
  escolher,
  depois,
  busy,
  feedback,
}: {
  titulo: string;
  motivo: string;
  voltar: () => void;
  escolher: (plano: PlanoId) => void;
  depois: () => void;
  busy: boolean;
  feedback: ReactNode;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [atual, setAtual] = useState(1);
  const [comparar, setComparar] = useState(false);

  function centrar(i: number, suave = true) {
    const r = rail.current;
    const card = r?.children[i] as HTMLElement | undefined;
    if (!r || !card) return;
    r.scrollTo({
      left: card.offsetLeft - (r.clientWidth - card.offsetWidth) / 2,
      behavior: suave && !reduced() ? "smooth" : "instant",
    });
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on arrival
  useLayoutEffect(() => {
    centrar(1, false);
    // The recommended card lands last.
    Array.from(rail.current?.children ?? []).forEach((card, i) => {
      move(
        card,
        [
          {
            opacity: 0,
            transform: i === 1 ? "translateY(26px)" : "translateY(16px)",
          },
          { opacity: 1, transform: getComputedStyle(card).transform },
        ],
        240,
        [0, 120, 60][i],
      );
    });
  }, []);

  return (
    <div id="pricing">
      <img className="coast" src="/onboarding/fiorde-paywall.svg" alt="" />
      <Marca />
      <h1>
        {titulo} <em>Como acompanhar?</em>
      </h1>
      <p>{motivo}</p>
      <div
        id="tiers"
        ref={rail}
        onScroll={(e) => {
          const r = e.currentTarget;
          const w = (r.children[0] as HTMLElement).offsetWidth + 12;
          setAtual(Math.round(r.scrollLeft / w));
        }}
      >
        {ordem.map((id, i) => {
          const p = planos[id];
          const c = cartao[id];
          return (
            <div key={id} className={`tier ${i === 1 ? "best" : ""}`}>
              {i === 1 && <span className="badge">Recomendado para você</span>}
              <h2>{p.nome}</h2>
              <div className="cost">
                R$ {p.preco / 100}
                <span> / mês</span>
              </div>
              <p>Ideal para quem {c.ideal}</p>
              <ul>
                {c.itens.map((t) => (
                  <li key={t}>
                    <Check />
                    {t}
                  </li>
                ))}
              </ul>
              <small>{c.limite}</small>
              <button
                type="button"
                disabled={busy}
                onClick={() => escolher(id)}
              >
                Escolher {p.nome}
              </button>
            </div>
          );
        })}
      </div>
      <div id="pager">
        {ordem.map((id, i) => (
          <button
            type="button"
            key={id}
            aria-label={`Mostrar ${planos[id].nome}`}
            aria-current={i === atual}
            onClick={() => centrar(i)}
          />
        ))}
      </div>
      {feedback}
      <div id="terms">
        <button type="button" className="link" onClick={voltar}>
          <Back />
          Voltar
        </button>
        {/* Short enough to end before the lighthouse at 1440 px. */}
        <span>14 dias grátis · sem cartão · Fiscal à parte após o teste</span>
        <button
          type="button"
          className="link"
          onClick={() => setComparar(true)}
        >
          Comparar planos
        </button>
        <button type="button" className="link" disabled={busy} onClick={depois}>
          Decidir depois
        </button>
      </div>
      {comparar && <Comparar fechar={() => setComparar(false)} />}
    </div>
  );
}

const linhas: [string, (id: PlanoId) => ReactNode][] = [
  ["Preço mensal", (id) => `R$ ${planos[id].preco / 100}`],
  [
    "Usuários",
    (id) =>
      Number.isFinite(planos[id].usuarios) ? planos[id].usuarios : "Ilimitados",
  ],
  [
    "Contas bancárias",
    (id) =>
      Number.isFinite(planos[id].contas) ? planos[id].contas : "Ilimitadas",
  ],
  ["Pagamentos, recebimentos e fluxo de caixa", () => true],
  ...(
    [
      ["Conciliação de OFX e CSV", "conciliacao"],
      ["Aprovação de pagamentos", "aprovacao"],
      ["DRE", "dre"],
      ["Orçamento", "orcamento"],
      ["Google Sheets e Looker Studio", "google"],
      ["Integração pela API", "api"],
    ] as const
  ).map(
    ([nome, recurso]) =>
      [
        nome,
        (id: PlanoId) => (planos[id].recursos as Recurso[]).includes(recurso),
      ] as [string, (id: PlanoId) => ReactNode],
  ),
  ["Fiscal e tributário", () => "À parte"],
];

function Comparar({ fechar }: { fechar: () => void }) {
  const [aberto, setAberto] = useState(true);
  // Start at the top of the table, not at the close button below it.
  const tabela = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      open={aberto}
      onOpenChange={setAberto}
      onOpenChangeComplete={(open) => {
        if (!open) fechar();
      }}
    >
      <DialogContent
        className="workspace modal onb-compare"
        initialFocus={tabela}
      >
        <DialogTitle>Comparar planos</DialogTitle>
        <div
          className="onb-compare-scroll"
          ref={tabela}
          tabIndex={-1}
          role="region"
          aria-label="Recursos por plano"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">Recurso</span>
                </th>
                {ordem.map((id) => (
                  <th
                    key={id}
                    scope="col"
                    className={id === "profissional" ? "best" : undefined}
                  >
                    {planos[id].nome}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map(([nome, valor]) => (
                <tr key={nome}>
                  <th scope="row">{nome}</th>
                  {ordem.map((id) => {
                    const v = valor(id);
                    return (
                      <td
                        key={id}
                        className={id === "profissional" ? "best" : undefined}
                      >
                        {v === true ? (
                          <>
                            <Check />
                            <span className="sr-only">Incluído</span>
                          </>
                        ) : v === false ? (
                          <>
                            <span aria-hidden="true">—</span>
                            <span className="sr-only">Não incluído</span>
                          </>
                        ) : (
                          v
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="onb-compare-note">
          Durante o teste de 14 dias, tudo fica liberado, inclusive o Fiscal.
        </p>
        <DialogClose className="onb-compare-close">Fechar</DialogClose>
      </DialogContent>
    </Dialog>
  );
}
