-- Admins connect, edit and disconnect ERPs; the sync job runs as owner.
GRANT SELECT, INSERT, UPDATE, DELETE ON erp_conexao TO app_tenant;
