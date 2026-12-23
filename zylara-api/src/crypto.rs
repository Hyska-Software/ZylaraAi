//! Application-level encryption for sensitive user fields.
//!
//! - AES-256-GCM with a random 96-bit nonce per value and field-specific AAD.
//! - Versioned keyring (`v1:<key_id>:<nonce>:<ciphertext>`) so keys can rotate
//!   while old ciphertexts remain readable.
//! - HMAC-SHA-256 blind indexes for equality lookups (e-mail, OAuth subject,
//!   Stripe object IDs and rate-limit/audit identifiers). Raw values never need
//!   to be stored in plaintext for lookups.

use std::collections::HashMap;
use std::fmt;

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use anyhow::{anyhow, bail, Context, Result};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};
use uuid::Uuid;

type HmacSha256 = Hmac<Sha256>;

const FORMAT_VERSION: &str = "v1";
const DEV_KEY_ID: &str = "dev-v1";

#[derive(Clone)]
pub struct Crypto {
    keys: HashMap<String, [u8; 32]>,
    active_key_id: String,
    blind_key: [u8; 32],
}

impl fmt::Debug for Crypto {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Crypto")
            .field("active_key_id", &self.active_key_id)
            .field("key_count", &self.keys.len())
            .field("blind_key", &"<redacted>")
            .finish()
    }
}

fn decode_key(raw: &str) -> Result<[u8; 32]> {
    let bytes = URL_SAFE_NO_PAD
        .decode(raw.trim())
        .context("chave de criptografia não é base64url válida")?;
    let len = bytes.len();
    bytes
        .try_into()
        .map_err(|_| anyhow!("chave de criptografia precisa ter 32 bytes (recebeu {len})"))
}

fn valid_key_id(key_id: &str) -> bool {
    !key_id.is_empty()
        && key_id.len() <= 64
        && key_id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'))
}

fn dev_crypto() -> Crypto {
    let key: [u8; 32] = Sha256::digest(b"zylara-api development encryption key v1").into();
    let blind_key: [u8; 32] = Sha256::digest(b"zylara-api development blind index key v1").into();
    let mut keys = HashMap::new();
    keys.insert(DEV_KEY_ID.to_string(), key);
    Crypto {
        keys,
        active_key_id: DEV_KEY_ID.to_string(),
        blind_key,
    }
}

impl Crypto {
    /// Development/test keyring. Production configuration must provide real
    /// keys through the environment/secret manager.
    pub fn development() -> Self {
        dev_crypto()
    }

    pub fn for_tests() -> Self {
        dev_crypto()
    }

