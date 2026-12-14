CREATE TABLE "erp_baixa" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"erp" text NOT NULL,
	"titulo_id" uuid NOT NULL,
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
ALTER TABLE "erp_conexao" ADD COLUMN "oauth_expira_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "erp_conexao" ADD COLUMN "versao" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "erp_baixa" ADD CONSTRAINT "erp_baixa_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "erp_baixa" ADD CONSTRAINT "erp_baixa_titulo_id_titulo_id_fk" FOREIGN KEY ("titulo_id") REFERENCES "public"."titulo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "erp_baixa_codigo_uidx" ON "erp_baixa" USING btree ("organization_id","codigo");--> statement-breakpoint
CREATE INDEX "erp_baixa_titulo_idx" ON "erp_baixa" USING btree ("titulo_id","erp");--> statement-breakpoint
CREATE INDEX "erp_baixa_pendente_idx" ON "erp_baixa" USING btree ("organization_id","erp") WHERE "erp_baixa"."status" in ('enviando', 'falhou');--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "erp_baixa" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));