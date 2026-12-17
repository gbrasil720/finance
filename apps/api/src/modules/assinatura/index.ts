import {
  addonFiscal,
  type PlanoId,
  planoIds,
  planos,
} from "@gestor-financeiro/auth/planos";
import { db } from "@gestor-financeiro/db";
import { assinatura } from "@gestor-financeiro/db/schema/abacatepay";
import { organization } from "@gestor-financeiro/db/schema/auth";
import { contaFinanceira } from "@gestor-financeiro/db/schema/tesouraria";
import {
  cancelarFiscal,
  checkoutAssinatura,
  portalCliente,
  produtoFiscal,
  produtos,
} from "@gestor-financeiro/payments/lib/abacatepay";
import { ORPCError } from "@orpc/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { can, orgProcedure } from "../../index";

const gerenciar = can({ plano: ["gerenciar"] });

/** The paying customer: the company, by its CNPJ (see confirmarPorPix). */
async function cliente(context: {
  organizationId: string;
  session: { user: { email: string } };
  empresa: { cnpj: string };
}) {
  const [o] = await db
    .select({ nome: organization.name })
    .from(organization)
    .where(eq(organization.id, context.organizationId));
  return {
    email: context.session.user.email,
    nome: o?.nome ?? "",
    cnpj: context.empresa.cnpj || null,
  };
}
const limite = (n: number) => (Number.isFinite(n) ? n : null);

/** Plans on sale (a product is configured), with limits; null = unlimited. */
const catalogo = () =>
  planoIds
    .filter((id) => produtos[id])
    .map((id) => ({
      id,
      ...planos[id],
      usuarios: limite(planos[id].usuarios),
      contas: limite(planos[id].contas),
    }));

export const assinaturaModule = {
  /** Current plan, usage against its limits, and the plans on sale. */
  status: orgProcedure.handler(async ({ context }) => {
    const p = context.plano;
    const [row] = await context.tx.select().from(assinatura);
    return {
      plano: p.plano,
      nome: p.nome,
      status: p.status,
      ate: p.ate,
      bloqueada: p.bloqueada,
      recursos: p.recursos,
      limites: { usuarios: limite(p.usuarios), contas: limite(p.contas) },
      uso: {
        // Members plus pending invitations, as the invite limit counts them.
        usuarios:
          (
            await context.tx.execute<{ n: number }>(
              sql`select assentos_usados() as n`,
            )
          ).rows[0]?.n ?? 0,
        contas: await context.tx.$count(
          contaFinanceira,
          eq(contaFinanceira.ativo, true),
        ),
      },
      portal: !!row?.abacatepayClienteId && !!row.abacatepayCheckoutId,
      planos: catalogo(),
      // Add-on: on sale with a product; contracted only on top of a paid plan.
      fiscal: {
        ...addonFiscal,
        ativo: !!row?.fiscal,
        ate: row?.fiscalAte ?? null,
        aVenda: !!produtoFiscal,
      },
    };
  }),

  /** Hosted checkout for a plan; the webhook activates it once paid. */
  assinar: gerenciar
    .input(z.object({ plano: z.enum(planoIds as [PlanoId, ...PlanoId[]]) }))
    .handler(async ({ context, input }) => {
      const produto = produtos[input.plano];
      if (!produto) {
        throw new ORPCError("BAD_REQUEST", { message: "Plano indisponível" });
      }
      const p = context.plano;
      if (p.plano === input.plano && p.status === "ativa") {
        throw new ORPCError("BAD_REQUEST", {
          message: "A empresa já está neste plano",
        });
      }
      const url = await checkoutAssinatura(
        context.organizationId,
        input.plano,
        produto,
        await cliente(context),
      ).catch(() => {
        throw new ORPCError("BAD_GATEWAY", {
          message:
            "A AbacatePay não respondeu: não foi possível abrir o pagamento. Tente de novo em instantes.",
        });
      });
      return { url };
    }),

  /** Hosted checkout for the fiscal add-on; the webhook turns it on. */
  assinarFiscal: gerenciar.handler(async ({ context }) => {
    if (!produtoFiscal) {
      throw new ORPCError("BAD_REQUEST", { message: "Add-on indisponível" });
    }
    const [row] = await context.tx.select().from(assinatura);
    if (!row || context.plano.bloqueada) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Assine um plano antes de contratar o add-on",
      });
    }
    if (row.fiscal) {
      throw new ORPCError("BAD_REQUEST", {
        message: "O add-on fiscal já está ativo",
      });
    }
    const url = await checkoutAssinatura(
      context.organizationId,
      "fiscal",
      produtoFiscal,
      await cliente(context),
    ).catch(() => {
      throw new ORPCError("BAD_GATEWAY", {
        message:
          "A AbacatePay não respondeu: não foi possível abrir o pagamento. Tente de novo em instantes.",
      });
    });
    return { url };
  }),

  /** Stops the add-on's charges; it stays on until the paid month ends. */
  cancelarFiscal: gerenciar.handler(async ({ context }) => {
    const ok = await cancelarFiscal(context.organizationId).catch(() => {
      throw new ORPCError("BAD_GATEWAY", {
        message:
          "A AbacatePay não respondeu: não foi possível cancelar o add-on. Tente de novo em instantes.",
      });
    });
    if (!ok) {
      throw new ORPCError("BAD_REQUEST", {
        message: "O add-on fiscal não está ativo",
      });
    }
  }),

  /** AbacatePay customer portal: payments, card and cancellation. */
  portal: gerenciar.handler(async ({ context }) => {
    const [row] = await context.tx.select().from(assinatura);
    if (!row?.abacatepayClienteId || !row.abacatepayCheckoutId) {
      throw new ORPCError("NOT_FOUND", { message: "Nenhuma assinatura" });
    }
    const url = await portalCliente(
      row.abacatepayClienteId,
      row.abacatepayCheckoutId,
    ).catch(() => {
      throw new ORPCError("BAD_GATEWAY", {
        message:
          "A AbacatePay não respondeu: não foi possível abrir o portal. Tente de novo em instantes.",
      });
    });
    return { url };
  }),
};
