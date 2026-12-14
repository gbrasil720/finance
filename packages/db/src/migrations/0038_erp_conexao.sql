CREATE TABLE "erp_conexao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"erp" text NOT NULL,
	"status" text NOT NULL,
	"credenciais" text NOT NULL,
	"final" text NOT NULL,
	"oauth_estado" text,
	"cursor_baixas" text,
	"proxima_em" timestamp with time zone DEFAULT now() NOT NULL,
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
ALTER TABLE "erp_conexao" ADD CONSTRAINT "erp_conexao_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "erp_conexao" ADD CONSTRAINT "erp_conexao_criado_por_user_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "erp_conexao_org_erp_uidx" ON "erp_conexao" USING btree ("organization_id","erp");--> statement-breakpoint
CREATE INDEX "erp_conexao_proxima_idx" ON "erp_conexao" USING btree ("proxima_em");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "erp_conexao" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));