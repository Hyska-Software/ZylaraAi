-- Model catalog synced from each upstream's official models API / pricing source.

CREATE TABLE IF NOT EXISTS upstream_models (
    public_id TEXT PRIMARY KEY,
    upstream TEXT NOT NULL,
    upstream_model TEXT NOT NULL,
    display_name TEXT NOT NULL,
    family TEXT NOT NULL DEFAULT '',
    protocols TEXT[] NOT NULL,
    reasoning BOOLEAN NOT NULL DEFAULT FALSE,
    reasoning_options JSONB NOT NULL DEFAULT '[]'::jsonb,
    attachment BOOLEAN NOT NULL DEFAULT FALSE,
    modalities JSONB NOT NULL DEFAULT '{}'::jsonb,
    context_window INTEGER NOT NULL DEFAULT 128000,
    max_output INTEGER NOT NULL DEFAULT 16384,
    description TEXT,
    tags TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    status TEXT NOT NULL DEFAULT 'stable',
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    raw JSONB NOT NULL DEFAULT '{}'::jsonb,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (upstream, upstream_model)
);
CREATE INDEX IF NOT EXISTS upstream_models_upstream_idx ON upstream_models (upstream);

CREATE TABLE IF NOT EXISTS model_prices (
    public_id TEXT PRIMARY KEY REFERENCES upstream_models(public_id) ON DELETE CASCADE,
    currency TEXT NOT NULL DEFAULT 'USD',
    -- CostInfo shape (USD per million tokens): input, output, cache_read,
    -- cache_write and optional context tiers.
    cost JSONB NOT NULL,
    source_url TEXT,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS model_sync_runs (
    id BIGSERIAL PRIMARY KEY,
    upstream TEXT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    finished_at TIMESTAMPTZ,
    status TEXT NOT NULL,
    error TEXT,
    models_seen INTEGER NOT NULL DEFAULT 0,
    prices_seen INTEGER NOT NULL DEFAULT 0,
    source_urls JSONB NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX IF NOT EXISTS model_sync_runs_upstream_idx ON model_sync_runs (upstream, started_at DESC);
