import { isValidDocumento, normalizeCnpj } from "@gestor-financeiro/auth/cnpj";
import {
  centroCusto,
  conta,
  formaPagamento,
  pessoa,
} from "@gestor-financeiro/db/schema/cadastros";
import { recordAudit } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import {
  and,
  asc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import { can, orgProcedure } from "../../index";
import { formasPadrao, modeloPlano, setores } from "./modelos";

// Leitura: qualquer membro. Escrita: admin e financeiro.
const editar = can({ cadastro: ["editar"] });

type Ctx = {
  tx: Parameters<typeof recordAudit>[0];
  organizationId: string;
  session: { user: { id: string } };
};

function log(
  c: Ctx,
  action: string,
  entity: string,
  entityId: string,
  data?: unknown,
) {
  return recordAudit(c.tx, {
    organizationId: c.organizationId,
    userId: c.session.user.id,
    action,
    entity,
    entityId,
    data,
  });
}

/** Unique-index violations become a readable CONFLICT. */
async function unico<T>(query: Promise<T>, message: string) {
  try {
    return await query;
  } catch (e) {
    const code =
      (e as { code?: string; cause?: { code?: string } }).cause?.code ??
      (e as { code?: string }).code;
    if (code === "23505") throw new ORPCError("CONFLICT", { message });
    throw e;
  }
}

function achou<T>(row: T | undefined) {
  if (!row)
    throw new ORPCError("NOT_FOUND", { message: "Cadastro não encontrado" });
  return row;
}

const nome = z.string().trim().min(1, "Informe o nome").max(200);
const vazio = (v: unknown) =>
  typeof v === "string" && !v.trim() ? undefined : v;

const pessoaInput = z
  .object({
    nome,
    documento: z.preprocess(
      vazio,
      z
        .string()
        .max(32)
        .transform(normalizeCnpj)
        .refine(isValidDocumento, "CPF ou CNPJ inválido")
        .optional(),
    ),
    cliente: z.boolean().default(false),
    fornecedor: z.boolean().default(false),
    email: z.preprocess(vazio, z.email("E-mail inválido").max(200).optional()),
    telefone: z.preprocess(vazio, z.string().trim().max(40).optional()),
  })
  .refine(
    (p) => p.cliente || p.fornecedor,
    "Marque cliente, fornecedor ou ambos",
  );

const documentoDuplicado = "Já existe um cadastro com este CPF/CNPJ";

const pessoaModule = {
  listar: orgProcedure
    .input(
      z.object({
        busca: z.string().max(100).optional(),
        papel: z.enum(["cliente", "fornecedor"]).optional(),
        incluirInativos: z.boolean().default(false),
      }),
    )
    .handler(({ context, input }) => {
      const where: SQL[] = [];
      if (!input.incluirInativos) where.push(eq(pessoa.ativo, true));
      if (input.papel) where.push(eq(pessoa[input.papel], true));
      if (input.busca?.trim()) {
        const termo = `%${input.busca.trim().replace(/[%_\\]/g, "\\$&")}%`;
        const digitos = normalizeCnpj(input.busca);
        where.push(
          or(
            ilike(pessoa.nome, termo),
            ilike(pessoa.email, termo),
            digitos ? ilike(pessoa.documento, `%${digitos}%`) : undefined,
          ) as SQL,
        );
      }
      // ponytail: fixed cap; paginate when a company passes 500 cadastros.
      return context.tx
        .select()
        .from(pessoa)
        .where(and(...where))
        .orderBy(asc(pessoa.nome))
        .limit(500);
    }),

  criar: editar.input(pessoaInput).handler(async ({ context, input }) => {
    const [row] = await unico(
      context.tx
        .insert(pessoa)
        .values({ ...input, organizationId: context.organizationId })
        .returning(),
      documentoDuplicado,
    );
    const criada = achou(row);
    await log(context, "criar", "pessoa", criada.id, { nome: criada.nome });
    return criada;
  }),

  atualizar: editar
    .input(
      z.object({
        id: z.uuid(),
        dados: z.union([pessoaInput, z.object({ ativo: z.boolean() })]),
      }),
    )
    .handler(async ({ context, input }) => {
      const [row] = await unico(
        context.tx
          .update(pessoa)
          .set(input.dados)
          .where(eq(pessoa.id, input.id))
          .returning(),
        documentoDuplicado,
      );
      const atual = achou(row);
      await log(context, "atualizar", "pessoa", atual.id, input.dados);
      return atual;
    }),

  /** Import from a spreadsheet: invalid or duplicate rows are reported, not fatal. */
  importar: editar
    .input(
      z.object({
        linhas: z.array(z.record(z.string(), z.unknown())).min(1).max(1000),
      }),
    )
    .handler(async ({ context, input }) => {
      const erros: { linha: number; motivo: string }[] = [];
      const validas = input.linhas.flatMap((linha, i) => {
        const r = pessoaInput.safeParse(linha);
        if (r.success)
          return [{ ...r.data, organizationId: context.organizationId }];
        erros.push({
          linha: i + 1,
          motivo: r.error.issues[0]?.message ?? "Inválida",
        });
        return [];
      });
      // Without CPF/CNPJ the name is the only key: skip names already
      // registered without a document, and repeats inside the file.
      const semDoc = (nome: string) => nome.trim().toLowerCase();
      const nomes = validas
        .filter((p) => !p.documento)
        .map((p) => semDoc(p.nome));
      const vistos = new Set(
        nomes.length
          ? (
              await context.tx
                .select({ nome: sql<string>`lower(trim(${pessoa.nome}))` })
                .from(pessoa)
                .where(
                  and(
                    isNull(pessoa.documento),
                    inArray(sql`lower(trim(${pessoa.nome}))`, nomes),
                  ),
                )
            ).map((r) => r.nome)
          : [],
      );
      const novas = validas.filter((p) => {
        if (p.documento) return true;
        const chave = semDoc(p.nome);
        if (vistos.has(chave)) return false;
        vistos.add(chave);
        return true;
      });
      const inseridas = novas.length
        ? await context.tx
            .insert(pessoa)
            .values(novas)
            .onConflictDoNothing({
              target: [pessoa.organizationId, pessoa.documento],
              where: sql`${pessoa.documento} is not null`,
            })
            .returning({ id: pessoa.id })
        : [];
      const duplicadas = validas.length - inseridas.length;
      if (inseridas.length) {
        await log(context, "importar", "pessoa", context.organizationId, {
          importadas: inseridas.length,
        });
      }
      return { importadas: inseridas.length, duplicadas, erros };
    }),
};

const codigo = z
  .string()
  .trim()
  .regex(
    /^\d{1,3}(\.\d{1,3})*$/,
    "Use números separados por ponto, ex. 4.1.02",
  );

const contaModule = {
  listar: orgProcedure
    .input(z.object({ incluirInativos: z.boolean().default(false) }))
    .handler(({ context, input }) =>
      context.tx
        .select()
        .from(conta)
        .where(input.incluirInativos ? undefined : eq(conta.ativo, true))
        .orderBy(sql`string_to_array(${conta.codigo}, '.')::int[]`),
    ),

  criar: editar
    .input(z.object({ codigo, nome }))
    .handler(async ({ context, input }) => {
      const pai = input.codigo.split(".").slice(0, -1).join(".");
      if (pai) {
        const [existe] = await context.tx
          .select({ id: conta.id })
          .from(conta)
          .where(eq(conta.codigo, pai));
        if (!existe) {
          throw new ORPCError("BAD_REQUEST", {
            message: `Crie antes a conta ${pai}`,
          });
        }
      }
      const [row] = await unico(
        context.tx
          .insert(conta)
          .values({ ...input, organizationId: context.organizationId })
          .returning(),
        `Já existe uma conta com o código ${input.codigo}`,
      );
      const criada = achou(row);
      await log(context, "criar", "conta", criada.id, input);
      return criada;
    }),

  // Código is fixed after creation: it anchors children and DRE lines.
  atualizar: editar
    .input(
      z.object({
        id: z.uuid(),
        nome: nome.optional(),
        ativo: z.boolean().optional(),
      }),
    )
    .handler(async ({ context, input: { id, ...dados } }) => {
      const [row] = await context.tx
        .update(conta)
        .set(dados)
        .where(eq(conta.id, id))
        .returning();
      const atual = achou(row);
      await log(context, "atualizar", "conta", id, dados);
      return atual;
    }),

  /** Seeds an empty company with a sector template plus default formas de pagamento. */
  aplicarModelo: editar
    .input(z.object({ setor: z.enum(setores) }))
    .handler(async ({ context, input }) => {
      const [existe] = await context.tx
        .select({ id: conta.id })
        .from(conta)
        .limit(1);
      if (existe) {
        throw new ORPCError("CONFLICT", {
          message: "O plano de contas já foi iniciado",
        });
      }
      const organizationId = context.organizationId;
      const contas = modeloPlano(input.setor).map(([codigo, nome]) => ({
        organizationId,
        codigo,
        nome,
      }));
      await context.tx.insert(conta).values(contas);
      await context.tx
        .insert(formaPagamento)
        .values(formasPadrao.map((nome) => ({ organizationId, nome })))
        .onConflictDoNothing();
      await log(context, "aplicar-modelo", "conta", organizationId, {
        setor: input.setor,
      });
      return { contas: contas.length };
    }),
};

/** Centros de custo and formas de pagamento: just a name and ativo. */
function simples(
  table: typeof centroCusto | typeof formaPagamento,
  entity: string,
  duplicado: string,
) {
  return {
    listar: orgProcedure
      .input(z.object({ incluirInativos: z.boolean().default(false) }))
      .handler(({ context, input }) =>
        context.tx
          .select()
          .from(table)
          .where(input.incluirInativos ? undefined : eq(table.ativo, true))
          .orderBy(asc(table.nome)),
      ),
    criar: editar
      .input(z.object({ nome }))
      .handler(async ({ context, input }) => {
        const [row] = await unico(
          context.tx
            .insert(table)
            .values({ ...input, organizationId: context.organizationId })
            .returning(),
          duplicado,
        );
        const criado = achou(row);
        await log(context, "criar", entity, criado.id, input);
        return criado;
      }),
    atualizar: editar
      .input(
        z.object({
          id: z.uuid(),
          nome: nome.optional(),
          ativo: z.boolean().optional(),
        }),
      )
      .handler(async ({ context, input: { id, ...dados } }) => {
        const [row] = await unico(
          context.tx
            .update(table)
            .set(dados)
            .where(eq(table.id, id))
            .returning(),
          duplicado,
        );
        const atual = achou(row);
        await log(context, "atualizar", entity, id, dados);
        return atual;
      }),
  };
}

export const cadastrosModule = {
  pessoa: pessoaModule,
  conta: contaModule,
  centroCusto: simples(
    centroCusto,
    "centro-custo",
    "Já existe um centro de custo com este nome",
  ),
  formaPagamento: simples(
    formaPagamento,
    "forma-pagamento",
    "Já existe uma forma de pagamento com este nome",
  ),
};
