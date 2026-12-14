-- Commit-safe change feed for títulos (GET /titulos and outbound webhooks).
-- Every write takes a per-company shared lock that lasts until commit and
-- stamps the row with the database clock after taking it. titulosDesde takes
-- the same lock exclusively before reading its cutoff, so every change older
-- than the cutoff is already committed and none can be skipped.
CREATE OR REPLACE FUNCTION titulo_carimbo() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(hashtext('titulos:' || NEW.organization_id));
  NEW.atualizado_em := date_trunc('milliseconds', clock_timestamp());
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER titulo_carimbo BEFORE INSERT OR UPDATE ON titulo
FOR EACH ROW EXECUTE FUNCTION titulo_carimbo();
