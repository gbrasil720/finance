// Step-by-step guides for connecting each ERP, written for a finance analyst
// (not a developer) from each vendor's official documentation (see `fontes`).
// `imagem` is a real screenshot of the ERP (sensitive values blurred), served
// from public/guias; a step without one shows text only.

export type ErpId = "omie" | "bling" | "totvs" | "sap";

export type CampoErp = {
  nome: string;
  rotulo: string;
  tipo?: "texto" | "senha" | "url";
  opcional?: boolean;
  exemplo?: string;
  ajuda: string;
};

export type ImagemPasso = {
  src: string;
  /** What the screenshot shows, for screen readers. */
  alt: string;
  legenda: string;
  /** Intrinsic size, so the page does not jump while it loads. */
  largura: number;
  altura: number;
};

export type GuiaErp = {
  erp: ErpId;
  nome: string;
  resumo: string;
  traz: string;
  devolve: string;
  permissao: string;
  /** Checked against the official docs only: shown as Beta, import-only at first. */
  beta?: boolean;
  passos: {
    escopos?: boolean;
    titulo: string;
    texto: string[];
    imagem?: ImagemPasso;
  }[];
  campos: CampoErp[];
  erros: { erro: string; solucao: string }[];
  fontes: { titulo: string; url: string }[];
};

