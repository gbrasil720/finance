CREATE TYPE "public"."tipo_conta" AS ENUM('corrente', 'poupanca', 'caixa', 'cartao', 'investimento');--> statement-breakpoint
CREATE TABLE "conta_financeira" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"nome" text NOT NULL,
	"tipo" "tipo_conta" NOT NULL,
	"banco" text,
	"agencia" text,
	"numero" text,
	"saldo_inicial" bigint DEFAULT 0 NOT NULL,
	"data_saldo_inicial" date NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conta_financeira_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "conta_financeira_org_nome_uq" UNIQUE("organization_id","nome")
);
--> statement-breakpoint
ALTER TABLE "conta_financeira" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "movimento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"conta_id" uuid NOT NULL,
	"data" date NOT NULL,
	"valor" bigint NOT NULL,
	"descricao" text NOT NULL,
	"transferencia_id" uuid,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "movimento_valor_nao_zero" CHECK ("movimento"."valor" <> 0)
);
--> statement-breakpoint
ALTER TABLE "movimento" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conta_financeira" ADD CONSTRAINT "conta_financeira_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimento" ADD CONSTRAINT "movimento_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimento" ADD CONSTRAINT "movimento_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimento" ADD CONSTRAINT "movimento_conta_fk" FOREIGN KEY ("organization_id","conta_id") REFERENCES "public"."conta_financeira"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "movimento_conta_data_idx" ON "movimento" USING btree ("conta_id","data");--> statement-breakpoint
CREATE INDEX "movimento_transferencia_idx" ON "movimento" USING btree ("transferencia_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "conta_financeira" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "movimento" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));