-- Operational active logs: persisted console-equivalent log records for recent
-- diagnostics. Append-only; retention is enforced by the hourly cleanup loop
-- (ACTIVE_LOG_RETENTION_DAYS, default 30 days).

CREATE TABLE IF NOT EXISTS active_logs (
    id BIGSERIAL PRIMARY KEY,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    level TEXT NOT NULL,
    target TEXT NOT NULL,
    message TEXT NOT NULL,
    request_id TEXT,
    method TEXT,
    path TEXT,
    route TEXT,
    status INTEGER,
    latency_ms BIGINT,
    user_id UUID,
    api_key_id UUID,
    ip_hash TEXT,
    user_agent_hash TEXT,
    error_code TEXT,
    upstream TEXT,
    model_id TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS active_logs_occurred_idx
    ON active_logs (occurred_at DESC);
CREATE INDEX IF NOT EXISTS active_logs_level_occurred_idx
    ON active_logs (level, occurred_at DESC);
CREATE INDEX IF NOT EXISTS active_logs_request_idx
    ON active_logs (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS active_logs_user_idx
    ON active_logs (user_id, occurred_at DESC) WHERE user_id IS NOT NULL;