    pub fn from_env_strings(
        keys_raw: &str,
        active_key_id: Option<&str>,
        blind_key_raw: &str,
    ) -> Result<Self> {
        let mut keys = HashMap::new();
        for entry in keys_raw.split(',').map(str::trim).filter(|e| !e.is_empty()) {
            let (key_id, key_raw) = entry
                .split_once(':')
                .ok_or_else(|| anyhow!("DATA_ENCRYPTION_KEYS inválido: use key_id:base64url"))?;
            let key_id = key_id.trim();
            if !valid_key_id(key_id) {
                bail!("DATA_ENCRYPTION_KEYS: key_id inválido `{key_id}`");
            }
            if keys.contains_key(key_id) {
                bail!("DATA_ENCRYPTION_KEYS: key_id duplicado `{key_id}`");
            }
            keys.insert(key_id.to_string(), decode_key(key_raw)?);
        }
        if keys.is_empty() {
            bail!("DATA_ENCRYPTION_KEYS não configurado");
        }
        let active_key_id = active_key_id
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| {
                let mut ids: Vec<String> = keys.keys().cloned().collect();
                ids.sort();
                ids.into_iter()
                    .next()
                    .unwrap_or_else(|| DEV_KEY_ID.to_string())
            });
        if !keys.contains_key(&active_key_id) {
            bail!("DATA_ENCRYPTION_ACTIVE_KEY_ID `{active_key_id}` não existe no keyring");
        }
        let blind_key = decode_key(blind_key_raw).context("BLIND_INDEX_KEY inválido")?;
        Ok(Self {
            keys,
            active_key_id,
            blind_key,
        })
    }

    pub fn active_key_id(&self) -> &str {
        &self.active_key_id
    }

    fn cipher_for(&self, key_id: &str) -> Result<Aes256Gcm> {
        let key = self
            .keys
            .get(key_id)
            .ok_or_else(|| anyhow!("chave de criptografia `{key_id}` desconhecida"))?;
        Aes256Gcm::new_from_slice(key).map_err(|_| anyhow!("chave AES inválida"))
    }

    pub fn encrypt(&self, plaintext: &str, aad: &str) -> Result<String> {
        let cipher = self.cipher_for(&self.active_key_id)?;
        let mut nonce_bytes = [0u8; 12];
        getrandom::getrandom(&mut nonce_bytes).context("falha ao gerar nonce")?;
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(
                nonce,
                Payload {
                    msg: plaintext.as_bytes(),
                    aad: aad.as_bytes(),
                },
            )
            .map_err(|_| anyhow!("falha ao cifrar campo"))?;
        Ok(format!(
            "{FORMAT_VERSION}:{}:{}:{}",
            self.active_key_id,
            URL_SAFE_NO_PAD.encode(nonce_bytes),
            URL_SAFE_NO_PAD.encode(ciphertext)
        ))
    }

    pub fn decrypt(&self, encoded: &str, aad: &str) -> Result<String> {
        let mut parts = encoded.splitn(4, ':');
        let version = parts.next().unwrap_or_default();
        let key_id = parts.next().unwrap_or_default();
        let nonce_raw = parts.next().unwrap_or_default();
        let ciphertext_raw = parts.next().ok_or_else(|| anyhow!("ciphertext inválido"))?;
        if version != FORMAT_VERSION {
            bail!("versão de ciphertext não suportada: {version}");
        }
        let nonce_bytes = URL_SAFE_NO_PAD
            .decode(nonce_raw)
            .context("nonce do ciphertext inválido")?;
        if nonce_bytes.len() != 12 {
            bail!("nonce do ciphertext com tamanho inválido");
        }
        let ciphertext = URL_SAFE_NO_PAD
            .decode(ciphertext_raw)
            .context("ciphertext inválido")?;
        let cipher = self.cipher_for(key_id)?;
        let plaintext = cipher
            .decrypt(
                Nonce::from_slice(&nonce_bytes),
                Payload {
                    msg: &ciphertext,
                    aad: aad.as_bytes(),
                },
            )
            .map_err(|_| anyhow!("falha ao decifrar campo (chave/AAD incorretos ou dado corrompido)"))?;
        String::from_utf8(plaintext).context("campo decifrado não é UTF-8")
    }

    pub fn decrypt_opt(&self, encoded: Option<&str>, aad: &str) -> Result<Option<String>> {
        match encoded.map(str::trim).filter(|v| !v.is_empty()) {
            Some(value) => self.decrypt(value, aad).map(Some),
            None => Ok(None),
        }
    }

    pub fn blind_index(&self, namespace: &str, value: &str) -> String {
        let mut mac = <HmacSha256 as Mac>::new_from_slice(&self.blind_key)
            .expect("HMAC aceita chaves de qualquer tamanho");
        mac.update(namespace.as_bytes());
        mac.update(&[0]);
        mac.update(value.as_bytes());
        hex::encode(mac.finalize().into_bytes())
    }

    pub fn email_hash(&self, email: &str) -> String {
        self.blind_index("email", &email.trim().to_ascii_lowercase())
    }

    pub fn subject_hash(&self, provider: &str, subject: &str) -> String {
        self.blind_index("oauth-subject", &format!("{provider}\0{subject}"))
    }

    pub fn stripe_customer_hash(&self, customer_id: &str) -> String {
        self.blind_index("stripe-customer", customer_id)
    }

    pub fn stripe_session_hash(&self, session_id: &str) -> String {
        self.blind_index("stripe-checkout-session", session_id)
    }

    pub fn stripe_payment_intent_hash(&self, payment_intent: &str) -> String {
        self.blind_index("stripe-payment-intent", payment_intent)
    }

    pub fn ip_hash(&self, ip: &str) -> String {
        self.blind_index("audit-ip", ip)
    }

    fn user_email_aad(user_id: Uuid) -> String {
        format!("users:{user_id}:email")
    }

    pub fn encrypt_user_email(&self, user_id: Uuid, email: &str) -> Result<String> {
        self.encrypt(email, &Self::user_email_aad(user_id))
    }

    pub fn decrypt_user_email(&self, user_id: Uuid, encoded: &str) -> Result<String> {
        self.decrypt(encoded, &Self::user_email_aad(user_id))
    }

    fn user_name_aad(user_id: Uuid) -> String {
        format!("users:{user_id}:name")
    }

    pub fn encrypt_user_name(&self, user_id: Uuid, name: &str) -> Result<String> {
        self.encrypt(name, &Self::user_name_aad(user_id))
    }

    pub fn decrypt_user_name(&self, user_id: Uuid, encoded: &str) -> Result<String> {
        self.decrypt(encoded, &Self::user_name_aad(user_id))
    }

    fn stripe_customer_aad(user_id: Uuid) -> String {
        format!("users:{user_id}:stripe_customer_id")
    }

    pub fn encrypt_stripe_customer(&self, user_id: Uuid, customer_id: &str) -> Result<String> {
        self.encrypt(customer_id, &Self::stripe_customer_aad(user_id))
    }

    pub fn decrypt_stripe_customer(&self, user_id: Uuid, encoded: &str) -> Result<String> {
        self.decrypt(encoded, &Self::stripe_customer_aad(user_id))
    }

    pub fn encrypt_identity_email(&self, identity_id: Uuid, email: &str) -> Result<String> {
        self.encrypt(email, &format!("user_identities:{identity_id}:email"))
    }

    pub fn encrypt_login_verifier(&self, state_hash: &str, verifier: &str) -> Result<String> {
        self.encrypt(verifier, &format!("oauth_login_states:{state_hash}:code_verifier"))
    }

    pub fn decrypt_login_verifier(&self, state_hash: &str, encoded: &str) -> Result<String> {
        self.decrypt(
            encoded,
            &format!("oauth_login_states:{state_hash}:code_verifier"),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_and_rejects_wrong_aad_or_tampering() {
        let crypto = Crypto::for_tests();
        let user_id = Uuid::new_v4();
        let encrypted = crypto.encrypt_user_email(user_id, "alice@example.com").unwrap();
        assert!(!encrypted.contains("alice"));
        assert_eq!(
            crypto.decrypt_user_email(user_id, &encrypted).unwrap(),
            "alice@example.com"
        );
        assert!(crypto
            .decrypt_user_email(Uuid::new_v4(), &encrypted)
            .is_err());
        let mut tampered = encrypted.clone();
        tampered.push('A');
        assert!(crypto.decrypt_user_email(user_id, &tampered).is_err());
    }

    #[test]
    fn blind_index_is_stable_normalized_and_keyed() {
        let crypto = Crypto::for_tests();
        assert_eq!(
            crypto.email_hash("Alice@Example.com "),
            crypto.email_hash("alice@example.com")
        );
        assert_ne!(crypto.email_hash("alice@example.com"), "alice@example.com");
        let other = Crypto::from_env_strings(
            &format!("other:{}", URL_SAFE_NO_PAD.encode([7u8; 32])),
            None,
            &URL_SAFE_NO_PAD.encode([9u8; 32]),
        )
        .unwrap();
        assert_ne!(
            crypto.email_hash("alice@example.com"),
            other.email_hash("alice@example.com")
        );
    }
}
