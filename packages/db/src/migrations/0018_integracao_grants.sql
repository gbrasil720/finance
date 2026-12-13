-- Keys: admins create and revoke them (no DELETE: revoked keys stay listed).
GRANT SELECT, INSERT, UPDATE ON chave_api TO app_tenant;
-- Sync log: append-only for the tenant.
GRANT SELECT, INSERT ON integracao_log TO app_tenant;
-- Existing rows got now() with microseconds; the API cursor has milliseconds.
UPDATE titulo SET atualizado_em = date_trunc('milliseconds', atualizado_em);
