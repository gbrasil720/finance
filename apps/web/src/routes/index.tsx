import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@gestor-financeiro/ui/components/accordion";
import { buttonVariants } from "@gestor-financeiro/ui/components/button";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUpRight } from "lucide-react";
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
    "A proposta é manter vendas, compras e estoque no seu ERP. Estão previstas integrações com SAP Business One, TOTVS, Omie e Bling para trazer títulos e registrar baixas.",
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
function Home() {
  return (
    <div className="home" id="inicio">
      <header className="mast">
        <Brand />
        <nav>
          <a href="#simular">Simulador</a>
          <a href="#guia">Guia de caixa</a>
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
              Veja quanto dinheiro sua empresa terá nos próximos 90 dias e
              descubra quando é melhor pagar, cobrar ou investir.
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
          </div>
          <figure>
            <img
              src="/fjord.webp"
              alt="Veleiro entre as montanhas de um fiorde sob o sol alaranjado"
              width="1536"
              height="1024"
            />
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
              Escolha um prazo e adie um recebimento de R$ 40 mil do dia 15 para
              o dia 45. Compare o saldo no primeiro mês e veja quando ele se
              recupera.
            </p>
          </div>
          <CashPreview />
        </section>
        <section className="spread" id="guia">
          <div>
            <span className="kicker">02 &nbsp; Guia de caixa</span>
            <h2>Antes de assumir uma despesa</h2>
          </div>
          <div>
            {[
              [
                "Confira o saldo disponível",
                "Some os saldos das contas bancárias e desconte os valores bloqueados. Deixe o limite de crédito fora da conta.",
              ],
              [
                "Organize os vencimentos",
                "Distribua folha, impostos e fornecedores pelas datas de pagamento. Para cada venda, use a data provável de recebimento.",
              ],
              [
                "Procure o menor saldo",
                "Com R$ 50 mil hoje, uma folha de R$ 35 mil amanhã e uma entrada de R$ 20 mil na sexta, o saldo cai para R$ 15 mil antes de voltar a R$ 35 mil. Uma compra de R$ 18 mil pode esperar até sexta.",
              ],
            ].map(([title, body]) => (
              <article key={title}>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="spread" id="duvidas">
          <div>
            <span className="kicker">03 &nbsp; Dúvidas</span>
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
      <footer className="mast">
        <Brand />
        <a href="#inicio">Voltar ao topo ↑</a>
      </footer>
    </div>
  );
}
