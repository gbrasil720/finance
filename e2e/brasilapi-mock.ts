// A local BrasilAPI stand-in for the E2E: the server reaches it through
// BRASILAPI_URL=http://127.0.0.1:<port>. Fictitious data, like the prototype:
//   12.345.678/0001-95  Alfa Comércio, active, small retail; partners Ana
//                       Martins (CPF 000.123.456-01), Bruno Lima
//                       (000.654.321-93) and Beta Participações (a company)
//   12.345.678/0002-76  the same, "inapta", without a QSA
//   12.345.678/0003-57  a MEI
//   12.345.678/0004-38  Alfa without a QSA
//   12.345.678/1xxx-xx  Alfa again, any branch from 1000: a fresh CNPJ per
//                       run, so its partners' daily check cap is its own
//   11.222.333/0001-81  lookup down (503)
//   anything else       not found (404)
// Run alone: node e2e/brasilapi-mock.ts 3194 [delay ms]
import { createServer } from "node:http";

const alfa = {
  razao_social: "ALFA COMERCIO LTDA",
  nome_fantasia: "ALFA COMERCIO",
  opcao_pelo_simples: true,
  opcao_pelo_mei: false,
  cnae_fiscal: 4712100,
  cnae_fiscal_descricao:
    "Comércio varejista de mercadorias em geral, com predominância de produtos alimentícios - minimercados, mercearias e armazéns",
  porte: "EMPRESA DE PEQUENO PORTE",
  descricao_tipo_de_logradouro: "RUA",
  logradouro: "DAS VELAS",
  numero: "42",
  bairro: "CENTRO",
  municipio: "SANTOS",
  uf: "SP",
  cep: "11010000",
  codigo_municipio_ibge: 3548500,
  data_inicio_atividade: "2018-03-12",
  descricao_situacao_cadastral: "ATIVA",
  // Only the six public CPF digits, as the Receita publishes them.
  qsa: [
    {
      identificador_de_socio: 2,
      nome_socio: "ANA MARTINS",
      qualificacao_socio: "Sócio-Administrador",
      cnpj_cpf_do_socio: "***123456**",
    },
    {
      identificador_de_socio: 2,
      nome_socio: "BRUNO LIMA",
      qualificacao_socio: "Sócio",
      cnpj_cpf_do_socio: "***654321**",
    },
    {
      identificador_de_socio: 1,
      nome_socio: "BETA PARTICIPACOES LTDA",
      qualificacao_socio: "Sócio",
      cnpj_cpf_do_socio: "11222333000181",
    },
  ],
};
const respostas: Record<string, [number, unknown]> = {
  "12345678000195": [200, alfa],
  "12345678000276": [
    200,
    { ...alfa, descricao_situacao_cadastral: "INAPTA", qsa: [] },
  ],
  "12345678000357": [
    200,
    {
      ...alfa,
      razao_social: "ANA MARTINS 12345678000",
      nome_fantasia: "",
      opcao_pelo_mei: true,
      porte: "MICRO EMPRESA",
      qsa: [],
    },
  ],
  "12345678000438": [200, { ...alfa, qsa: [] }],
  "11222333000181": [503, { message: "indisponível" }],
};

export function brasilApiMock(port: number, demora = 400) {
  const server = createServer((req, res) => {
    const cnpj = req.url?.match(/\/cnpj\/v1\/(\w+)/)?.[1] ?? "";
    const [status, body] =
      respostas[cnpj] ??
      (/^123456781\d{5}$/.test(cnpj)
        ? respostas["12345678000195"]
        : [404, { message: "não achou" }]);
    setTimeout(() => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    }, demora);
  });
  return new Promise<typeof server>((ok) =>
    server.listen(port, "127.0.0.1", () => ok(server)),
  );
}

if (process.argv[1]?.endsWith("brasilapi-mock.ts")) {
  const port = Number(process.argv[2] ?? 3194);
  await brasilApiMock(port, Number(process.argv[3] ?? 400));
  console.log(`BrasilAPI mock on ${port}`);
}
