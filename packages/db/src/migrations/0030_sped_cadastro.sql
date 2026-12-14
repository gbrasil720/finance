ALTER TABLE "organization" ADD COLUMN "uf" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "inscricao_estadual" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "codigo_municipio" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "cep" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "endereco" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "numero" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "bairro" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "contador_nome" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "contador_cpf" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "contador_crc" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "contador_email" text;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "participante" jsonb;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "origem" text DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "codigo" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "unidade" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "quantidade" text DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "aliq_icms" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "base_icms_st" bigint DEFAULT 0 NOT NULL;