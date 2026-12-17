-- Existing companies start unconfirmed (the new columns are null): sensitive
-- actions wait until someone confirms them. confirmacao_desafio and
-- confirmacao_prova are server only, like consulta_cnpj: no grant to app_tenant.
CREATE TABLE "confirmacao_desafio" (
	"nonce_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"organization_id" text,
	"cnpj" text NOT NULL,
	"expira_em" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "confirmacao_prova" (
	"user_id" text NOT NULL,
	"cnpj" text NOT NULL,
	"certificado" jsonb NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	CONSTRAINT "confirmacao_prova_user_id_cnpj_pk" PRIMARY KEY("user_id","cnpj")
);
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "confirmacao_metodo" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "confirmada_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "confirmada_cnpj" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "confirmada_por" text;--> statement-breakpoint
ALTER TABLE "confirmacao_desafio" ADD CONSTRAINT "confirmacao_desafio_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "confirmacao_desafio" ADD CONSTRAINT "confirmacao_desafio_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "confirmacao_prova" ADD CONSTRAINT "confirmacao_prova_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Every invitation now needs its link's secret (convite_socio) to be
-- accepted: pending ones made before that could never be, and hold a seat.
-- No real customers yet: cancel them (the admin invites again).
UPDATE "invitation" SET "status" = 'canceled' WHERE "status" = 'pending' AND NOT EXISTS (SELECT 1 FROM "convite_socio" WHERE "convite_socio"."invitation_id" = "invitation"."id");
