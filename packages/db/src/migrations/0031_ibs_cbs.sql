ALTER TABLE "documento_fiscal" ADD COLUMN "ibs" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_fiscal" ADD COLUMN "cbs" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "ibs_cbs_base" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "p_ibs_uf" numeric(7, 4) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "p_ibs_mun" numeric(7, 4) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "p_cbs" numeric(7, 4) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "ibs" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "cbs" bigint DEFAULT 0 NOT NULL;