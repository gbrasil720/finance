CREATE TABLE "orcamento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"ano" integer NOT NULL,
	"mes" integer NOT NULL,
	"conta_id" uuid NOT NULL,
	"centro_custo_id" uuid,
	"valor" bigint NOT NULL,
	"user_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orcamento_slot_uq" UNIQUE NULLS NOT DISTINCT("organization_id","ano","mes","conta_id","centro_custo_id"),
	CONSTRAINT "orcamento_mes" CHECK ("orcamento"."mes" between 1 and 12),
	CONSTRAINT "orcamento_ano" CHECK ("orcamento"."ano" between 2000 and 2100),
	CONSTRAINT "orcamento_valor" CHECK ("orcamento"."valor" > 0)
);
--> statement-breakpoint
ALTER TABLE "orcamento" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "orcamento" ADD CONSTRAINT "orcamento_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orcamento" ADD CONSTRAINT "orcamento_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orcamento" ADD CONSTRAINT "orcamento_conta_fk" FOREIGN KEY ("organization_id","conta_id") REFERENCES "public"."conta"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orcamento" ADD CONSTRAINT "orcamento_centro_custo_fk" FOREIGN KEY ("organization_id","centro_custo_id") REFERENCES "public"."centro_custo"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "orcamento" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));