-- Daily jobs: the model catalog (`catalog`, 19:00) and prices (`prices`, 20:00)
-- are now scheduled separately, so each run records which job it belongs to.

ALTER TABLE model_sync_runs
    ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'catalog';

CREATE INDEX IF NOT EXISTS model_sync_runs_kind_idx
    ON model_sync_runs (kind, upstream, finished_at DESC);
