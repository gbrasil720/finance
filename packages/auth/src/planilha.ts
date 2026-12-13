// Rows for the Google Sheets export: a monthly DRE tab and a flat "Dados" tab
// that Looker Studio reads as a data source. Amounts go out in reais.
import { dre, grupoDre, linhasDre } from "./dre";

export type Total = {
  contaId: string | null;
  centroCustoId: string | null;
  mes: string; // YYYY-MM
  valor: number; // signed centavos
};
type Celula = string | number;

/** Sheet ids we set on creation, so the Looker link can point at "Dados". */
export const ABA_DRE = 1;
export const ABA_DADOS = 2;

export function meses(de: string, ate: string) {
  const lista: string[] = [];
  let [a, m] = de.split("-").map(Number) as [number, number];
  for (let i = 0; i < 36 && `${a}-${String(m).padStart(2, "0")}` <= ate; i++) {
    lista.push(`${a}-${String(m).padStart(2, "0")}`);
    [a, m] = m === 12 ? [a + 1, 1] : [a, m + 1];
  }
  return lista;
}

export function planilha(
  totais: Total[],
  contas: Map<string, { codigo: string; nome: string }>,
  centros: Map<string, string>,
  de: string,
  ate: string,
) {
  const conta = (id: string | null) => (id ? contas.get(id) : undefined);
  const periodo = meses(de, ate);
  const porMes = periodo.map((m) =>
    dre(
      totais
        .filter((t) => t.mes === m)
        .map((t) => ({
          codigo: conta(t.contaId)?.codigo ?? "",
          valor: t.valor,
        })),
    ),
  );
  const dreAba: Celula[][] = [
    ["DRE gerencial", ...periodo],
    ...linhasDre.map(([linha, rotulo]) => [
      rotulo,
      ...porMes.map((d) => d[linha] / 100),
    ]),
  ];
  const dados: Celula[][] = [
    ["Mês", "Código", "Conta", "Grupo DRE", "Centro de custo", "Valor"],
    ...totais.map((t) => {
      const c = conta(t.contaId);
      return [
        `${t.mes}-01`,
        c?.codigo ?? "",
        c?.nome ?? "Sem conta",
        (c && grupoDre(c.codigo)) ?? "Fora da DRE",
        (t.centroCustoId && centros.get(t.centroCustoId)) || "Sem centro",
        t.valor / 100,
      ];
    }),
  ];
  return { dre: dreAba, dados };
}

/**
 * Looker Studio (now Data Studio) Linking API: a blank report bound to the
 * "Dados" tab. A blank report has one data source and no alias, so the
 * parameters are ds.* (ds.ds0.* fails with "not a valid data source alias").
 */
export function linkLooker(spreadsheetId: string, nome: string) {
  const q = new URLSearchParams({
    "r.reportName": nome,
    "ds.connector": "googleSheets",
    "ds.spreadsheetId": spreadsheetId,
    "ds.worksheetId": String(ABA_DADOS),
    "ds.hasHeader": "true",
    "ds.datasourceName": `${nome} · Dados`,
  });
  return `https://datastudio.google.com/reporting/create?${q}`;
}

/** Rolling window the synced spreadsheet covers: 24 months up to `mes`. */
export function janela(mes: string) {
  const [a, m] = mes.split("-").map(Number) as [number, number];
  const inicio = a * 12 + m - 1 - 23;
  const de = `${Math.floor(inicio / 12)}-${String((inicio % 12) + 1).padStart(2, "0")}`;
  return { de, ate: mes };
}

const REAIS = {
  numberFormat: { type: "CURRENCY", pattern: '"R$" #,##0.00' },
};

/** Sheets batchUpdate requests: R$ on amounts, frozen header rows. */
export function formatos() {
  const moeda = (sheetId: number, coluna?: number) => ({
    repeatCell: {
      range: {
        sheetId,
        startRowIndex: 1,
        startColumnIndex: coluna ?? 1,
        ...(coluna === undefined ? {} : { endColumnIndex: coluna + 1 }),
      },
      cell: { userEnteredFormat: REAIS },
      fields: "userEnteredFormat.numberFormat",
    },
  });
  const congelar = (sheetId: number) => ({
    updateSheetProperties: {
      properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
      fields: "gridProperties.frozenRowCount",
    },
  });
  // Dados column F (index 5) holds the amount.
  return [
    moeda(ABA_DRE),
    moeda(ABA_DADOS, 5),
    congelar(ABA_DRE),
    congelar(ABA_DADOS),
  ];
}
