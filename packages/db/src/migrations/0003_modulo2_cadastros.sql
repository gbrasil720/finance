CREATE TABLE "centro_custo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"nome" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "centro_custo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "conta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conta" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "forma_pagamento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"nome" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "forma_pagamento" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pessoa" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"nome" text NOT NULL,
	"documento" text,
	"cliente" boolean DEFAULT false NOT NULL,
	"fornecedor" boolean DEFAULT false NOT NULL,
	"email" text,
	"telefone" text
);
--> statement-breakpoint
ALTER TABLE "pessoa" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "centro_custo" ADD CONSTRAINT "centro_custo_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conta" ADD CONSTRAINT "conta_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forma_pagamento" ADD CONSTRAINT "forma_pagamento_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pessoa" ADD CONSTRAINT "pessoa_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "centro_custo_org_nome_uidx" ON "centro_custo" USING btree ("organization_id","nome");--> statement-breakpoint
CREATE UNIQUE INDEX "conta_org_codigo_uidx" ON "conta" USING btree ("organization_id","codigo");--> statement-breakpoint
CREATE UNIQUE INDEX "forma_pagamento_org_nome_uidx" ON "forma_pagamento" USING btree ("organization_id","nome");--> statement-breakpoint
CREATE UNIQUE INDEX "pessoa_org_documento_uidx" ON "pessoa" USING btree ("organization_id","documento") WHERE "pessoa"."documento" is not null;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "centro_custo" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "conta" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "forma_pagamento" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "pessoa" AS PERMISSIVE FOR ALL TO "app_tenant" USING (organization_id = current_setting('app.org_id', true)) WITH CHECK (organization_id = current_setting('app.org_id', true));