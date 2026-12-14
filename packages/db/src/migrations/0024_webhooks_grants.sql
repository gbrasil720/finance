-- Admins add, test (reschedule) and remove endpoints; delivery runs as owner.
GRANT SELECT, INSERT, UPDATE, DELETE ON webhook_endpoint TO app_tenant;
