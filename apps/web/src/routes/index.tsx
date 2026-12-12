import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@gestor-financeiro/ui/components/collapsible";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  ChartNoAxesCombined,
  Landmark,
  Layers,
  Plus,
} from "lucide-react";
import { CashPreview } from "@/features/landing/cash-preview";
import "@/features/landing/landing.css";

export const Route = createFileRoute("/")({
  component: Home,
  head: () => ({
    meta: [
      { title: "Gestor Financeiro | Fluxo de caixa integrado ao ERP" },
      {
        name: "description",
        content:
          "Reúna contas, bancos e orçamento e projete o caixa da sua empresa para os próximos 90 dias.",
      },
    ],
  }),
});

const questions = [
  [
    "Preciso trocar meu ERP?",
    "Não. Vendas, compras, estoque e produção continuam no ERP. O Gestor Financeiro recebe pedidos, notas e títulos e devolve as baixas e os lançamentos.",
  ],
  [
    "Como funciona a projeção de caixa?",
    "O saldo de hoje é o ponto de partida. A cada vencimento, somamos os recebimentos previstos e descontamos os pagamentos. Assim você vê quando pode faltar dinheiro.",
  ],
  [
    "O módulo fiscal é obrigatório?",
    "Não. Você pode manter a rotina fiscal no ERP ou com o contador e importar apenas os tributos a pagar para o caixa e a DRE.",
  ],
];

function Home() {
  return (
    <div className="gf" lang="pt-BR" id="inicio">
      <header>
        <a href="#inicio" className="gf-brand">
          <span aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Gestor Financeiro
        </a>
        <nav>
          <a href="#produto">Produto</a>
          <a href="#integracoes">Integrações</a>
          <a href="#duvidas">Dúvidas</a>
        </nav>
        <Link to="/login" className="gf-action">
          Acessar plataforma <ArrowUpRight size={17} />
        </Link>
      </header>
      <main>
        <section className="gf-hero">
          <div className="gf-waves" aria-hidden="true">
            <svg
              aria-hidden="true"
              viewBox="0 0 1440 600"
              preserveAspectRatio="none"
            >
              {Array.from({ length: 64 }, (_, i) => (
                <path
                  key={String(i)}
                  d={`M-40 ${35 + i * 4} C240 ${35 + i * 7} 220 ${590 - i * 5} 680 ${395 + i * 2} S1120 ${-35 + i * 8} 1500 ${145 - i * 2}`}
                />
              ))}
            </svg>
          </div>
          <h1>
            Seu caixa hoje e nos
            <br />
            <em>próximos 90 dias.</em>
          </h1>
          <p>
            Conecte seu ERP, reúna contas a pagar e a receber e veja quando pode
            faltar ou sobrar dinheiro.
          </p>
          <a className="gf-action" href="#produto">
            Explorar projeção <ArrowRight size={18} />
          </a>
          <CashPreview />
        </section>
        <section id="integracoes" className="gf-section">
          <p>Integrações previstas com o seu ERP</p>
          <div className="gf-erp">
            <strong>SAP Business One</strong>
            <strong>TOTVS</strong>
            <strong>Omie</strong>
            <strong>Bling</strong>
          </div>
          <h2>Do lançamento à decisão.</h2>
          <div className="gf-grid">
            <article>
              <Layers />
              <h3>Digite uma vez</h3>Pedidos e notas vêm do ERP. Ao pagar ou
              receber, a baixa volta para ele.
            </article>
            <article>
              <Landmark />
              <h3>Confira os extratos</h3>Compare os movimentos do banco com os
              lançamentos e encontre divergências.
            </article>
            <article>
              <ChartNoAxesCombined />
              <h3>Acompanhe o orçamento</h3>Veja desvios por centro de custo e
              acompanhe o resultado na DRE sem fechar planilhas.
            </article>
          </div>
        </section>
        <section id="duvidas" className="gf-section">
          <h2>Dúvidas frequentes</h2>
          {questions.map(([question, answer]) => (
            <Collapsible className="gf-question" key={question}>
              <CollapsibleTrigger className="gf-question-trigger">
                {question}
                <Plus size={20} />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <p>{answer}</p>
              </CollapsibleContent>
            </Collapsible>
          ))}
        </section>
      </main>
      <footer>
        Gestor Financeiro<a href="#inicio">Voltar ao topo ↑</a>
      </footer>
    </div>
  );
}
