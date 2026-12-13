CREATE TABLE "chave_api" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"nome" text NOT NULL,
	"prefixo" text NOT NULL,
	"hash" text NOT NULL,
	"criada_por" text,
	"usada_em" timestamp with time zone,
	"revogada_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chave_api_hash_unique" UNIQUE("hash")
);
--> statement-breakpoint
ALTER TABLE "chave_api" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "integracao_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"chave_id" uuid,
	"operacao" text NOT NULL,
	"externo_id" text,
	"ok" boolean NOT NULL,
	"erro" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "integracao_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pessoa" ADD COLUMN "externo_id" text;--> statement-breakpoint
ALTER TABLE "titulo" ADD COLUMN "externo_id" text;--> statement-breakpoint
ALTER TABLE "titulo" ADD COLUMN "atualizado_em" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "chave_api" ADD CONSTRAINT "chave_api_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chave_api" ADD CONSTRAINT "chave_api_criada_por_user_id_fk" FOREIGN KEY ("criada_por") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integracao_log" ADD CONSTRAINT "integracao_log_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integracao_log" ADD CONSTRAINT "integracao_log_chave_id_chave_api_id_fk" FOREIGN KEY ("chave_id") REFERENCES "public"."chave_api"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "integracao_log_org_data_idx" ON "integracao_log" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pessoa_org_externo_uidx" ON "pessoa" USING btree ("organization_id","externo_id") WHERE "pessoa"."externo_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "titulo_org_externo_uidx" ON "titulo" USING btree ("organization_id","externo_id") WHERE "titulo"."externo_id" is not null;--> statement-breakpoint
CREATE INDEX "titulo_org_atualizado_idx" ON "titulo" USING btree ("organization_id","atualizado_em");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "chave_api" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "integracao_log" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));