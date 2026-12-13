-- Tenants read their subscription; only the AbacatePay webhook (owner) writes it.
GRANT SELECT ON assinatura TO app_tenant;
