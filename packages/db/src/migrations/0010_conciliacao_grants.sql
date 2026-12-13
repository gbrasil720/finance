-- Deleting a movement (excluir, estorno) un-reconciles its statement line.
-- Only movimento_id is cleared: organization_id stays (PostgreSQL 15+).
ALTER TABLE "extrato_linha" ADD CONSTRAINT "extrato_linha_movimento_fk"
  FOREIGN KEY ("organization_id", "movimento_id")
  REFERENCES "movimento"("organization_id", "id") ON DELETE SET NULL ("movimento_id");--> statement-breakpoint
-- Statement lines are ignored, never deleted.
GRANT SELECT, INSERT, UPDATE ON extrato_linha TO app_tenant;
