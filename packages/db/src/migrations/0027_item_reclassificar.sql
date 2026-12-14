ALTER TABLE "documento_item" ADD COLUMN "classe" text;--> statement-breakpoint
ALTER TABLE "documento_item" ADD COLUMN "inclui_total_ajuste" boolean;--> statement-breakpoint
ALTER TABLE "documento_item" ADD CONSTRAINT "documento_item_classe" CHECK ("documento_item"."classe" in ('credito', 'devolucao', 'receita', 'outro'));