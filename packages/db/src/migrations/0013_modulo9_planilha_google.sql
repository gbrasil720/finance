CREATE TABLE "planilha_google" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"spreadsheet_id" text NOT NULL,
	"sincronizada_em" timestamp with time zone DEFAULT now() NOT NULL,
	"erro" text,
	CONSTRAINT "planilha_google_usuario_uq" UNIQUE("organization_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "planilha_google" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "planilha_google" ADD CONSTRAINT "planilha_google_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planilha_google" ADD CONSTRAINT "planilha_google_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "planilha_google" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));