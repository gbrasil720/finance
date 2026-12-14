// Natureza do rendimento of a payment with IRRF or CSRF withheld (EFD-Reinf
// R-4010 and R-4020, field natRend). Source: "Tabela Anexo I do MOR"
// (natureza x código de receita), Manual de Orientação do Usuário da
// EFD-Reinf 2.1.2.1,
// downloaded from gov.br/sped (efd-reinf/documento-tecnicos/versao-atual/
// tabelas/tabela-anexo-i-mor) on 2026-12-14; the NT 04/2026 codes (11009,
// 20011) are outside this subset.
//
// Only what a small company pays to a supplier, by hand, from contas a pagar:
// - PF (R-4010): 10002 (trabalho sem vínculo, DARF 0588) and the rents and
//   rights of the 13xxx series (aluguel, direito autoral/imagem: 3208/0588).
// - PJ (R-4020): 15001–15047 and 15099, the services of RIR/2018, arts. 714
//   to 720 (IRRF 1708, plus CSRF 5952 as "agregado"; cooperativas 3280,
//   factoring 5944).
// Left out: 10001/10003–10008 (payroll, eSocial), 11xxx (court decisions),
// 12xxx (capital income: banks and funds), 14xxx (prizes), 15048–15051
// (autopeças, international transport), 17xxx/18xxx (paid by public
// bodies), 19xxx (R-4040) and 20xxx (R-4080).
// A new table from the RFB means a new version here: keep the old codes so
// títulos already saved still resolve.

export const VERSAO_NATUREZAS = "Anexo I MOR 2.1.2.1 (tabelas de 15/01/2026)";

export type NaturezaRendimento = {
  codigo: string;
  nome: string;
  beneficiario: "pf" | "pj";
  /** IRRF código de receita, without the 2-digit variation of the table. */
  darf: string;
  /**
   * IRRF rate for a PJ, in hundredths of a percent: 1,5% (RIR/2018, art.
   * 714) or 1% for cleaning, upkeep, security and labour hire (art. 716).
   * PF has none: the progressive table applies.
   */
  aliquota?: number;
  /** CSRF (PIS/Cofins/CSLL, DARF 5952) is withheld together (Lei 10.833/2003, art. 30). */
  csrf?: boolean;
};

export const naturezasRendimento: NaturezaRendimento[] = [
  {
    codigo: "10002",
    nome: "Rendimento decorrente do trabalho sem vínculo empregatício",
    beneficiario: "pf",
    darf: "0588",
  },
  {
    codigo: "13002",
    nome: "Rendimentos de Locação ou Sublocação",
    beneficiario: "pf",
    darf: "3208",
  },
  {
    codigo: "13003",
    nome: "Rendimentos de Arrendamento ou Subarrendamento",
    beneficiario: "pf",
    darf: "3208",
  },
  {
    codigo: "13010",
    nome: "Rendimentos de Direito Autoral",
    beneficiario: "pf",
    darf: "0588",
  },
  {
    codigo: "13012",
    nome: "Rendimentos de Direito de Imagem",
    beneficiario: "pf",
    darf: "3208",
  },
  {
    codigo: "13098",
    nome: "Demais rendimentos de Royalties",
    beneficiario: "pf",
    darf: "3208",
  },
  {
    codigo: "13099",
    nome: "Demais rendimentos de Direito",
    beneficiario: "pf",
    darf: "3208",
  },
  {
    codigo: "15001",
    nome: "Importâncias pagas ou creditadas a cooperativas de trabalho relativas a serviços pessoais que lhes forem prestados por associados destas ou colocados à disposição",
    beneficiario: "pj",
    darf: "3280",
    aliquota: 150,
  },
  {
    codigo: "15002",
    nome: "Importâncias pagas ou creditadas a associações de profissionais ou assemelhadas, relativas a serviços pessoais que lhes forem prestados por associados destas ou colocados à disposição",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15003",
    nome: "Administração de bens ou negócios em geral, exceto consórcios ou fundos mútuos para aquisição de bens",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15004",
    nome: "Advocacia",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15005",
    nome: "Análise clínica laboratorial",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15006",
    nome: "Análises técnicas",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15007",
    nome: "Arquitetura",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15008",
    nome: "Assessoria e consultoria técnica, exceto serviço de assistência técnica prestado a terceiros e concernente a ramo de indústria ou comércio explorado pelo prestador do serviço",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15009",
    nome: "Assistência social",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15010",
    nome: "Auditoria",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15011",
    nome: "Avaliação e perícia",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15012",
    nome: "Biologia e biomedicina",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15013",
    nome: "Cálculo em geral",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15014",
    nome: "Consultoria",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15015",
    nome: "Contabilidade",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15016",
    nome: "Desenho técnico",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15017",
    nome: "Economia",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15018",
    nome: "Elaboração de projetos",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15019",
    nome: "Engenharia, exceto construção de estradas, pontes, prédios e obras assemelhadas",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15020",
    nome: "Ensino e treinamento",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15021",
    nome: "Estatística",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15022",
    nome: "Fisioterapia",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15023",
    nome: "Fonoaudiologia",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15024",
    nome: "Geologia",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15025",
    nome: "Leilão",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15026",
    nome: "Medicina, exceto aquela prestada por ambulatório, banco de sangue, casa de saúde, casa de recuperação ou repouso sob orientação médica, hospital e pronto-socorro",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15027",
    nome: "Nutricionismo e dietética",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15028",
    nome: "Odontologia",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15029",
    nome: "Organização de feiras de amostras, congressos, seminários, simpósios e congêneres",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15030",
    nome: "Pesquisa em geral",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15031",
    nome: "Planejamento",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15032",
    nome: "Programação",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15033",
    nome: "Prótese",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15034",
    nome: "Psicologia e psicanálise",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15035",
    nome: "Química",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15036",
    nome: "Radiologia e radioterapia",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15037",
    nome: "Relações públicas",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15038",
    nome: "Serviço de despachante",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15039",
    nome: "Terapêutica ocupacional",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15040",
    nome: "Tradução ou interpretação comercial",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15041",
    nome: "Urbanismo",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15042",
    nome: "Veterinária",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15043",
    nome: "Limpeza",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 100,
    csrf: true,
  },
  {
    codigo: "15044",
    nome: "Conservação/ Manutenção, exceto reformas e obras assemelhadas",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 100,
    csrf: true,
  },
  {
    codigo: "15045",
    nome: "Segurança/Vigilância/Transporte de valores",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 100,
    csrf: true,
  },
  {
    codigo: "15046",
    nome: "Locação de Mão de obra",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 100,
    csrf: true,
  },
  {
    codigo: "15047",
    nome: "Assessoria Creditícia, Mercadológica, Gestão de Crédito, Seleção e Riscos e Administração de Contas a Pagar e a Receber",
    beneficiario: "pj",
    darf: "5944",
    aliquota: 150,
    csrf: true,
  },
  {
    codigo: "15099",
    nome: "Demais Rendimentos de serviços técnicos, de assistência técnica, de assistência administrativa e semelhantes",
    beneficiario: "pj",
    darf: "1708",
    aliquota: 150,
    csrf: true,
  },
];

