// Planos de contas por setor. O primeiro nível define a linha da DRE.
type Conta = [codigo: string, nome: string];

const comum: Conta[] = [
  ["1", "Receitas"],
  ["2", "Deduções da receita"],
  ["2.1", "Impostos sobre vendas"],
  ["2.2", "Devoluções e cancelamentos"],
  ["3", "Custos"],
  ["4", "Despesas operacionais"],
  ["4.1", "Pessoal"],
  ["4.1.01", "Salários"],
  ["4.1.02", "Encargos sociais"],
  ["4.1.03", "Benefícios"],
  ["4.1.04", "Pró-labore"],
  ["4.2", "Administrativas"],
  ["4.2.01", "Aluguel e condomínio"],
  ["4.2.02", "Energia, água e internet"],
  ["4.2.03", "Contabilidade"],
  ["4.2.04", "Sistemas e softwares"],
  ["4.2.05", "Material de escritório"],
  ["4.3", "Comerciais"],
  ["4.3.01", "Marketing e publicidade"],
  ["4.3.02", "Comissões"],
  ["5", "Resultado financeiro"],
  ["5.1", "Receitas financeiras"],
  ["5.1.01", "Rendimentos de aplicações"],
  ["5.2", "Despesas financeiras"],
  ["5.2.01", "Tarifas bancárias"],
  ["5.2.02", "Juros e multas"],
  ["5.2.03", "Taxas de cartão"],
  ["6", "Impostos sobre o lucro"],
  ["6.1", "IRPJ"],
  ["6.2", "CSLL"],
];

const setor: Record<string, Conta[]> = {
  comercio: [
    ["1.1", "Venda de mercadorias"],
    ["1.2", "Outras receitas operacionais"],
    ["3.1", "Custo das mercadorias vendidas (CMV)"],
    ["3.2", "Fretes sobre compras"],
    ["4.3.03", "Fretes sobre vendas"],
  ],
  servicos: [
    ["1.1", "Prestação de serviços"],
    ["1.2", "Outras receitas operacionais"],
    ["3.1", "Custo dos serviços prestados"],
    ["3.2", "Serviços de terceiros"],
  ],
  industria: [
    ["1.1", "Venda de produtos"],
    ["1.2", "Outras receitas operacionais"],
    ["3.1", "Matéria-prima"],
    ["3.2", "Mão de obra direta"],
    ["3.3", "Custos indiretos de fabricação"],
    ["4.3.03", "Fretes sobre vendas"],
  ],
};

export const setores = ["comercio", "servicos", "industria"] as const;

export function modeloPlano(s: (typeof setores)[number]) {
  const contas = [...comum, ...(setor[s] ?? [])];
  return contas.sort(([a], [b]) =>
    a.localeCompare(b, "pt-BR", { numeric: true }),
  );
}

export const formasPadrao = [
  "Pix",
  "Boleto",
  "Transferência",
  "Cartão de crédito",
  "Cartão de débito",
  "Dinheiro",
];
