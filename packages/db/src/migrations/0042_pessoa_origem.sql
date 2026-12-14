ALTER TABLE "pessoa" ADD COLUMN "origem" text;--> statement-breakpoint
ALTER TABLE "pessoa" ADD CONSTRAINT "pessoa_origem" CHECK ("pessoa"."origem" in ('bling', 'omie', 'totvs', 'sap', 'api', 'planilha'));--> statement-breakpoint
-- Backfill from the externoId prefix the connectors write; any other
-- externoId came through the public API. Spreadsheet imports made before
-- this column cannot be told apart and stay as Konto (null).
UPDATE "pessoa" SET "origem" = CASE
	WHEN "externo_id" ~ '^bling:' THEN 'bling'
	WHEN "externo_id" ~ '^omie:' THEN 'omie'
	WHEN "externo_id" ~ '^(totvs|protheus):' THEN 'totvs'
	WHEN "externo_id" ~ '^sap:' THEN 'sap'
	ELSE 'api'
END WHERE "externo_id" IS NOT NULL;
