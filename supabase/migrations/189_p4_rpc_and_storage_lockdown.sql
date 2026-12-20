BEGIN;
REVOKE ALL ON FUNCTION public.adjust_member_count(uuid, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_member_count(uuid, integer, boolean) TO service_role;
DO $$ DECLARE fn_sig text; BEGIN
  FOR fn_sig IN SELECT oid::regprocedure::text FROM pg_proc WHERE proname = 'get_competition_finishers' AND pronamespace = 'public'::regnamespace LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn_sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn_sig);
  END LOOP;
END $$;
DROP POLICY IF EXISTS "Anon insert club banners" ON storage.objects;
DROP POLICY IF EXISTS "Anon update club banners" ON storage.objects;
COMMIT;
