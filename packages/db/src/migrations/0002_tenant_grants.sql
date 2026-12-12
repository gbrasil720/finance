-- Explicit grants per tenant table. audit_log is append-only.
GRANT SELECT, INSERT ON audit_log TO app_tenant;
--> statement-breakpoint
-- Audit listing shows who acted; only non-sensitive user columns.
GRANT SELECT (id, name, email) ON "user" TO app_tenant;
