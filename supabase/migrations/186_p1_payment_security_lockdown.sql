BEGIN;

DO $$ DECLARE tbl text; BEGIN
  FOREACH tbl IN ARRAY ARRAY['pending_donations','banned_users','app_versions','rewards_pool'] LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', tbl);
      EXECUTE format('DROP POLICY IF EXISTS "service_role_all" ON public.%I', tbl);
      EXECUTE format('CREATE POLICY "service_role_all" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', tbl);
    END IF;
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Anyone can insert reward payments" ON public.reward_payments;
DROP POLICY IF EXISTS "Anyone can read reward payments" ON public.reward_payments;
DROP POLICY IF EXISTS "service_role_all" ON public.reward_payments;
ALTER TABLE public.reward_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reward_payments FROM PUBLIC, anon, authenticated;
CREATE POLICY "service_role_all" ON public.reward_payments FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE VIEW public.reward_payments_public AS
SELECT id, npub, amount_sats, status, paid_at FROM public.reward_payments WHERE status = 'success';
REVOKE ALL ON public.reward_payments_public FROM PUBLIC;
GRANT SELECT ON public.reward_payments_public TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.user_payout_addresses (
  npub TEXT PRIMARY KEY,
  lightning_address TEXT NOT NULL CHECK (position('@' IN lightning_address) > 1),
  source TEXT NOT NULL DEFAULT 'service_verified',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.user_payout_addresses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_payout_addresses FROM PUBLIC, anon, authenticated;
CREATE POLICY "service_role_all" ON public.user_payout_addresses FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.club_payout_log ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
ALTER TABLE public.club_payout_log ADD COLUMN IF NOT EXISTS claim_token UUID;

DO $$ DECLARE c_name text; BEGIN
  FOR c_name IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.club_payout_log'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE public.club_payout_log DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;
ALTER TABLE public.club_payout_log ADD CONSTRAINT club_payout_log_status_check
  CHECK (status IN ('pending','in_progress','completed','failed','insufficient_funds','ambiguous'));

CREATE OR REPLACE FUNCTION public.claim_club_payout(
  p_competition_id uuid, p_club_id uuid, p_prize_sats integer, p_claim_token uuid, p_max_retry_window interval DEFAULT interval '24 hours'
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_claimed boolean := false;
BEGIN
  INSERT INTO public.club_payout_log (competition_id, club_id, status, total_prize_sats, started_at, claim_token)
  VALUES (p_competition_id, p_club_id, 'in_progress', p_prize_sats, now(), p_claim_token)
  ON CONFLICT (competition_id) DO UPDATE
    SET status = 'in_progress', started_at = now(), total_prize_sats = EXCLUDED.total_prize_sats, claim_token = EXCLUDED.claim_token
    WHERE public.club_payout_log.status IN ('pending','failed','insufficient_funds')
      AND COALESCE(public.club_payout_log.created_at, public.club_payout_log.started_at, now()) > now() - p_max_retry_window
  RETURNING true INTO v_claimed;
  RETURN COALESCE(v_claimed, false);
END; $$;
REVOKE ALL ON FUNCTION public.claim_club_payout(uuid,uuid,integer,uuid,interval) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_club_payout(uuid,uuid,integer,uuid,interval) TO service_role;

ALTER TABLE public.pending_donations
  ADD COLUMN IF NOT EXISTS settled_amount_msat BIGINT,
  ADD COLUMN IF NOT EXISTS forwarding_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS forward_payment_hash TEXT;
DO $$ DECLARE c_name text; BEGIN
  FOR c_name IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.pending_donations'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE public.pending_donations DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;
ALTER TABLE public.pending_donations ADD CONSTRAINT pending_donations_status_check
  CHECK (status IN ('pending','settled','forwarding','forwarded','failed','expired','ambiguous'));

ALTER TABLE public.charity_reward_payments
  ADD COLUMN IF NOT EXISTS sending_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS batch_payment_hash TEXT;
DO $$ DECLARE c_name text; BEGIN
  FOR c_name IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.charity_reward_payments'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE public.charity_reward_payments DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;
ALTER TABLE public.charity_reward_payments ADD CONSTRAINT charity_reward_payments_status_check
  CHECK (status IN ('pending','sending','success','failed','ambiguous'));

CREATE OR REPLACE FUNCTION public.claim_charity_payment_batch(p_ids uuid[], p_max_retries integer DEFAULT 5)
RETURNS SETOF uuid LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.charity_reward_payments SET status = 'sending', sending_started_at = now()
  WHERE id = ANY(p_ids) AND status = 'pending' AND COALESCE(retry_count,0) < p_max_retries
  RETURNING id;
$$;
REVOKE ALL ON FUNCTION public.claim_charity_payment_batch(uuid[],integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_charity_payment_batch(uuid[],integer) TO service_role;

COMMIT;
