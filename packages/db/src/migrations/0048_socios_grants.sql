-- The QSA is written once, when the company is created; read by members.
GRANT SELECT, INSERT ON socio TO app_tenant;
--> statement-breakpoint
-- What each member declared about the QSA; an admin can undo it.
GRANT SELECT, INSERT, DELETE ON membro_socio TO app_tenant;
--> statement-breakpoint
-- Partner invitations: made by an admin, marked on acceptance.
GRANT SELECT, INSERT, UPDATE ON convite_socio TO app_tenant;
