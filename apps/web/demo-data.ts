export function demoResponse(
  url: string,
  input?: { contaId?: string; situacao?: string },
) {
  const org = {
    id: "demo",
    name: "Alfa Comércio",
    slug: "alfa",
    cnpj: "11222333000181",
    regimeTributario: "simples",
    uf: "SP",
  };
  const date = (n: number) =>
    new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const accounts = [
    "Itaú Empresas",
    "Banco do Brasil",
    "Reserva financeira",
  ].map((nome, i) => ({
    id: `11111111-1111-4111-8111-11111111111${i}`,
    nome,
    tipo: i === 2 ? "investimento" : "corrente",
    ativo: true,
    saldo: [8452000, 3600000, 6400000][i],
  }));
  const categories = [
    "Venda de produtos",
    "Impostos sobre vendas",
    "Mercadorias",
    "Despesas operacionais",
  ].map((nome, i) => ({
    id: String(i + 1),
    codigo: `${i + 1}.01`,
    nome,
    ativo: true,
  }));
  const budget = (factor: number) =>
    categories.slice(2).flatMap((c, i) =>
      Array.from({ length: 12 }, (_, j) => ({
        contaId: c.id,
        mes: j + 1,
        valor: Math.round((i ? 1520000 : 4250000) * factor * (1 + j / 60)),
      })),
    );
  const days = Array.from({ length: 61 }, (_, i) => ({
    data: date(i - 30),
    entradasRealizadas: i < 30 && i % 3 === 0 ? 870000 : 0,
    saidasRealizadas: i < 30 && i % 5 === 1 ? 650000 : 0,
    entradasPrevistas: i >= 30 && i % 4 === 0 ? 1360000 : 0,
    saidasPrevistas: i >= 30 && i % 5 === 1 ? 980000 : 0,
  }));

  const user = {
    id: "demo",
    name: "Marina Alves",
    email: "marina@example.com",
    emailVerified: true,
  };
  const member = {
    id: "demo",
    role: "admin",
    organizationId: org.id,
    userId: user.id,
    user,
    createdAt: new Date(),
  };
  const auth: Record<string, unknown> = {
    "get-session": {
      session: { id: "demo", userId: user.id, activeOrganizationId: org.id },
      user,
    },
    "organization/list": [org],
    "organization/get-active-member": member,
    "organization/get-active-member-role": { role: member.role },
    "organization/list-members": { members: [member], total: 1 },
    "organization/list-invitations": [],
    "sign-out": { success: true },
  };
  if (url.startsWith("/api/auth/")) return auth[url.slice(10)];
  const path = url.slice(5);
  const account = accounts.find((a) => a.id === input?.contaId) ?? accounts[0];
  const receive = path === "receber/listar";
  const data: Record<string, unknown> = {
    "tesouraria/extrato": {
      conta: account,
      saldoAnterior: account.saldo,
      saldoFinal: account.saldo,
      movimentos: [],
    },
    "integracao/chaves/listar": [],
    "integracao/webhooks/listar": [],
    "integracao/log": [],
    "empresa/auditoria": [],
    "receber/carteira": [],
    "receber/retencoes": [],
    "pagar/config/obter": { limiteAprovacao: null },
    "assinatura/status": {
      status: "ativa",
      nome: "Demonstração",
      plano: "demo",
      planos: [],
      uso: { usuarios: 1, contas: 3 },
      limites: {},
      fiscal: { ativo: true, ate: null, preco: 0 },
      ate: null,
      recursos: ["fiscal", "api", "google", "orcamento", "dre", "conciliacao"],
    },
    "tesouraria/conta/listar": accounts,
    "cadastros/pessoa/listar": [
      "Casa Lima",
      "Distribuidora Sul",
      "Mercado Norte",
    ].map((nome, i) => ({
      id: String(i),
      nome,
      ativo: true,
      cliente: i !== 1,
      fornecedor: i === 1,
      documento: null,
      email: [
        "contato@lima.example",
        "vendas@sul.example",
        "financeiro@norte.example",
      ][i],
    })),
    "conciliacao/pendentes": {
      linhas: [],
      movimentos: [],
      conciliadas: 37,
      ignoradas: 2,
    },
    "conciliacao/historico": (input?.situacao === "ignoradas"
      ? ["Tarifa duplicada", "Estorno de teste"]
      : ["Pix Casa Lima", "Boleto Distribuidora Sul", "TED Mercado Norte"]
    ).map((descricao, i) => ({
      id: String(i),
      data: date(-i - 1),
      descricao,
      valor: [420000, -985000, 830000][i],
      ignoradoEm: input?.situacao === "ignoradas" ? date(-i) : null,
      movimento: descricao,
      movimentoData: date(-i - 1),
    })),
    "fiscal/listar": ["Distribuidora Sul", "Casa Lima", "Mercado Norte"].map(
      (nome, i) => ({
        id: String(i),
        lado: i ? "saida" : "entrada",
        numero: 1049 - i,
        emissao: date(-i),
        total: [985000, 420000, 830000][i],
        emitenteNome: nome,
        destinatarioNome: nome,
      }),
    ),
    "fluxo/caixa": {
      saldoInicial: 13652000,
      saldoAtual: 18452000,
      hoje: date(0),
      dias: days,
      atrasados: { receber: 420000, pagar: 125000 },
    },
    "cadastros/conta/listar": categories,
    "cadastros/centroCusto/listar": [
      { id: "1", nome: "Comercial", ativo: true },
    ],
    "orcamento/listar": {
      contas: categories.slice(2),
      orcado: budget(1),
      realizado: budget(0.91),
    },
    "relatorios/competencia": categories.flatMap((c, i) =>
      [0, 1].map((j) => ({
        mes: new Date(new Date().getFullYear(), new Date().getMonth() - j, 10)
          .toISOString()
          .slice(0, 7),
        contaId: c.id,
        centroCustoId: "1",
        valor: Math.round(
          [12800000, -960000, -5240000, -2180000][i] * (j ? 0.9 : 1),
        ),
      })),
    ),
  };
  if (receive || path === "pagar/listar")
    data[path] = (
      receive
        ? ["Pedido 1048", "Venda por atacado", "Pedido 1092", "Pedido 1120"]
        : [
            "Frete de mercadorias",
            "Aluguel da loja",
            "Compra de estoque",
            "Serviços contábeis",
          ]
    ).map((descricao, i) => ({
      descricao,
      id: String(i),
      pessoa: (receive
        ? ["Casa Lima", "Mercado Norte", "Grupo Serra", "Loja Horizonte"]
        : [
            "Transportes Silva",
            "Imobiliária Central",
            "Distribuidora Sul",
            "Contábil Reis",
          ])[i],
      valor: (receive
        ? [420000, 830000, 1240000, 570000]
        : [125000, 460000, 985000, 145000])[i],
      vencimento: date([-2, 0, 2, 5][i]),
      status: [
        "vencida",
        "hoje",
        "a_vencer",
        receive ? "a_vencer" : "aprovacao",
      ][i],
      parcelas: 1,
      retencoes: [],
    }));

  return Object.hasOwn(data, path) ? { json: data[path] } : undefined;
}
