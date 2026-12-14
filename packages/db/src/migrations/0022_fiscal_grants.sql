-- Notes: imported, then only marked cancelled (no DELETE).
GRANT SELECT, INSERT, UPDATE ON documento_fiscal TO app_tenant;--> statement-breakpoint
GRANT SELECT, INSERT ON documento_item TO app_tenant;--> statement-breakpoint
-- Guides: relaunching after the título is cancelled points at the new título.
GRANT SELECT, INSERT, UPDATE ON guia_fiscal TO app_tenant;
