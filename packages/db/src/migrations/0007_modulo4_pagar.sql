CREATE TYPE "public"."natureza_titulo" AS ENUM('pagar', 'receber');--> statement-breakpoint
CREATE TABLE "config_financeira" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"limite_aprovacao" bigint
);
--> statement-breakpoint
ALTER TABLE "config_financeira" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "titulo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"natureza" "natureza_titulo" NOT NULL,
	"descricao" text NOT NULL,
	"pessoa_id" uuid,
	"valor" bigint NOT NULL,
	"vencimento" date NOT NULL,
	"competencia" date,
	"conta_id" uuid,
	"centro_custo_id" uuid,
	"conta_financeira_id" uuid,
	"documento" text,
	"observacao" text,
	"grupo_id" uuid,
	"parcela" integer DEFAULT 1 NOT NULL,
	"parcelas" integer DEFAULT 1 NOT NULL,
	"requer_aprovacao" boolean DEFAULT false NOT NULL,
	"aprovado_em" timestamp with time zone,
	"aprovado_por" text,
	"pago_em" date,
	"movimento_id" uuid,
	"cancelado_em" timestamp with time zone,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "titulo_valor_positivo" CHECK ("titulo"."valor" > 0),
	CONSTRAINT "titulo_parcela_valida" CHECK ("titulo"."parcela" between 1 and "titulo"."parcelas"),
	CONSTRAINT "titulo_pago_tem_movimento" CHECK (("titulo"."pago_em" is null) = ("titulo"."movimento_id" is null))
);
--> statement-breakpoint
ALTER TABLE "titulo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "config_financeira" ADD CONSTRAINT "config_financeira_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "centro_custo" ADD CONSTRAINT "centro_custo_org_id_uq" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "conta" ADD CONSTRAINT "conta_org_id_uq" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "pessoa" ADD CONSTRAINT "pessoa_org_id_uq" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "movimento" ADD CONSTRAINT "movimento_org_id_uq" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "titulo" ADD CONSTRAINT "titulo_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "titulo" ADD CONSTRAINT "titulo_aprovado_por_user_id_fk" FOREIGN KEY ("aprovado_por") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "titulo" ADD CONSTRAINT "titulo_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "titulo" ADD CONSTRAINT "titulo_pessoa_fk" FOREIGN KEY ("organization_id","pessoa_id") REFERENCES "public"."pessoa"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "titulo" ADD CONSTRAINT "titulo_conta_fk" FOREIGN KEY ("organization_id","conta_id") REFERENCES "public"."conta"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "titulo" ADD CONSTRAINT "titulo_centro_custo_fk" FOREIGN KEY ("organization_id","centro_custo_id") REFERENCES "public"."centro_custo"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "titulo" ADD CONSTRAINT "titulo_conta_financeira_fk" FOREIGN KEY ("organization_id","conta_financeira_id") REFERENCES "public"."conta_financeira"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "titulo" ADD CONSTRAINT "titulo_movimento_fk" FOREIGN KEY ("organization_id","movimento_id") REFERENCES "public"."movimento"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "titulo_org_natureza_vencimento_idx" ON "titulo" USING btree ("organization_id","natureza","vencimento");--> statement-breakpoint
CREATE INDEX "titulo_grupo_idx" ON "titulo" USING btree ("grupo_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "config_financeira" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "titulo" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));