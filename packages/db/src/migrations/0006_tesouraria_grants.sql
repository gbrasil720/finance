-- Accounts are deactivated, never deleted. Movements can be deleted (manual
-- entries corrected by the user); every delete is audited.
GRANT SELECT, INSERT, UPDATE ON conta_financeira TO app_tenant;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON movimento TO app_tenant;
