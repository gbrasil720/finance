-- Written once per company, never edited.
GRANT SELECT, INSERT ON onboarding TO app_tenant;
--> statement-breakpoint
-- Companies that already exist are past their first steps: no redirect.
INSERT INTO onboarding (organization_id, situacao)
SELECT id, 'pulado' FROM organization
ON CONFLICT DO NOTHING;
