// A local BrasilAPI stand-in for the E2E: the server reaches it through
// BRASILAPI_URL=http://127.0.0.1:<port>. Fictitious data, like the prototype,
// picked by the branch digits, for any base (each account registers its own
// CNPJ: novoCnpj gives a fresh one):
//   ........ /0001-..  Alfa Comércio, active, small retail; partners Ana
//                      Martins, Bruno Lima and Beta Participações (a
//                      company), with the masked CPFs the Receita shows
//   ........ /0002-..  the same, "inapta", without a QSA
//   ........ /0003-..  a MEI
//   ........ /0004-..  Alfa without a QSA
//   11.222.333/....-..  lookup down (503)
//   anything else      not found (404)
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
  "0001": [200, alfa],
  "0002": [200, { ...alfa, descricao_situacao_cadastral: "INAPTA", qsa: [] }],
  "0003": [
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
  "0004": [200, { ...alfa, qsa: [] }],
};

const digito = (s: string) => {
  const r =
    [...s].reduce(
      (a, c, i) => a + Number(c) * (((s.length - i - 1) % 8) + 2),
      0,
    ) % 11;
  return r < 2 ? 0 : 11 - r;
};

/** A valid CNPJ with a random base and the branch that picks the variant. */
export function novoCnpj(filial: "0001" | "0002" | "0003" | "0004" | "0009") {
  const n = `${10_000_000 + Math.floor(Math.random() * 89_000_000)}${filial}`;
  const d1 = digito(n);
  return `${n}${d1}${digito(`${n}${d1}`)}`;
}

export const mascara = (c: string) =>
  c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

export function brasilApiMock(port: number, demora = 400) {
  const server = createServer((req, res) => {
    const cnpj = req.url?.match(/\/cnpj\/v1\/(\w+)/)?.[1] ?? "";
    const [status, body] = cnpj.startsWith("11222333")
      ? [503, { message: "indisponível" }]
      : (respostas[cnpj.slice(8, 12)] ?? [404, { message: "não achou" }]);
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