const porCodigo = new Map(naturezasRendimento.map((n) => [n.codigo, n]));
export const codigosNatureza = naturezasRendimento.map((n) => n.codigo) as [
  string,
  ...string[],
];
export const naturezaDe = (codigo: string | null | undefined) =>
  codigo ? porCodigo.get(codigo) : undefined;

/**
 * Used when the título has no natureza: 10002 (trabalho sem vínculo) to a PF
 * and 15099 (demais serviços técnicos e administrativos) to a PJ.
 */
export const NAT_REND_PF = "10002";
export const NAT_REND_PJ = "15099";

/**
 * Código de receita of the IRRF DARF: the natureza's, else the usual one for
 * the beneficiary (0588 trabalho sem vínculo to a PF, 1708 serviços to a PJ).
 */
export const darfIrrf = (codigo: string | null | undefined, pf: boolean) =>
  naturezaDe(codigo)?.darf ?? (pf ? "0588" : "1708");

/** Every IRRF código de receita a guide may carry, for reading it back. */
export const darfsIrrf = new Set([
  "0588",
  "1708",
  ...naturezasRendimento.map((n) => n.darf),
]);

/** Whether `codigo` fits what was withheld: IRRF, or CSRF from a PJ. */
export const levaNatureza = ({
  pf,
  irrf,
  csrf,
}: {
  pf: boolean;
  irrf: boolean;
  csrf: boolean;
}) => irrf || (csrf && !pf);

/**
 * Where the natureza does not match what was withheld: the beneficiary kind,
 * the IRRF rate of its código de receita, or CSRF on a code with none. A
 * warning, not a block: the accountant may know better.
 */
export function divergenciasNatureza(
  codigo: string,
  { pf, irrf, csrf }: { pf: boolean; irrf: number | null; csrf: boolean },
) {
  const n = naturezaDe(codigo);
  if (!n) return [`Natureza ${codigo} fora da tabela`];
  const avisos: string[] = [];
  if (n.beneficiario !== (pf ? "pf" : "pj"))
    avisos.push(
      `${n.codigo} é para pessoa ${n.beneficiario === "pf" ? "física" : "jurídica"}, mas o favorecido é pessoa ${pf ? "física" : "jurídica"}`,
    );
  else if (n.aliquota && irrf !== null && irrf !== n.aliquota)
    avisos.push(
      `${n.codigo} (DARF ${n.darf}) retém IRRF de ${(n.aliquota / 100).toFixed(2).replace(".", ",")}%, mas a alíquota aplicada foi ${(irrf / 100).toFixed(2).replace(".", ",")}%`,
    );
  if (csrf && !pf && n.beneficiario === "pj" && !n.csrf)
    avisos.push(`${n.codigo} não tem retenção de CSRF (PIS/Cofins/CSLL)`);
  return avisos;
}
