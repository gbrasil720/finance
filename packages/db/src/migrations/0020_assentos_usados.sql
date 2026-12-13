-- Seats taken in the current tenant (members + unexpired pending invitations).
-- SECURITY DEFINER: app_tenant has no grant on Better Auth's member/invitation.
CREATE OR REPLACE FUNCTION assentos_usados() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (
    (SELECT count(*) FROM member
      WHERE organization_id = current_setting('app.org_id', true))
    + (SELECT count(*) FROM invitation
      WHERE organization_id = current_setting('app.org_id', true)
        AND status = 'pending' AND expires_at > now())
  )::integer
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION assentos_usados() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION assentos_usados() TO app_tenant;
