BEGIN;
ALTER TABLE public.workout_submissions
  DROP CONSTRAINT IF EXISTS workout_submissions_duration_non_negative;
ALTER TABLE public.workout_submissions
  ADD CONSTRAINT workout_submissions_duration_non_negative
  CHECK (duration_seconds IS NULL OR duration_seconds >= 0) NOT VALID;
ALTER TABLE public.workout_submissions
  ADD COLUMN IF NOT EXISTS is_temporally_current BOOLEAN NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS idx_workout_submissions_temporal_current
  ON public.workout_submissions (leaderboard_date, activity_type) WHERE is_temporally_current = true;
COMMIT;
