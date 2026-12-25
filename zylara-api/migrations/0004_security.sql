-- Security hardening: encrypted PII columns + blind indexes, OIDC login
-- transactions, shared rate-limit buckets, audit log and webhook processing
-- state. Additive by design: legacy plaintext columns remain nullable until
-- the backfill job succeeds and the manual plaintext-drop migration is applied.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS email_enc TEXT,
    ADD COLUMN IF NOT EXISTS email_hash TEXT,
    ADD COLUMN IF NOT EXISTS name_enc TEXT,
    ADD COLUMN IF NOT EXISTS stripe_customer_id_enc TEXT,
    ADD COLUMN IF NOT EXISTS stripe_customer_hash TEXT,
    ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;

ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_hash_idx
    ON users (email_hash) WHERE email_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_stripe_customer_hash_idx
    ON users (stripe_customer_hash) WHERE stripe_customer_hash IS NOT NULL;

ALTER TABLE user_identities
    ADD COLUMN IF NOT EXISTS subject_hash TEXT,
    ADD COLUMN IF NOT EXISTS email_enc TEXT;

ALTER TABLE user_identities ALTER COLUMN subject DROP NOT NULL;
ALTER TABLE user_identities ALTER COLUMN email DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS user_identities_provider_subject_hash_idx
    ON user_identities (provider, subject_hash) WHERE subject_hash IS NOT NULL;

ALTER TABLE browser_sessions
    ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE oauth_access_tokens
    ADD COLUMN IF NOT EXISTS family_id UUID;
CREATE INDEX IF NOT EXISTS oauth_access_family_idx ON oauth_access_tokens (family_id);

ALTER TABLE api_keys
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

ALTER TABLE purchases
    ADD COLUMN IF NOT EXISTS stripe_checkout_session_hash TEXT,
    ADD COLUMN IF NOT EXISTS stripe_payment_intent_hash TEXT,
    ADD COLUMN IF NOT EXISTS disputed_amount_cents BIGINT NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS purchases_checkout_hash_idx
    ON purchases (stripe_checkout_session_hash)
    WHERE stripe_checkout_session_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS purchases_payment_intent_hash_idx
    ON purchases (stripe_payment_intent_hash);

CREATE TABLE IF NOT EXISTS oauth_login_states (
    state_hash TEXT PRIMARY KEY,
    binding_hash TEXT NOT NULL,
    nonce TEXT NOT NULL,
    code_verifier_enc TEXT NOT NULL,
    return_to TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_login_states_expires_idx ON oauth_login_states (expires_at);

CREATE TABLE IF NOT EXISTS rate_limit_buckets (
    bucket_key TEXT PRIMARY KEY,
    window_started TIMESTAMPTZ NOT NULL,
    count INTEGER NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limit_buckets_expires_idx ON rate_limit_buckets (expires_at);

CREATE TABLE IF NOT EXISTS security_audit_log (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    ip_hash TEXT,
    user_agent_hash TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS security_audit_user_idx ON security_audit_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS security_audit_action_idx ON security_audit_log (action, created_at DESC);

ALTER TABLE stripe_events
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'received',
    ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_error TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

UPDATE stripe_events
   SET status = 'processed', updated_at = now()
 WHERE processed_at IS NOT NULL AND status = 'received';

CREATE INDEX IF NOT EXISTS stripe_events_processing_idx ON stripe_events (status, locked_until);
