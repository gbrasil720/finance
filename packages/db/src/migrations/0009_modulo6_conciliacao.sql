CREATE TABLE "extrato_linha" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"conta_id" uuid NOT NULL,
	"data" date NOT NULL,
	"valor" bigint NOT NULL,
	"descricao" text NOT NULL,
	"chave" text NOT NULL,
	"movimento_id" uuid,
	"ignorado_em" timestamp with time zone,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "extrato_linha_chave_uq" UNIQUE("organization_id","conta_id","chave"),
	CONSTRAINT "extrato_linha_movimento_uq" UNIQUE("organization_id","movimento_id"),
	CONSTRAINT "extrato_linha_valor_nao_zero" CHECK ("extrato_linha"."valor" <> 0)
);
--> statement-breakpoint
ALTER TABLE "extrato_linha" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "extrato_linha" ADD CONSTRAINT "extrato_linha_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extrato_linha" ADD CONSTRAINT "extrato_linha_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extrato_linha" ADD CONSTRAINT "extrato_linha_conta_fk" FOREIGN KEY ("organization_id","conta_id") REFERENCES "public"."conta_financeira"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "extrato_linha_conta_data_idx" ON "extrato_linha" USING btree ("conta_id","data");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "extrato_linha" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));