export const guiasErp: GuiaErp[] = [
  {
    erp: "omie",
    nome: "Omie",
    resumo:
      "Conecta com duas chaves que o próprio Omie gera para a sua empresa: App Key e App Secret.",
    traz: "Clientes, fornecedores e contas a pagar e a receber com categorias e centros de custo (departamentos). Com o add-on Fiscal, também importa NF-e emitidas.",
    devolve:
      "Pagamentos e recebimentos registrados no Konto viram baixa no título do Omie.",
    permissao:
      "Só um administrador do Omie vê as chaves. Se você não é administrador lá, peça a quem é para fazer estes passos.",
    passos: [
      {
        titulo: "Entre no Omie como administrador",
        texto: [
          "Entre no Omie com um usuário administrador da empresa que vai conectar ao Konto.",
          "Se você tem acesso a mais de uma empresa, abra a que vai conectar.",
        ],
      },
      {
        titulo: "Abra o resumo do aplicativo",
        texto: [
          "Vá em Meus Aplicativos e clique na engrenagem do aplicativo da empresa.",
          "Clique em Resumo do App e depois em Exibir para mostrar as chaves.",
          "Outro caminho: menu Developer, opção Aplicativos.",
        ],
      },
      {
        titulo: "Copie as duas chaves",
        texto: [
          "Copie o valor de App Key e cole no campo App Key deste formulário.",
          "Copie o valor de App Secret e cole no campo App Secret.",
          "Trate o App Secret como uma senha: não envie por e-mail nem por mensagem.",
        ],
      },
      {
        titulo: "Consiga o código da conta corrente",
        texto: [
          "É a conta corrente do Omie em que as baixas feitas pelo Konto vão entrar, normalmente a do banco que você usa para pagar e receber.",
          "O campo pede o código interno dessa conta no Omie, não o número da conta no banco. Nem sempre ele aparece na tela de Contas Correntes.",
          "Se você não encontrar o código, peça a quem cuida das integrações do Omie na empresa, ou ao suporte do Omie: a API de Contas Correntes do Omie lista as contas com esse código.",
        ],
      },
      {
        titulo: "Conecte",
        texto: [
          "Clique em Conectar. O Konto faz uma consulta de teste no Omie antes de salvar.",
          "A primeira sincronização começa em até 1 minuto. Depois, ela roda sozinha a cada 6 horas, ou quando você clicar em Sincronizar agora.",
        ],
      },
    ],
    campos: [
      {
        nome: "appKey",
        rotulo: "App Key",
        exemplo: "1234567890123",
        ajuda: "Número que aparece como App Key no aplicativo da empresa.",
      },
      {
        nome: "appSecret",
        rotulo: "App Secret",
        tipo: "senha",
        ajuda:
          "Código longo que aparece como App Secret. Fica guardado criptografado.",
      },
      {
        nome: "contaCorrente",
        rotulo: "Código da conta corrente para baixas",
        exemplo: "1234567890",
        ajuda:
          "Código interno da conta corrente no Omie, só números (não é o número da conta no banco). As baixas feitas pelo Konto entram nessa conta.",
      },
    ],
    erros: [
      {
        erro: "O Omie recusou a App Key ou o App Secret",
        solucao:
          "Copie as duas chaves de novo, sem espaços no começo ou no fim. Se alguém gerou um novo App Secret no portal, o antigo deixa de valer: cole o novo.",
      },
      {
        erro: "O Omie limitou as consultas desta chave",
        solucao:
          "O Omie bloqueia por alguns minutos quando muitas consultas chegam juntas. Não precisa fazer nada: o Konto tenta de novo em 30 minutos.",
      },
      {
        erro: "Um título não foi importado",
        solucao:
          "O motivo aparece em Último erro. O caso mais comum é conta com valor zero ou sem vencimento no Omie: corrija lá e sincronize de novo.",
      },
    ],
    fontes: [
      {
        titulo: "Omie: obtendo a chave de acesso para integrações de API",
        url: "https://ajuda.omie.com.br/pt-BR/articles/499061-obtendo-a-chave-de-acesso-para-integracoes-de-api",
      },
      {
        titulo: "Omie: API de contas a pagar",
        url: "https://app.omie.com.br/api/v1/financas/contapagar/",
      },
      {
        titulo: "Omie: API de contas a receber",
        url: "https://app.omie.com.br/api/v1/financas/contareceber/",
      },
    ],
  },
  {
    erp: "bling",
    nome: "Bling",
    resumo:
      "O Bling usa autorização (OAuth). Você cria um aplicativo particular no seu Bling, cola aqui o Client Id e o Client Secret e autoriza o Konto.",
    traz: "Contatos e contas a pagar e a receber com categorias e histórico. Com o add-on Fiscal, também importa NF-e emitidas e de entrada.",
    devolve:
      "Pagamentos e recebimentos registrados no Konto viram baixa no Bling, no portador que você informar.",
    permissao:
      "Use um usuário administrador do Bling: só ele cria aplicativos na Área do Integrador.",
    passos: [
      {
        titulo: "Crie um aplicativo no seu Bling",
        texto: [
          "No Bling, abra a Central de Extensões e clique em Área do Integrador.",
          "Clique em Criar aplicativo, no canto superior direito.",
        ],
        imagem: {
          src: "/guias/bling/1-criar-aplicativo.webp",
          alt: "Área do Integrador do Bling com o botão Criar aplicativo destacado no canto superior direito.",
          legenda: "Área do Integrador: botão Criar aplicativo.",
          largura: 1100,
          altura: 383,
        },
      },
      {
        titulo: "Escolha API e uso Privado",
        texto: [
          "Em Tipo do aplicativo, deixe API selecionado.",
          "Em Selecione o uso do aplicativo, escolha Privado: o aplicativo só acessa a sua conta do Bling.",
        ],
        imagem: {
          src: "/guias/bling/2-tipo-privado.webp",
          alt: "Tela Tipo do aplicativo do Bling com a opção API marcada e a opção Privado destacada.",
          legenda: "Tipo API, uso Privado.",
          largura: 1100,
          altura: 739,
        },
      },
      {
        titulo: "Cole o link de redirecionamento",
        texto: [
          "Em Dados básicos, preencha nome e descrição como quiser (por exemplo, Konto).",
          "No campo Link de redirecionamento, cole exatamente o endereço mostrado neste formulário, logo acima de Credenciais (botão Copiar). É para esse endereço que o Bling devolve você depois de autorizar.",
        ],
        imagem: {
          src: "/guias/bling/3-link-redirecionamento.webp",
          alt: "Formulário de dados básicos do aplicativo no Bling com o campo Link de redirecionamento destacado.",
          legenda: "Campo Link de redirecionamento.",
          largura: 1100,
          altura: 254,
        },
      },
      {
        escopos: true,
        titulo: "Marque as permissões (escopos)",
        texto: [
          "Em Escopos, marque Clientes e Fornecedores, Contas a Pagar e Contas a Receber.",
          "Marque Categorias Receitas e Despesas para trazer a categoria de cada conta.",
          "Marque Notas Fiscais: uma NF-e emitida pelo Bling com o CNPJ da empresa confirma a empresa no Konto.",
          "Se você tem o add-on Fiscal, marque também Notas de Entrada para importar NF-e emitidas e de entrada.",
          "Abra Contas a Pagar e Contas a Receber e marque também Baixar Contas a Pagar e Baixar Contas a Receber: é assim que o Konto devolve as baixas.",
          "Marque Borderôs e, dentro dele, Exclusão de Borderô: assim o Konto desfaz no Bling uma baixa estornada aqui. Sem ela, o Konto avisa e você estorna no Bling.",
          "Clique em Adicionar e salve o aplicativo. Se mudar as permissões depois, o Bling cancela a autorização: volte aqui e clique em Autorizar de novo.",
        ],
        imagem: {
          src: "/guias/bling/4-escopos.webp",
          alt: "Janela Selecione os escopos do Bling com Clientes e Fornecedores e Contas a Pagar marcados, incluindo Baixar Contas a Pagar.",
          legenda: "Escopos marcados: cadastros, contas e baixas.",
          largura: 1100,
          altura: 1060,
        },
      },
      {
        titulo: "Copie o Client Id e o Client Secret",
        texto: [
          "Depois de salvar, abra o aplicativo e vá até Informações do app.",
          "Copie o Client ID e o Client Secret (ícone de copiar ao lado de cada um) e cole nos campos Client Id e Client Secret deste formulário.",
          "Trate o Client Secret como uma senha: não envie por e-mail nem por mensagem.",
        ],
        imagem: {
          src: "/guias/bling/5-client-id-secret.webp",
          alt: "Seção Informações do app no Bling com os campos Client ID e Client Secret destacados, valores borrados.",
          legenda: "Client ID e Client Secret (valores borrados).",
          largura: 1100,
          altura: 561,
        },
      },
      {
        titulo: "Autorize o Konto",
        texto: [
          "Clique em Conectar e depois em Autorizar no Bling. Você vai para a tela do Bling: entre com o seu usuário, confira as permissões listadas e clique em Autorizar.",
          "O Bling devolve você para o Konto com a conexão ativa. O Konto renova a autorização sozinho enquanto sincroniza.",
        ],
        imagem: {
          src: "/guias/bling/6-autorizar.webp",
          alt: "Tela de autorização do Bling pedindo acesso do aplicativo à conta, com a lista de permissões e o botão Autorizar destacado.",
          legenda: "Tela de autorização do Bling.",
          largura: 952,
          altura: 1306,
        },
      },
    ],
    campos: [
      {
        nome: "clientId",
        rotulo: "Client Id",
        ajuda: "Na aba Informações do app do seu aplicativo no Bling.",
      },
      {
        nome: "clientSecret",
        rotulo: "Client Secret",
        tipo: "senha",
        ajuda: "Na mesma aba. Fica guardado criptografado.",
      },
      {
        nome: "portadorId",
        rotulo: "ID do portador para baixas",
        opcional: true,
        ajuda:
          "O número da conta financeira (portador) do Bling onde as baixas entram. Em branco, a conta fica baixada no Bling sem lançamento em Caixas e bancos.",
      },
    ],
    erros: [
      {
        erro: "O Bling recusou a autorização",
        solucao:
          "Confira Client Id e Client Secret. O código que o Bling envia vale só 30 segundos: se demorou, clique em Autorizar de novo.",
      },
      {
        erro: "O Bling mostra erro de redirecionamento",
        solucao:
          "O Link de redirecionamento do aplicativo precisa ser idêntico ao mostrado aqui, sem barra a mais no fim.",
      },
      {
        erro: "O Bling recusou o acesso (HTTP 403)",
        solucao:
          "Adicione o escopo indicado no aplicativo do Bling e salve. A mudança cancela a autorização. Volte ao Konto e clique em Autorizar de novo.",
      },
      {
        erro: "Limite de requisições do Bling atingido",
        solucao:
          "O Bling aceita 3 consultas por segundo por conta. Se outro sistema usa a mesma conta, o limite é dividido. O Konto tenta de novo em 30 minutos.",
      },
    ],
    fontes: [
      {
        titulo: "Bling: aplicativos e autorização OAuth",
        url: "https://developer.bling.com.br/aplicativos",
      },
      {
        titulo: "Bling: limites da API",
        url: "https://developer.bling.com.br/limites",
      },
      {
        titulo: "Bling: referência da API v3",
        url: "https://developer.bling.com.br/referencia",
      },
    ],
  },
  {
    erp: "totvs",
    beta: true,
    nome: "TOTVS Protheus",
    resumo:
      "O Konto lê o Protheus pela API REST do seu próprio servidor, com um usuário do Protheus.",
    traz: "Clientes (SA1), fornecedores (SA2), títulos a receber (SE1) e a pagar (SE2). Adiantamentos (RA/PA) ficam de fora.",
    devolve:
      "Ainda não. O Protheus não tem um serviço REST padrão para baixa de títulos; as baixas continuam sendo feitas no Protheus.",
    permissao:
      "Um usuário do Protheus com acesso de leitura ao módulo Financeiro (SIGAFIN). Peça à TI um usuário só para a integração.",
    passos: [
      {
        titulo: "Peça à TI o endereço da API REST",
        texto: [
          "O servidor REST do Protheus precisa estar ligado e acessível pela internet, com HTTPS e certificado válido.",
          "O endereço costuma terminar em /rest, por exemplo https://erp.suaempresa.com.br:8181/rest.",
          "Endereços internos (10.x, 192.168.x, localhost) não funcionam: o Konto roda na nuvem e bloqueia esses endereços por segurança.",
        ],
      },
      {
        titulo: "Crie um usuário para a integração",
        texto: [
          "Peça à TI um usuário do Protheus com acesso ao Financeiro, que consiga consultar clientes, fornecedores e títulos.",
          "Um usuário próprio facilita saber o que foi feito pela integração e trocar a senha sem afetar ninguém.",
        ],
      },
      {
        titulo: "Preencha e conecte",
        texto: [
          "Preencha endereço, usuário e senha neste formulário e clique em Conectar. O Konto faz uma consulta de teste antes de salvar.",
        ],
      },
    ],
    campos: [
      {
        nome: "url",
        rotulo: "Endereço da API REST",
        tipo: "url",
        exemplo: "https://erp.suaempresa.com.br:8181/rest",
        ajuda:
          "Endereço https do servidor REST do Protheus, informado pela TI.",
      },
      {
        nome: "usuario",
        rotulo: "Usuário do Protheus",
        ajuda: "Usuário criado para a integração.",
      },
      {
        nome: "senha",
        rotulo: "Senha",
        tipo: "senha",
        ajuda: "Fica guardada criptografada.",
      },
    ],
    erros: [
      {
        erro: "Use o endereço https público do servidor",
        solucao:
          "O endereço precisa começar com https:// e ser acessível pela internet. Endereço interno da rede da empresa não funciona.",
      },
      {
        erro: "O Protheus recusou as credenciais (HTTP 401)",
        solucao:
          "Usuário ou senha errados, ou o usuário está bloqueado no Protheus.",
      },
      {
        erro: "O Protheus não encontrou o recurso (HTTP 404)",
        solucao:
          "O endereço está sem o /rest no fim, ou a versão do Protheus não tem a API do Financeiro (/api/gfin/v1/Tables). Fale com a TI ou com o suporte TOTVS.",
      },
      {
        erro: "Tempo esgotado ou falha de certificado",
        solucao:
          "O servidor não respondeu pela internet ou o certificado HTTPS não é válido. A TI precisa liberar a porta no firewall e instalar um certificado reconhecido.",
      },
    ],
    fontes: [
      {
        titulo: "TDN: API do Financeiro (Tables SE1, SE2, SA1, SA2)",
        url: "https://tdn.totvs.com/x/38pbJg",
      },
      {
        titulo: "TDN: REST no Protheus",
        url: "https://tdn.totvs.com/x/1aJWF",
      },
    ],
  },
  {
    erp: "sap",
    beta: true,
    nome: "SAP Business One",
    resumo:
      "O Konto conversa com o Service Layer do seu SAP Business One, com o mesmo login que você usa no SAP.",
    traz: "Parceiros de negócio (clientes e fornecedores), notas fiscais de saída e de entrada em aberto.",
    devolve:
      "Se você informar a conta contábil do banco, pagamentos e recebimentos do Konto viram Contas a receber e Contas a pagar (pagamentos efetuados) no SAP.",
    permissao:
      "Um usuário do SAP Business One com licença e autorização para Parceiros de negócio, Notas fiscais e Contas a receber/pagar.",
    passos: [
      {
        titulo: "Peça à TI o endereço do Service Layer",
        texto: [
          "O endereço costuma ser https://servidor:50000/b1s/v1.",
          "Ele precisa ser acessível pela internet, com certificado HTTPS válido. O certificado autoassinado que vem na instalação não é aceito.",
          "Endereços internos (10.x, 192.168.x, localhost) não funcionam: o Konto roda na nuvem.",
        ],
      },
      {
        titulo: "Anote o banco da empresa (CompanyDB)",
        texto: [
          "É o nome do banco de dados da empresa, o mesmo que aparece na tela de escolha de empresa ao entrar no SAP Business One.",
        ],
      },
      {
        titulo: "Use um usuário próprio para a integração",
        texto: [
          "Peça à TI um usuário do SAP Business One para o Konto. Os dados são os mesmos da tela de login do SAP: banco, usuário e senha.",
        ],
      },
      {
        titulo: "Para devolver baixas, informe a conta do banco",
        texto: [
          "Preencha o código da conta contábil do banco onde as transferências entram e saem (a mesma usada em pagamentos por transferência).",
          "Deixe em branco se as baixas continuarem sendo feitas no SAP.",
        ],
      },
    ],
    campos: [
      {
        nome: "url",
        rotulo: "Endereço do Service Layer",
        tipo: "url",
        exemplo: "https://sap.suaempresa.com.br:50000/b1s/v1",
        ajuda: "Endereço https do Service Layer, informado pela TI.",
      },
      {
        nome: "companyDb",
        rotulo: "Banco da empresa (CompanyDB)",
        exemplo: "SBO_SUAEMPRESA",
        ajuda: "Nome do banco de dados da empresa no SAP Business One.",
      },
      {
        nome: "usuario",
        rotulo: "Usuário do SAP",
        ajuda: "Código do usuário, como no login do SAP.",
      },
      {
        nome: "senha",
        rotulo: "Senha",
        tipo: "senha",
        ajuda: "Fica guardada criptografada.",
      },
      {
        nome: "contaBaixa",
        rotulo: "Conta contábil do banco para baixas",
        opcional: true,
        ajuda:
          "Código da conta contábil das transferências bancárias. Em branco, os pagamentos feitos no Konto não voltam ao SAP.",
      },
    ],
    erros: [
      {
        erro: "O SAP Business One recusou o login",
        solucao:
          'Confira o banco da empresa (CompanyDB), o usuário e a senha. A mensagem do SAP aparece junto: "Fail to get DB Credentials" costuma ser banco errado.',
      },
      {
        erro: "Use o endereço https público do servidor",
        solucao:
          "O endereço precisa começar com https:// e ser acessível pela internet. Endereço interno da rede não funciona.",
      },
      {
        erro: "Tempo esgotado ou falha de certificado",
        solucao:
          "O Service Layer não respondeu pela internet ou usa o certificado autoassinado da instalação. A TI precisa liberar a porta e instalar um certificado válido.",
      },
      {
        erro: "Baixa não enviada",
        solucao:
          "Confira se a conta contábil do banco existe no SAP e se o usuário pode criar pagamentos. O motivo aparece em Último erro.",
      },
    ],
    fontes: [
      {
        titulo: "SAP Learning: login e logout no Service Layer",
        url: "https://learning.sap.com/courses/leveraging-the-sap-business-one-service-layer/logging-in-and-logging-out-using-service-layer-api",
      },
      {
        titulo: "SAP Business One Service Layer: referência da API",
        url: "https://help.sap.com/doc/056f69366b5345a386bb8149f1700c19/10.0/en-US/Service%20Layer%20API%20Reference.html",
      },
    ],
  },
];

export function avisosErp(erp: ErpId, mensagem?: string | null) {
  const escopos = new Set<string>();
  const outros = [];
  for (const aviso of mensagem?.split(" · ") ?? []) {
    const nome =
      erp === "bling" && aviso.match(/adicione o escopo "([^"]+)"/i)?.[1];
    if (nome) escopos.add(nome);
    else outros.push(aviso);
  }
  return { escopos: [...escopos], erro: outros.join(" · ") };
}
