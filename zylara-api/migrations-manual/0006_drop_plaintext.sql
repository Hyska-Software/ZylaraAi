-- MANUAL migration: apply only after `backfill-encryption --verify` reports
-- zero pending rows and a verified database backup exists.
--
-- This removes legacy plaintext columns and makes the encrypted representation
-- mandatory. It is intentionally outside `migrations/` because sqlx would run
-- it automatically at boot, before the backfill job can execute.

ALTER TABLE users ALTER COLUMN email_enc SET NOT NULL;
ALTER TABLE users ALTER COLUMN email_hash SET NOT NULL;
ALTER TABLE users ALTER COLUMN name_enc SET NOT NULL;
ALTER TABLE users DROP COLUMN IF EXISTS email;
ALTER TABLE users DROP COLUMN IF EXISTS name;
ALTER TABLE users DROP COLUMN IF EXISTS stripe_customer_id;

ALTER TABLE user_identities ALTER COLUMN subject_hash SET NOT NULL;
ALTER TABLE user_identities ALTER COLUMN email_enc SET NOT NULL;
ALTER TABLE user_identities DROP COLUMN IF EXISTS subject;
ALTER TABLE user_identities DROP COLUMN IF EXISTS email;

ALTER TABLE purchases DROP COLUMN IF EXISTS stripe_checkout_session_id;
ALTER TABLE purchases DROP COLUMN IF EXISTS stripe_payment_intent_id;
