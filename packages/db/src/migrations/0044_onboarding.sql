CREATE TABLE "onboarding" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"situacao" text NOT NULL,
	"plano" text,
	"valores" boolean DEFAULT false NOT NULL,
	"concluido_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_situacao" CHECK ("onboarding"."situacao" in ('concluido', 'pulado'))
);
--> statement-breakpoint
ALTER TABLE "onboarding" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "onboarding" ADD CONSTRAINT "onboarding_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "onboarding" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));