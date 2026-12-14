// SAP Business One Service Layer (OData): POST /Login with CompanyDB,
// UserName and Password opens a session (cookie B1SESSION, ~30 min). Lists
// page through odata.nextLink; Prefer: odata.maxpagesize sets the page.
// Payments go back as IncomingPayments (Invoices) and VendorPayments
// (PurchaseInvoices). Docs: SAP Business One Service Layer API reference
// (https://help.sap.com/doc/056f69366b5345a386bb8149f1700c19/10.0/en-US/Service%20Layer%20API%20Reference.html)
// and "Working with SAP Business One Service Layer" (login, paging).
import {
  type Adaptador,
  type Baixa,
  type BaixaEnviada,
  centavos,
  chave,
  dia,
  ErroErp,
  type Http,
  type Importacao,
  idNoErp,
  ler,
  MAX_PAGINAS,
  semBarra,
  type TituloErp,
  vazio,
} from "./tipos";

export type CredSap = {
  url: string;
  companyDb: string;
  usuario: string;
  senha: string;
  // G/L account the bank transfers hit (TransferAccount); empty = no baixas.
  contaBaixa?: string;
};

type Doc = {
  DocEntry: number;
  DocNum?: number;
  CardCode?: string;
  CardName?: string;
  DocDate?: string;
  DocDueDate?: string;
  DocTotal?: number;
  NumAtCard?: string;
  Comments?: string;
};

const erroSap = (b: Record<string, unknown>) =>
  (b.error as { message?: { value?: string } } | undefined)?.message?.value;

