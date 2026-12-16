-- The QSA is written once, when the company is created; read by members.
GRANT SELECT, INSERT ON socio TO app_tenant;
--> statement-breakpoint
-- The partner link of each member: set on the first steps and on an
-- invitation, reviewed by an admin.
GRANT SELECT, INSERT, UPDATE ON membro_socio TO app_tenant;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON convite_socio TO app_tenant;
