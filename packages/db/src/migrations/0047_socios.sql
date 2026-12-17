CREATE TABLE "consulta_cnpj" (
	"cnpj" text PRIMARY KEY NOT NULL,
	"socios" jsonb NOT NULL,
	"consultado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "convite_socio" (
	"invitation_id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"socio_id" uuid,
	"token_hash" text NOT NULL,
	"aceite_em" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "convite_socio" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "membro_socio" (
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"socio_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "membro_socio_organization_id_user_id_pk" PRIMARY KEY("organization_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "membro_socio" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "socio" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"ordem" integer NOT NULL,
	"nome" text NOT NULL,
	"qualificacao" text,
	"tipo" text NOT NULL,
	CONSTRAINT "socio_ordem" UNIQUE("organization_id","ordem"),
	CONSTRAINT "socio_tipo" CHECK ("socio"."tipo" in ('pf', 'pj', 'estrangeiro'))
);
--> statement-breakpoint
ALTER TABLE "socio" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "socio" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "convite_socio" ADD CONSTRAINT "convite_socio_invitation_id_invitation_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."invitation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convite_socio" ADD CONSTRAINT "convite_socio_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convite_socio" ADD CONSTRAINT "convite_socio_socio_id_socio_id_fk" FOREIGN KEY ("socio_id") REFERENCES "public"."socio"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membro_socio" ADD CONSTRAINT "membro_socio_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membro_socio" ADD CONSTRAINT "membro_socio_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membro_socio" ADD CONSTRAINT "membro_socio_socio_id_socio_id_fk" FOREIGN KEY ("socio_id") REFERENCES "public"."socio"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "socio" ADD CONSTRAINT "socio_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "membro_socio_socio_unico" ON "membro_socio" USING btree ("socio_id") WHERE "membro_socio"."socio_id" is not null;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "convite_socio" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "membro_socio" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "socio" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));