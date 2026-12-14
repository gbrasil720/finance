CREATE TABLE "retencao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"titulo_id" uuid NOT NULL,
	"tributo" text NOT NULL,
	"aliquota" integer NOT NULL,
	"base" bigint NOT NULL,
	"valor" bigint NOT NULL,
	"guia_id" uuid,
	CONSTRAINT "retencao_tributo" CHECK ("retencao"."tributo" in ('irrf', 'csrf', 'inss', 'iss')),
	CONSTRAINT "retencao_valores" CHECK ("retencao"."aliquota" > 0 and "retencao"."valor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "retencao" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "titulo" ADD COLUMN "origem_id" uuid;--> statement-breakpoint
ALTER TABLE "retencao" ADD CONSTRAINT "retencao_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retencao" ADD CONSTRAINT "retencao_titulo_id_titulo_id_fk" FOREIGN KEY ("titulo_id") REFERENCES "public"."titulo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retencao" ADD CONSTRAINT "retencao_guia_id_titulo_id_fk" FOREIGN KEY ("guia_id") REFERENCES "public"."titulo"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "retencao_titulo_tributo_uidx" ON "retencao" USING btree ("titulo_id","tributo");--> statement-breakpoint
CREATE INDEX "retencao_guia_idx" ON "retencao" USING btree ("guia_id");--> statement-breakpoint
ALTER TABLE "titulo" ADD CONSTRAINT "titulo_origem_id_titulo_id_fk" FOREIGN KEY ("origem_id") REFERENCES "public"."titulo"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "retencao" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));