export function sap(c: CredSap, http: Http): Adaptador {
  const base = semBarra(c.url);
  let cookie = "";

  async function login() {
    const r = await http(`${base}/Login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        CompanyDB: c.companyDb,
        UserName: c.usuario,
        Password: c.senha,
      }),
    });
    if (r.status >= 400 && r.status < 500 && r.status !== 429) {
      let msg: string | undefined;
      try {
        msg = erroSap(JSON.parse(r.texto));
      } catch {}
      throw new ErroErp(
        `O SAP Business One recusou o login${msg ? `: ${msg.slice(0, 200)}` : ""}. Confira banco da empresa (CompanyDB), usuário e senha.`,
      );
    }
    const s = ler<{ SessionId: string }>(r, "SAP Business One", erroSap);
    // ROUTEID pins the session to one node behind the load balancer.
    const rota = r.cookies.find((k) => k.startsWith("ROUTEID="))?.split(";")[0];
    cookie = [`B1SESSION=${s.SessionId}`, rota].filter(Boolean).join("; ");
  }

  async function pedido<T>(caminho: string, metodo = "GET", body?: object) {
    if (!cookie) await login();
    for (let tentativa = 0; ; tentativa++) {
      // nextLink is relative; an absolute one must stay on the same server
      // (it would carry the session cookie).
      if (/^https?:/i.test(caminho) && !caminho.startsWith(`${base}/`)) {
        throw new ErroErp(
          "O SAP Business One indicou outro servidor na paginação",
        );
      }
      const r = await http(
        /^https?:/i.test(caminho) ? caminho : `${base}/${caminho}`,
        {
          method: metodo,
          headers: {
            Cookie: cookie,
            Prefer: "odata.maxpagesize=100",
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        },
      );
      // Session expired mid-sync: log in again once.
      if (r.status === 401 && tentativa === 0) {
        await login();
        continue;
      }
      return ler<T>(r, "SAP Business One", erroSap);
    }
  }

  async function listar<T>(nome: string, caminho: string, truncados: string[]) {
    const todos: T[] = [];
    let proximo: string | undefined = caminho;
    for (let p = 0; proximo; p++) {
      if (p >= MAX_PAGINAS) {
        truncados.push(nome);
        break;
      }
      const r: {
        value?: T[];
        "odata.nextLink"?: string;
        "@odata.nextLink"?: string;
      } = await pedido(proximo);
      todos.push(...(r.value ?? []));
      proximo = r["odata.nextLink"] ?? r["@odata.nextLink"];
    }
    return todos;
  }

  const pagamentos = (pagar: boolean) =>
    pagar ? "VendorPayments" : "IncomingPayments";
  const remark = (b: Baixa) => `Konto ${b.codigo}`;

  /** The payment a send left in SAP, by our code in Remarks. */
  async function procurar(b: Baixa) {
    const r = await pedido<{ value?: { DocEntry: number }[] }>(
      `${pagamentos(b.natureza === "pagar")}?$select=DocEntry&$filter=${encodeURIComponent(`Remarks eq '${remark(b)}' and Cancelled eq 'tNO'`)}`,
    );
    // `{}` or no list: not an answer that the payment is absent.
    if (!Array.isArray(r?.value)) vazio(null, "SAP Business One");
    const achado = r?.value?.[0]?.DocEntry;
    return achado ? String(achado) : null;
  }

  const campos =
    "$select=DocEntry,DocNum,CardCode,CardName,DocDate,DocDueDate,DocTotal,NumAtCard,Comments";
  // ponytail: only open documents; one cancelled in SAP after import stays
  // open in Konto until cancelled by hand.
  const abertos = `$filter=${encodeURIComponent("DocumentStatus eq 'bost_Open' and Cancelled eq 'tNO'")}`;

  const titulo =
    (natureza: "pagar" | "receber") =>
    (d: Doc): TituloErp => ({
      externoId: `sap:${natureza === "pagar" ? "pinv" : "inv"}:${chave(d.DocEntry)}`,
      natureza,
      descricao: (
        d.Comments?.trim() ||
        `${natureza === "pagar" ? "Nota de entrada" : "Nota de saída"} ${d.DocNum ?? d.DocEntry}${d.CardName ? ` · ${d.CardName}` : ""}`
      ).slice(0, 200),
      valor: centavos(d.DocTotal),
      vencimento: dia(d.DocDueDate),
      competencia: dia(d.DocDate) || undefined,
      pessoa: d.CardCode ? `sap:${chave(d.CardCode)}` : undefined,
      documento: d.NumAtCard || String(d.DocNum ?? "") || undefined,
      situacao: "aberto",
    });

  return {
    async testar() {
      await login();
      return "Conectado ao SAP Business One";
    },

    async importar(): Promise<Importacao> {
      const truncados: string[] = [];
      const parceiros = await listar<{
        CardCode: string;
        CardName?: string;
        CardType?: string;
        FederalTaxID?: string;
        EmailAddress?: string;
        Phone1?: string;
        Valid?: string;
      }>(
        "parceiros",
        `BusinessPartners?$select=CardCode,CardName,CardType,FederalTaxID,EmailAddress,Phone1,Valid&$filter=${encodeURIComponent("CardType ne 'cLid'")}`,
        truncados,
      );
      const vendas = await listar<Doc>(
        "notas de saída",
        `Invoices?${campos}&${abertos}`,
        truncados,
      );
      const compras = await listar<Doc>(
        "notas de entrada",
        `PurchaseInvoices?${campos}&${abertos}`,
        truncados,
      );
      return {
        pessoas: parceiros
          .filter((p) => p.Valid !== "tNO")
          .map((p) => ({
            externoId: `sap:${chave(p.CardCode)}`,
            nome: (p.CardName ?? p.CardCode).trim(),
            // ponytail: Brazilian localisation keeps CNPJ/CPF in the fiscal
            // ids (BPFiscalTaxIDCollection); FederalTaxID is often empty.
            documento: p.FederalTaxID || undefined,
            email: p.EmailAddress || undefined,
            telefone: p.Phone1 || undefined,
            cliente: p.CardType === "cCustomer",
            fornecedor: p.CardType === "cSupplier",
          })),
        titulos: [
          ...compras.map(titulo("pagar")),
          ...vendas.map(titulo("receber")),
        ],
        truncados,
      };
    },

    baixar: c.contaBaixa
      ? async (b: Baixa) => {
          const pagar = b.natureza === "pagar";
          const docEntry = Number(
            idNoErp(
              b,
              "sap",
              { pagar: "pinv", receber: "inv" },
              { numero: true },
            ),
          );
          const doc = await pedido<{ CardCode: string }>(
            `${pagar ? "PurchaseInvoices" : "Invoices"}(${docEntry})?$select=CardCode`,
          );
          const r = await pedido<{ DocEntry?: number }>(
            pagamentos(pagar),
            "POST",
            {
              CardCode: doc.CardCode,
              DocDate: b.data,
              TransferAccount: c.contaBaixa,
              TransferDate: b.data,
              TransferSum: b.valor / 100,
              // Our code: lets a send without answer be found later.
              Remarks: remark(b),
              PaymentInvoices: [
                {
                  DocEntry: docEntry,
                  SumApplied: b.valor / 100,
                  InvoiceType: pagar ? "it_PurchaseInvoice" : "it_Invoice",
                },
              ],
            },
          );
          vazio(r, "SAP Business One");
          return { baixaId: r?.DocEntry ? String(r.DocEntry) : null };
        }
      : undefined,

    procurar,

    async estornar(b: BaixaEnviada) {
      const id = b.baixaId ?? (await procurar(b));
      // Sent and accepted, but not found now: undone by hand, or never
      // stored under our code. Not confirmed: the reversal asks for a check.
      if (!id) {
        throw new ErroErp(
          "Não achei esta baixa no SAP para estornar: confira no SAP e estorne lá se ela existir.",
        );
      }
      await pedido(
        `${pagamentos(b.natureza === "pagar")}(${id})/Cancel`,
        "POST",
      );
    },
  };
}
