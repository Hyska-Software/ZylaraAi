-- Existing inference API keys issued before the expiry policy must not live
-- forever. New keys already receive expires_at on creation.
UPDATE api_keys
   SET expires_at = created_at + interval '365 days'
 WHERE expires_at IS NULL
   AND revoked_at IS NULL;
