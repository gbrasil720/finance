ALTER TABLE "guia_fiscal" DROP CONSTRAINT "guia_fiscal_uq";--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "servico_codigo" text;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "servico_descricao" text;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "municipio_incidencia" text;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "municipio_incidencia_nome" text;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "servicos" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "base_iss" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "aliquota_iss" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "iss" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "retencao_iss" text;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "irrf_retido" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "csll_retido" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "inss_retido" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "pis_retido" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "cofins_retido" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "desconto_incondicionado" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "substituida" text;--> statement-breakpoint
ALTER TABLE "guia_fiscal" ADD COLUMN "municipio" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "guia_fiscal" ADD CONSTRAINT "guia_fiscal_uq" UNIQUE("organization_id","competencia","tributo","municipio");--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD CONSTRAINT "documento_fiscal_retencao_iss" CHECK ("documento_fiscal"."retencao_iss" in ('nao', 'tomador', 'intermediario'));