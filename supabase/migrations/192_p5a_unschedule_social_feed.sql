DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'index-social-feed') THEN
    PERFORM cron.unschedule('index-social-feed');
  END IF;
END $$;
