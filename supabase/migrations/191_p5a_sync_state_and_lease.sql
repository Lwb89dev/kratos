BEGIN;
CREATE TABLE IF NOT EXISTS public.sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  lease_token UUID, lease_expires_at TIMESTAMPTZ, cursor_ts BIGINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.sync_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.sync_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sync_state FROM PUBLIC, anon, authenticated;
CREATE POLICY "service_role_all" ON public.sync_state FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.sync_failed_events (
  event_id TEXT PRIMARY KEY, npub TEXT, last_error TEXT,
  attempts INTEGER NOT NULL DEFAULT 1, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.sync_failed_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sync_failed_events FROM PUBLIC, anon, authenticated;
CREATE POLICY "service_role_all" ON public.sync_failed_events FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.acquire_sync_lease(p_lease_token uuid, p_duration_seconds integer DEFAULT 120)
RETURNS TABLE(acquired boolean, cursor_ts bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_cursor bigint;
BEGIN
  UPDATE public.sync_state
  SET lease_token = p_lease_token,
      lease_expires_at = now() + make_interval(secs => GREATEST(15, LEAST(p_duration_seconds, 600))),
      updated_at = now()
  WHERE id = 1 AND (lease_expires_at IS NULL OR lease_expires_at < now())
  RETURNING public.sync_state.cursor_ts INTO v_cursor;
  IF FOUND THEN RETURN QUERY SELECT true, v_cursor;
  ELSE RETURN QUERY SELECT false, NULL::bigint; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.release_sync_lease(p_lease_token uuid, p_new_cursor_ts bigint DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.sync_state SET lease_token = NULL, lease_expires_at = NULL,
    cursor_ts = COALESCE(GREATEST(cursor_ts, p_new_cursor_ts), cursor_ts), updated_at = now()
  WHERE id = 1 AND lease_token = p_lease_token;
END; $$;

REVOKE ALL ON FUNCTION public.acquire_sync_lease(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_sync_lease(uuid, integer) TO service_role;
REVOKE ALL ON FUNCTION public.release_sync_lease(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_sync_lease(uuid, bigint) TO service_role;
COMMIT;
