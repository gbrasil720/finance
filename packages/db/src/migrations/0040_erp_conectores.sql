CREATE TABLE "erp_baixa" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"erp" text NOT NULL,
	"titulo_id" uuid NOT NULL,
	"conta" text DEFAULT '' NOT NULL,
	"pago_em" date NOT NULL,
	"valor" bigint NOT NULL,
	"codigo" text NOT NULL,
	"status" text NOT NULL,
	"externo_id" text,
	"tentativas" integer DEFAULT 0 NOT NULL,
	"erro" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "erp_baixa_status" CHECK ("erp_baixa"."status" in ('enviando', 'enviada', 'falhou', 'incerta', 'estornada', 'estorno_manual'))
);
--> statement-breakpoint
ALTER TABLE "erp_baixa" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "erp_conexao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"erp" text NOT NULL,
	"status" text NOT NULL,
	"credenciais" text NOT NULL,
	"final" text NOT NULL,
	"oauth_estado" text,
	"oauth_expira_em" timestamp with time zone,
	"versao" integer DEFAULT 0 NOT NULL,
	"baixas_ligadas" boolean DEFAULT true NOT NULL,
	"cursor_baixas" text,
	"proxima_em" timestamp with time zone DEFAULT now() NOT NULL,
	"em_execucao" timestamp with time zone,
	"ultima_sincronizacao" timestamp with time zone,
	"ultimo_resumo" text,
	"ultimo_erro" text,
	"criado_por" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "erp_conexao_oauth_estado_unique" UNIQUE("oauth_estado"),
	CONSTRAINT "erp_conexao_erp" CHECK ("erp_conexao"."erp" in ('omie', 'bling', 'totvs', 'sap')),
	CONSTRAINT "erp_conexao_status" CHECK ("erp_conexao"."status" in ('pendente', 'conectada', 'erro'))
);
--> statement-breakpoint
ALTER TABLE "erp_conexao" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "titulo" ADD COLUMN "erp_origem" text;--> statement-breakpoint
ALTER TABLE "titulo" ADD COLUMN "erp_conta" text;--> statement-breakpoint
ALTER TABLE "erp_baixa" ADD CONSTRAINT "erp_baixa_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "erp_baixa" ADD CONSTRAINT "erp_baixa_titulo_id_titulo_id_fk" FOREIGN KEY ("titulo_id") REFERENCES "public"."titulo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "erp_conexao" ADD CONSTRAINT "erp_conexao_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "erp_conexao" ADD CONSTRAINT "erp_conexao_criado_por_user_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "erp_baixa_codigo_uidx" ON "erp_baixa" USING btree ("organization_id","codigo");--> statement-breakpoint
CREATE INDEX "erp_baixa_titulo_idx" ON "erp_baixa" USING btree ("titulo_id","erp");--> statement-breakpoint
CREATE INDEX "erp_baixa_pendente_idx" ON "erp_baixa" USING btree ("organization_id","erp") WHERE "erp_baixa"."status" in ('enviando', 'falhou');--> statement-breakpoint
CREATE UNIQUE INDEX "erp_conexao_org_erp_uidx" ON "erp_conexao" USING btree ("organization_id","erp");--> statement-breakpoint
CREATE INDEX "erp_conexao_proxima_idx" ON "erp_conexao" USING btree ("proxima_em");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "erp_baixa" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "erp_conexao" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));