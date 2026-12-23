//! CSPRNG tokens, PKCE helpers and API key material.

use anyhow::Result;
use argon2::password_hash::rand_core::OsRng;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use sha2::{Digest, Sha256};

use crate::auth::sha256_hex;

pub struct GeneratedApiKey {
    pub plain: String,
    pub prefix: String,
    pub hash: String,
    pub last_four: String,
}

pub fn random_token(prefix: &str, bytes: usize) -> Result<String> {
    let mut buffer = vec![0_u8; bytes];
    getrandom::getrandom(&mut buffer)
        .map_err(|error| anyhow::anyhow!("falha ao obter entropia: {error}"))?;
    Ok(format!("{prefix}{}", URL_SAFE_NO_PAD.encode(buffer)))
}

pub fn pkce_challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

pub fn new_pkce() -> Result<(String, String)> {
    let verifier = random_token("", 64)?;
    let challenge = pkce_challenge(&verifier);
    Ok((verifier, challenge))
}

/// Generates `zyl_sk_<prefix>_<secret>`; only the prefix/last four/hash are stored.
pub fn generate_api_key() -> Result<GeneratedApiKey> {
    let mut prefix_bytes = [0_u8; 6];
    getrandom::getrandom(&mut prefix_bytes).map_err(|error| anyhow::anyhow!("entropia: {error}"))?;
    let prefix = hex::encode(prefix_bytes);
    let secret = random_token("", 32)?;
    let plain = format!("zyl_sk_{prefix}_{secret}");
    let last_four = plain
        .chars()
        .rev()
        .take(4)
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    Ok(GeneratedApiKey {
        hash: sha256_hex(&plain),
        plain,
        prefix,
        last_four,
    })
}

/// Ensures a salt can be generated even if a caller cannot use `OsRng` directly.
pub fn os_rng_available() -> bool {
    let _ = OsRng;
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_matches_rfc7636_vector() {
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(
            pkce_challenge(verifier),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn api_keys_are_unique_and_hashed() {
        let a = generate_api_key().unwrap();
        let b = generate_api_key().unwrap();
        assert_ne!(a.plain, b.plain);
        assert_ne!(a.prefix, b.prefix);
        assert_eq!(a.hash, sha256_hex(&a.plain));
        assert_eq!(a.plain.len(), 4 + 3 + 12 + 1 + 43);
        assert_eq!(a.last_four.len(), 4);
        assert!(a.plain.ends_with(&a.last_four));
    }
}
