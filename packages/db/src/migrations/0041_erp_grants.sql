-- Admins connect, edit and disconnect ERPs; the sync job runs as owner.
GRANT SELECT, INSERT, UPDATE, DELETE ON erp_conexao TO app_tenant;
--> statement-breakpoint
-- Payment markers: written by the sync job inside the company's tenant.
GRANT SELECT, INSERT, UPDATE ON erp_baixa TO app_tenant;
