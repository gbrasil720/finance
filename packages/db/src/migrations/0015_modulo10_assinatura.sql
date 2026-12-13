CREATE TABLE "assinatura" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"plano" text NOT NULL,
	"status" text NOT NULL,
	"periodo_ate" timestamp with time zone,
	"abacatepay_assinatura_id" text NOT NULL,
	"abacatepay_cliente_id" text,
	"abacatepay_checkout_id" text,
	"atualizada_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assinatura" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "abacatepay_checkout" CASCADE;--> statement-breakpoint
ALTER TABLE "assinatura" ADD CONSTRAINT "assinatura_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "assinatura" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));