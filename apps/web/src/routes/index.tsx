import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@gestor-financeiro/ui/components/accordion";
import { buttonVariants } from "@gestor-financeiro/ui/components/button";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesColumn,
  Check,
  Download,
  FileSpreadsheet,
  Landmark,
  Layers3,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { template } from "@/features/cadastros/csv";
import { Brand } from "@/features/company/common";
import { CashPreview } from "@/features/landing/cash-preview";
export const Route = createFileRoute("/")({
  component: Home,
  head: () => ({ meta: [{ title: "Konto | Fluxo de caixa para empresas" }] }),
});
const questions = [
  [
    "Posso usar os dados da minha empresa?",
    "Sim. No app, cadastre suas contas bancárias, pagamentos e recebimentos para projetar o caixa. O simulador desta página usa valores fictícios.",
  ],
  [
    "Preciso trocar meu ERP?",
    "Não. Mantenha vendas, compras e estoque no seu sistema. O Konto se conecta direto ao Bling e ao Omie, e ao TOTVS Protheus e ao SAP Business One em beta. Outros sistemas podem usar a API do Konto, ou começar por arquivos OFX e CSV.",
  ],
  [
    "Por que o lucro e o saldo são diferentes?",
    "Uma venda a prazo pode gerar lucro no mês da venda. No caixa, o dinheiro só entra quando o cliente paga. A DRE mostra o resultado do período e o fluxo de caixa mostra o dinheiro disponível.",
  ],
  [
    "O módulo fiscal é obrigatório?",
    "Não. É um adicional pago para importar notas fiscais, consultar impostos e lançar guias em contas a pagar.",
  ],
];
const screens = [
  {
    id: "contas",
    label: "Saldos",
    icon: Wallet,
    caption: "Veja quanto há em cada banco e o total disponível.",
    alt: "Contas bancárias da Alfa Comércio com saldo consolidado de R$ 184.520.",
  },
  {
    id: "contas-a-pagar",
    label: "Pagamentos",
    icon: CalendarDays,
    caption: "Separe o que vence hoje do que ainda aguarda aprovação.",
    alt: "Contas a pagar com R$ 4.600 vencendo hoje e R$ 1.450 aguardando aprovação.",
  },
  {
    id: "orcamento",
    label: "Orçamento",
    icon: ChartNoAxesColumn,
    caption: "Compare os gastos do mês com o que você planejou.",
    alt: "Orçamento anual com valores planejados, realizados e desvio de 9%.",
  },
];
function ProductGallery() {
  const [screen, select] = useState(screens[0]);
  return (
    <section className="showcase" id="guia">
      <div className="spread">
        <div>
          <span className="kicker">02 &nbsp; Por dentro do Konto</span>
          <h2>Seu dia a dia no Konto.</h2>
          <div className="views">
            {screens.map((item) => (
              <button
                type="button"
                key={item.id}
                aria-pressed={screen === item}
                onClick={() => select(item)}
              >
                <item.icon size={20} />
                {item.label}
                <ArrowRight size={18} />
              </button>
            ))}
          </div>
        </div>
        <figure aria-live="polite">
          <div className="window">
            <div className="window-title">
              <img src="/konto.svg" alt="" width="17" height="17" /> Alfa
              Comércio <span>Dados fictícios</span>
            </div>
            <picture key={screen.id}>
              <source
                media="(max-width: 600px)"
                srcSet={`/${screen.id}-410.webp`}
              />
              <img
                loading="lazy"
                src={`/${screen.id}-1230.webp`}
                alt={screen.alt}
              />
            </picture>
          </div>
          <figcaption>{screen.caption}</figcaption>
        </figure>
      </div>
    </section>
  );
}
function FileExamples() {
  const [matched, setMatched] = useState(false);
  return (
    <div className="sources">
      <div className="bank-example">
        <h3>
          <Landmark /> Bancos
        </h3>
        <p>Concilie extratos OFX ou CSV com os lançamentos do Konto.</p>
        <div className="sample">
          <div>
            <span>Extrato</span> Pix · Casa Lima <b>R$ 4.200</b>
          </div>
          <div>
            <span>Konto</span> Pedido 1048 <b>R$ 4.200</b>
          </div>
        </div>
        <button
          type="button"
          aria-pressed={matched}
          onClick={() => setMatched(!matched)}
        >
          {matched ? (
            <>
              <Check size={17} /> Conciliado · Desfazer
            </>
          ) : (
            <>
              Simular conciliação <ArrowRight size={17} />
            </>
          )}
        </button>
      </div>
      <div className="sheet-example">
        <h3>
          <FileSpreadsheet />
          Excel e Google Sheets
        </h3>
        <p>Importe cadastros em CSV ou exporte sua DRE.</p>
        <div className="sample">
          <div>
            <span>01</span>Casa Lima <b>Cliente</b>
          </div>
          <div>
            <span>02</span>Distribuidora Sul <b>Fornecedor</b>
          </div>
        </div>
        <a
          download="cadastros.csv"
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${template}`)}`}
        >
          Baixar modelo CSV <Download size={17} />
        </a>
      </div>
    </div>
  );
}
function Home() {
  const home = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (
      !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("in-view");
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.25 },
    );
    for (const target of home.current?.querySelectorAll(
      ".gf-plot, .showcase figure, .erp-flow",
    ) ?? [])
      observer.observe(target);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="home" id="inicio" ref={home}>
      <header className="mast">
        <Brand />
        <nav>
          <a href="#simular">Simulador</a>
          <a href="#guia">Recursos</a>
          <a href="#compatibilidade">Compatibilidade</a>
          <a href="#duvidas">Dúvidas</a>
        </nav>
        <Link
          to="/login"
          className={buttonVariants({ variant: "ghost", className: "enter" })}
        >
          Entrar <ArrowUpRight size={18} />
        </Link>
      </header>
      <main>
        <section className="cover">
          <div>
            <span className="kicker">Gestão financeira para empresas</span>
            <h1>
              Seu caixa,
              <br />
              <em>à vista.</em>
            </h1>
            <p>
              Reúna saldos, pagamentos e recebimentos. Veja quanto vai sobrar no
              caixa nos próximos 90 dias.
            </p>
            <a
              href="#simular"
              className={buttonVariants({
                variant: "default",
                className: "action",
              })}
            >
              Simular meu caixa <ArrowDown size={18} />
            </a>
            <a className="compat-link" href="#compatibilidade">
              Ver bancos, planilhas e ERPs ↓
            </a>
          </div>
          <figure>
            <div className="fjord-frame">
              <img
                src="/fjord.webp"
                alt="Veleiro entre as montanhas de um fiorde sob o sol alaranjado"
                width="1536"
                height="1024"
              />
            </div>

            <figcaption>
              <span>Fig. 01 &nbsp; / &nbsp; Fiorde</span>
              <span>Noruega &nbsp; ↗</span>
            </figcaption>
          </figure>
        </section>
        <section className="spread" id="simular">
          <div>
            <span className="kicker">01 &nbsp; Simulador</span>
            <h2>E se um cliente atrasar?</h2>
            <p>
              Adie uma entrada de R$ 40 mil e veja quando o saldo se recupera.
            </p>
          </div>
          <CashPreview />
        </section>
        <ProductGallery />
        <section className="spread formats" id="compatibilidade">
          <div>
            <span className="kicker">03 &nbsp; Compatibilidade</span>
            <h2>Do ERP à planilha.</h2>
          </div>
          <div className="compat-grid">
            <div className="erp">
              <div>
                <h3>Continue com seu ERP.</h3>
                <p>
                  Conecte seu ERP com um guia passo a passo. Contas a pagar e a
                  receber chegam sozinhas, e cada baixa feita no Konto volta
                  para o ERP. Outros sistemas usam a API e os webhooks do Konto.
                </p>
              </div>
              <div className="erp-flow" aria-hidden="true">
                <span>
                  <Layers3 size={28} />
                  ERP
                </span>
                <div>
                  <span>
                    API <ArrowRight size={16} />
                  </span>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 200 64"
                    preserveAspectRatio="none"
                    fill="none"
                  >
                    <path
                      d="M0 6H54C98 6 102 58 146 58H200M0 58H54C98 58 102 6 146 6H200"
                      stroke="#7799b0"
                      strokeWidth="1.5"
                    />
                    <g
                      className="erp-signals"
                      strokeWidth="3"
                      strokeLinecap="round"
                    >
                      <path
                        pathLength="100"
                        stroke="#ff986e"
                        d="M0 6H54C98 6 102 58 146 58H200"
                      />
                      <path
                        pathLength="100"
                        stroke="#c1e5fa"
                        d="M200 6H146C102 6 98 58 54 58H0"
                      />
                    </g>
                    <circle cx="42" cy="6" r="4" fill="#ff844f" />
                    <circle cx="158" cy="6" r="4" fill="#ff844f" />
                    <circle cx="68" cy="56" r="3" fill="#b9dce9" />
                    <circle cx="137" cy="57" r="3" fill="#b9dce9" />
                  </svg>
                  <span>
                    <ArrowRight
                      size={16}
                      style={{ transform: "rotate(180deg)" }}
                    />{" "}
                    Webhooks
                  </span>
                </div>
                <span>
                  <img src="/konto.svg" width="28" height="28" alt="" />
                  Konto
                </span>
              </div>
              <div className="connectors">
                <h4>Conectores nativos</h4>
                <ul>
                  <li>
                    <img src="/erp/sap.svg" alt="SAP" /> Business One · beta
                  </li>
                  <li>
                    <img src="/erp/totvs.png" alt="TOTVS" /> Protheus · beta
                  </li>
                  <li>
                    <img src="/erp/omie.webp" alt="Omie" />
                  </li>
                  <li>
                    <img src="/erp/bling.svg" alt="Bling" />
                  </li>
                </ul>
              </div>
            </div>
            <FileExamples />
          </div>
        </section>
        <section className="spread" id="duvidas">
          <div>
            <span className="kicker">04 &nbsp; Dúvidas</span>
            <h2>Perguntas frequentes</h2>
          </div>
          <Accordion multiple>
            {questions.map(([q, a]) => (
              <AccordionItem key={q}>
                <AccordionTrigger>{q}</AccordionTrigger>
                <AccordionContent>
                  <p>{a}</p>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      </main>
      <footer className="horizon">
        <div className="horizon-invite">
          <h2>
            Seu próximo passo,
            <br />
            <em>à vista.</em>
          </h2>
          <Link to="/login" className={buttonVariants({ className: "action" })}>
            Acessar o Konto <ArrowUpRight size={18} />
          </Link>
        </div>
        <div className="horizon-art" aria-hidden="true" />
        <div className="horizon-base">
          <Brand />
          <nav aria-label="Rodapé">
            <a href="#simular">Simulador</a>
            <a href="#guia">Recursos</a>
            <a href="#compatibilidade">Compatibilidade</a>
            <a href="#duvidas">Dúvidas</a>
          </nav>
          <a href="#inicio">Voltar ao topo ↑</a>
        </div>
      </footer>
    </div>
  );
}
