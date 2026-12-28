//! OS keychain access for the Composio project key.
//!
//! The keychain is optional: when no backend is available (headless Linux,
//! locked store, missing D-Bus) callers fall back to `<app-data>/secrets.json`
//! and surface a localized warning. `NoEntry` is a normal "not stored yet".

use std::sync::Mutex;
use std::sync::OnceLock;

use keyring::Entry;

const SERVICE: &str = "com.zylara.composio";
const ACCOUNT: &str = "project-api-key";
const DISABLE_ENV: &str = "ZYLARA_COMPOSIO_KEYCHAIN";
const ZYLARA_SERVICE: &str = "com.zylara.zylaraai";
const ZYLARA_ACCOUNT: &str = "session-tokens";
const ZYLARA_DISABLE_ENV: &str = "ZYLARA_ACCOUNT_KEYCHAIN";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KeychainError {
    Disabled,
    NoEntry,
    Unavailable(String),
}

impl std::fmt::Display for KeychainError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Disabled => write!(formatter, "keychain disabled"),
            Self::NoEntry => write!(formatter, "no keychain entry"),
            Self::Unavailable(error) => write!(formatter, "keychain unavailable: {error}"),
        }
    }
}

impl std::error::Error for KeychainError {}

static TEST_DISABLED: OnceLock<Mutex<bool>> = OnceLock::new();

/// Test-only override. Production uses the `ZYLARA_COMPOSIO_KEYCHAIN=off`
/// environment variable to force the file fallback in headless builds.
pub fn set_disabled_for_tests(disabled: bool) {
    *TEST_DISABLED
        .get_or_init(|| Mutex::new(false))
        .lock()
        .expect("test mutex") = disabled;
}

fn disabled() -> bool {
    let env_disabled = std::env::var(DISABLE_ENV)
        .map(|value| matches!(value.as_str(), "off" | "0" | "false"))
        .unwrap_or(false);
    env_disabled
        || TEST_DISABLED
            .get()
            .map(|slot| *slot.lock().expect("test mutex"))
            .unwrap_or(false)
}

fn env_disabled(name: &str) -> bool {
    std::env::var(name)
        .map(|value| matches!(value.as_str(), "off" | "0" | "false"))
        .unwrap_or(false)
}

fn test_disabled() -> bool {
    TEST_DISABLED
        .get()
        .map(|slot| *slot.lock().expect("test mutex"))
        .unwrap_or(false)
}

fn entry(service: &str, account: &str) -> Result<Entry, KeychainError> {
    Entry::new(service, account).map_err(|error| KeychainError::Unavailable(error.to_string()))
}

fn entry_for_composio() -> Result<Entry, KeychainError> {
    if disabled() {
        return Err(KeychainError::Disabled);
    }
    entry(SERVICE, ACCOUNT)
}

fn entry_for_zylara() -> Result<Entry, KeychainError> {
    if env_disabled(ZYLARA_DISABLE_ENV) || test_disabled() {
        return Err(KeychainError::Disabled);
    }
    entry(ZYLARA_SERVICE, ZYLARA_ACCOUNT)
}

/// One-time backend probe used to populate `ComposioStatus.keychainWarning`.
pub fn availability() -> Result<(), String> {
    if disabled() {
        return Err("disabled".to_string());
    }
    match Entry::store_status() {
        Ok(()) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn read_entry(entry: &Entry) -> Result<Option<String>, KeychainError> {
    match entry.get_password() {
        Ok(password) => Ok(Some(password)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(KeychainError::Unavailable(error.to_string())),
    }
}

fn write_entry(entry: &Entry, value: &str) -> Result<(), KeychainError> {
    entry.set_password(value).map_err(|error| {
        if matches!(error, keyring::Error::NoEntry) {
            KeychainError::NoEntry
        } else {
            KeychainError::Unavailable(error.to_string())
        }
    })
}

fn delete_entry(entry: &Entry) -> Result<(), KeychainError> {
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(KeychainError::Unavailable(error.to_string())),
    }
}

pub fn get() -> Result<Option<String>, KeychainError> {
    read_entry(&entry_for_composio()?)
}

pub fn set(key: &str) -> Result<(), KeychainError> {
    write_entry(&entry_for_composio()?, key)
}

pub fn delete() -> Result<(), KeychainError> {
    delete_entry(&entry_for_composio()?)
}

/// ZylaraAI account tokens (access + refresh) stored in the OS keychain.
pub fn get_zylara_tokens() -> Result<Option<String>, KeychainError> {
    read_entry(&entry_for_zylara()?)
}

pub fn set_zylara_tokens(value: &str) -> Result<(), KeychainError> {
    write_entry(&entry_for_zylara()?, value)
}

pub fn delete_zylara_tokens() -> Result<(), KeychainError> {
    delete_entry(&entry_for_zylara()?)
}
