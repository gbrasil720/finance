CREATE TABLE "config_simples" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"anexo" integer DEFAULT 1 NOT NULL,
	"anexo_servico" integer,
	"fator_r" boolean DEFAULT false NOT NULL,
	"folha12" bigint,
	"rbt12_ajuste" bigint DEFAULT 0 NOT NULL,
	"referencia" text,
	"atividade_mei" text DEFAULT 'comercio' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "config_simples_anexo" CHECK ("config_simples"."anexo" between 1 and 5),
	CONSTRAINT "config_simples_anexo_servico" CHECK ("config_simples"."anexo_servico" between 1 and 5),
	CONSTRAINT "config_simples_valores" CHECK ("config_simples"."folha12" >= 0 and "config_simples"."rbt12_ajuste" >= 0),
	CONSTRAINT "config_simples_atividade_mei" CHECK ("config_simples"."atividade_mei" in ('comercio', 'servico', 'ambos'))
);
--> statement-breakpoint
ALTER TABLE "config_simples" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "config_simples" ADD CONSTRAINT "config_simples_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "config_simples" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
-- One row per company, upserted when its DAS setup is saved.
GRANT SELECT, INSERT, UPDATE ON config_simples TO app_tenant;
