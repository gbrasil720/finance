CREATE TABLE "documento_fiscal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"chave" text NOT NULL,
	"modelo" text NOT NULL,
	"serie" text NOT NULL,
	"numero" text NOT NULL,
	"emissao" date NOT NULL,
	"lado" text NOT NULL,
	"emitente_documento" text NOT NULL,
	"emitente_nome" text NOT NULL,
	"destinatario_documento" text NOT NULL,
	"destinatario_nome" text NOT NULL,
	"total" bigint DEFAULT 0 NOT NULL,
	"produtos" bigint DEFAULT 0 NOT NULL,
	"base_icms" bigint DEFAULT 0 NOT NULL,
	"icms" bigint DEFAULT 0 NOT NULL,
	"icms_st" bigint DEFAULT 0 NOT NULL,
	"ipi" bigint DEFAULT 0 NOT NULL,
	"pis" bigint DEFAULT 0 NOT NULL,
	"cofins" bigint DEFAULT 0 NOT NULL,
	"cancelada_em" timestamp with time zone,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documento_fiscal_chave_uq" UNIQUE("organization_id","chave"),
	CONSTRAINT "documento_fiscal_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "documento_fiscal_lado" CHECK ("documento_fiscal"."lado" in ('entrada', 'saida'))
);
--> statement-breakpoint
ALTER TABLE "documento_fiscal" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "documento_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"documento_id" uuid NOT NULL,
	"n" integer NOT NULL,
	"descricao" text NOT NULL,
	"ncm" text NOT NULL,
	"cfop" text NOT NULL,
	"cst" text NOT NULL,
	"valor" bigint DEFAULT 0 NOT NULL,
	"base_icms" bigint DEFAULT 0 NOT NULL,
	"icms" bigint DEFAULT 0 NOT NULL,
	"icms_st" bigint DEFAULT 0 NOT NULL,
	"ipi" bigint DEFAULT 0 NOT NULL,
	"pis" bigint DEFAULT 0 NOT NULL,
	"cofins" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documento_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "guia_fiscal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"competencia" text NOT NULL,
	"tributo" text NOT NULL,
	"titulo_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guia_fiscal_uq" UNIQUE("organization_id","competencia","tributo")
);
--> statement-breakpoint
ALTER TABLE "guia_fiscal" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assinatura" ADD COLUMN "fiscal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD CONSTRAINT "documento_fiscal_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD CONSTRAINT "documento_fiscal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento_item" ADD CONSTRAINT "documento_item_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento_item" ADD CONSTRAINT "documento_item_documento_fk" FOREIGN KEY ("organization_id","documento_id") REFERENCES "public"."documento_fiscal"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guia_fiscal" ADD CONSTRAINT "guia_fiscal_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guia_fiscal" ADD CONSTRAINT "guia_fiscal_titulo_id_titulo_id_fk" FOREIGN KEY ("titulo_id") REFERENCES "public"."titulo"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "documento_fiscal_org_emissao_idx" ON "documento_fiscal" USING btree ("organization_id","emissao");--> statement-breakpoint
CREATE INDEX "documento_item_documento_idx" ON "documento_item" USING btree ("documento_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "documento_fiscal" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "documento_item" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "guia_fiscal" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));