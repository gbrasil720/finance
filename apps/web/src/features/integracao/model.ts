export function apiBase(server: string) {
  return `${server.replace(/\/+$/, "")}/api/v1`;
}

const operations: Record<string, string> = {
  webhook: "Webhook",
  pessoa: "Pessoa",
  titulo: "Título",
  cancelar: "Cancelamento",
};
const erpNomes: Record<string, string> = {
  omie: "Omie",
  bling: "Bling",
  totvs: "Protheus",
  sap: "SAP Business One",
};
// ERP connector lines: erp:<erp> (sync), erp:<erp>:baixa (payment sent
// back) and erp:<erp>:estorno (payment undone in the ERP).
export function operationLabel(op: string) {
  const [tipo, erp, acao] = op.split(":");
  if (tipo === "erp" && erp) {
    const nome = erpNomes[erp] ?? erp;
    if (acao === "baixa") return `Baixa enviada ao ${nome}`;
    if (acao === "estorno") return `Estorno de baixa no ${nome}`;
    return `Sincronização ${nome}`;
  }
  return operations[op] ?? "Outra operação";
}

/**
 * Bling's return names the company it connected: the admin may have
 * switched companies while authorizing. Only companies the user belongs
 * to are named (the return URL can be forged).
 */
export function blingAutorizado(
  empresa: string | undefined,
  ativa: string | undefined,
  empresas: { id: string; name: string }[],
) {
  const outra =
    empresa && empresa !== ativa
      ? empresas.find((e) => e.id === empresa)
      : undefined;
  return outra
    ? `Bling autorizado na empresa ${outra.name}. Troque para ela para ver a conexão.`
    : "Bling autorizado.";
}
