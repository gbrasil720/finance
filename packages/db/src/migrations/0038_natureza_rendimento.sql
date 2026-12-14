ALTER TABLE "titulo" ADD COLUMN "natureza_rendimento" text;--> statement-breakpoint
CREATE INDEX "titulo_org_pessoa_natureza_idx" ON "titulo" USING btree ("organization_id","pessoa_id","created_at") WHERE "titulo"."natureza_rendimento" is not null;--> statement-breakpoint
ALTER TABLE "titulo" ADD CONSTRAINT "titulo_natureza_rendimento" CHECK ("titulo"."natureza_rendimento" ~ '^[0-9]{5}$');