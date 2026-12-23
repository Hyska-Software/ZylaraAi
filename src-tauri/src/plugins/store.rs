//! Signed plugin store: registry parsing, cache, updates, rollback and
//! revocation checks.
//!
//! The registry is a signed JSON document. The signature identifies the
//! registry publisher; it is pinned on first use just like plugin publisher
//! keys. Index metadata is advisory: the package itself must still carry a
//! valid publisher signature.

use std::collections::{BTreeMap, HashSet};

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::signature::{RegistrySignature, VerifiedKey};
use super::{permissions, PluginManager, PluginUpdateInfo};
use crate::update::version;

pub const REGISTRY_SCHEMA_VERSION: u32 = 1;
const MAX_REGISTRY_BYTES: usize = 4 * 1024 * 1024;
const CACHE_TTL_MS: i64 = 15 * 60 * 1000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryIndex {
    pub schema_version: u32,
    pub name: String,
    #[serde(default)]
    pub generated_at: String,
    #[serde(default)]
    pub plugins: Vec<RegistryPlugin>,
    #[serde(default)]
    pub revoked: Vec<RevokedPlugin>,
    #[serde(default)]
    pub signature: Option<RegistrySignature>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryPlugin {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default = "default_api_version")]
    pub api_version: u32,
    pub publisher: RegistryPublisher,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub homepage: Option<String>,
    pub package_url: String,
    #[serde(default)]
    pub package_sha256: Option<String>,
    #[serde(default)]
    pub package_size: Option<u64>,
    #[serde(default)]
    pub min_app_version: Option<String>,
    #[serde(default = "default_channel")]
    pub channel: String,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub yanked: bool,
    #[serde(default)]
    pub published_at: Option<String>,
    /// Set by the host on store views so multi-registry installs can show the
    /// origin. Absent from the signed registry document.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub registry_url: String,
    /// SHA-256 fingerprint of `publisher.publicKey`, set by the host.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_fingerprint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryPublisher {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub key_id: String,
    #[serde(default)]
    pub public_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevokedPlugin {
    pub id: String,
    pub version: String,
    #[serde(default)]
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginStoreView {
    pub plugins: Vec<RegistryPlugin>,
    pub revoked: Vec<RevokedPlugin>,
    pub source_url: String,
    pub fetched_at: i64,
    pub registry_name: String,
    pub signature_key_id: Option<String>,
}

fn default_api_version() -> u32 {
    1
}

fn default_channel() -> String {
    "stable".to_string()
}

/// Registry key/integrity errors must surface to the UI (key-rotation dialog)
/// instead of being silently hidden by another registry or a fallback version.
fn is_hard_registry_error(error: &anyhow::Error) -> bool {
    let message = format!("{error:#}");
    [
        "PLUGIN_REGISTRY_KEY_CHANGED",
        "PLUGIN_REGISTRY_KEY_REVOKED",
        "PLUGIN_REGISTRY_INVALID",
        "PLUGIN_REGISTRY_UNSIGNED",
        "PLUGIN_REGISTRY_SIGNATURE_INVALID",
    ]
    .iter()
    .any(|code| message.contains(code))
}

/// Only transport-level package download failures are safe to retry against
/// another registry candidate. Signature/hash/revocation/consent errors are
/// hard failures and must never silently downgrade to an older version.
fn is_retryable_package_error(error: &anyhow::Error) -> bool {
    let message = format!("{error:#}");
    message.contains("PLUGIN_PACKAGE_HTTP: download failed")
        || message.contains("PLUGIN_PACKAGE_HTTP: stream failed")
        || message.contains("PLUGIN_PACKAGE_URL: cannot resolve host")
        || message.contains("PLUGIN_PACKAGE_URL: host did not resolve")
        || message.contains("PLUGIN_PACKAGE_URL: host resolution timed out")
}

fn candidate_app_compatible(candidate: &RegistryPlugin) -> bool {
    !candidate
        .min_app_version
        .as_deref()
        .is_some_and(|minimum| version::is_newer(minimum, env!("CARGO_PKG_VERSION")))
}

/// Splits the configured registry setting into independent signed registries.
/// Commas/newlines/semicolons let enterprises combine an official registry with
/// a company mirror without changing the settings schema.
pub fn registry_urls(raw: &str) -> Vec<String> {
    let mut urls = Vec::new();
    for part in raw.split(|character: char| {
        character == ',' || character == ';' || character == '\n' || character == '\r'
    }) {
        let part = part.trim();
        if !part.is_empty() && !urls.iter().any(|existing| existing == part) {
            urls.push(part.to_string());
        }
    }
    urls
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut digest = Sha256::new();
    digest.update(bytes);
    let hash = digest.finalize();
    let mut out = String::with_capacity(64);
    for byte in hash {
        use std::fmt::Write as _;
        let _ = write!(out, "{byte:02x}");
    }
    out
}

fn publisher_fingerprint(public_key: &str) -> Option<String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(public_key.trim())
        .ok()?;
    (bytes.len() == 32).then(|| super::signature::key_fingerprint(&bytes))
}

fn valid_semver_prefix(version: &str) -> bool {
    let core = version.split(['-', '+']).next().unwrap_or("");
    let parts: Vec<&str> = core.split('.').collect();
    parts.len() == 3
        && parts.iter().all(|part| {
            !part.is_empty()
                && part.bytes().all(|byte| byte.is_ascii_digit())
                && !(part.len() > 1 && part.starts_with('0'))
        })
}

fn valid_sha256_hex(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// Structural validation applied to a signed registry before its key is pinned
/// or any revocation/update is derived from it.
fn validate_registry_index(index: &RegistryIndex) -> Result<()> {
    if index.schema_version != REGISTRY_SCHEMA_VERSION {
        bail!(
            "PLUGIN_REGISTRY_UNSUPPORTED: schemaVersion {}",
            index.schema_version
        );
    }
    let limits = super::contract::limits();
    let mut ids = HashSet::new();
    for plugin in &index.plugins {
        super::manifest::validate_plugin_id(&plugin.id)
            .with_context(|| format!("registry plugin `{}`", plugin.id))?;
        if !ids.insert(plugin.id.as_str()) {
            bail!("PLUGIN_REGISTRY_INVALID: duplicate plugin id `{}`", plugin.id);
        }
        if plugin.name.trim().is_empty() {
            bail!("PLUGIN_REGISTRY_INVALID: `{}` has no name", plugin.id);
        }
        if !valid_semver_prefix(&plugin.version) {
            bail!(
                "PLUGIN_REGISTRY_INVALID: `{}` has invalid version `{}`",
                plugin.id,
                plugin.version
            );
        }
        if plugin.package_url.trim().is_empty() {
            bail!("PLUGIN_REGISTRY_INVALID: `{}` has no packageUrl", plugin.id);
        }
        let Some(hash) = plugin.package_sha256.as_deref() else {
            bail!(
                "PLUGIN_REGISTRY_INVALID: `{}` has no packageSha256",
                plugin.id
            );
        };
        if !valid_sha256_hex(hash.trim()) {
            bail!(
                "PLUGIN_REGISTRY_INVALID: `{}` has an invalid packageSha256",
                plugin.id
            );
        }
        if plugin
            .package_size
            .is_some_and(|size| size > limits.trusted_package_bytes)
        {
            bail!(
                "PLUGIN_REGISTRY_INVALID: `{}` exceeds the package size limit",
                plugin.id
            );
        }
        if !matches!(plugin.channel.as_str(), "stable" | "beta") {
            bail!(
                "PLUGIN_REGISTRY_INVALID: `{}` has invalid channel `{}`",
                plugin.id,
                plugin.channel
            );
        }
        if plugin
            .min_app_version
            .as_deref()
            .is_some_and(|minimum| !minimum.is_empty() && !valid_semver_prefix(minimum))
        {
            bail!(
                "PLUGIN_REGISTRY_INVALID: `{}` has invalid minAppVersion",
                plugin.id
            );
        }
        if plugin.publisher.id.trim().is_empty() || plugin.publisher.name.trim().is_empty() {
            bail!("PLUGIN_REGISTRY_INVALID: `{}` has an invalid publisher", plugin.id);
        }
        let public_key = plugin.publisher.public_key.trim();
        let key_len = {
            use base64::Engine as _;
            base64::engine::general_purpose::STANDARD
                .decode(public_key)
                .ok()
                .map(|bytes| bytes.len())
        };
        if public_key.is_empty() || key_len != Some(32) {
            bail!(
                "PLUGIN_REGISTRY_INVALID: `{}` has an invalid publisher publicKey",
                plugin.id
            );
        }
        permissions::validate_declared(&plugin.permissions).with_context(|| {
            format!("PLUGIN_REGISTRY_INVALID: `{}` permissions", plugin.id)
        })?;
    }
    for revoked in &index.revoked {
        super::manifest::validate_plugin_id(&revoked.id)
            .with_context(|| format!("registry revoked plugin `{}`", revoked.id))?;
        if !valid_semver_prefix(&revoked.version) {
            bail!(
                "PLUGIN_REGISTRY_INVALID: revoked `{}` has invalid version `{}`",
                revoked.id,
                revoked.version
            );
        }
    }
    Ok(())
}

fn cache_json_valid(body: &str) -> bool {
    serde_json::from_str::<Value>(body).is_ok()
}

fn resolve_package_url(registry_url: &str, package_url: &str) -> Result<String> {
    if package_url.contains("://") || std::path::Path::new(package_url).is_absolute() {
        return Ok(package_url.to_string());
    }
    let local = registry_url
        .strip_prefix("file://")
        .map(std::path::PathBuf::from)
        .or_else(|| {
            (!registry_url.contains("://")).then(|| std::path::PathBuf::from(registry_url))
        });
    if let Some(path) = local {
        let parent = path.parent().unwrap_or_else(|| std::path::Path::new("."));
        return Ok(parent.join(package_url).to_string_lossy().to_string());
    }
    let base = url::Url::parse(registry_url).context("invalid registry URL")?;
    Ok(base.join(package_url).context("invalid package URL")?.to_string())
}

impl PluginManager {
    async fn load_registry(&self, url: &str, force: bool) -> Result<(RegistryIndex, PluginStoreView, VerifiedKey)> {
        self.load_registry_with_rotation(url, force, false).await
    }

    /// Explicit, user-confirmed rotation of the key pinned to a registry URL.
    /// The caller must echo the exact registry URL as confirmation.
    pub async fn rotate_registry_key(
        &self,
        url: &str,
        confirmation: &str,
    ) -> Result<PluginStoreView> {
        let url = url.trim();
        if url.is_empty() {
            bail!("PLUGIN_REGISTRY_NOT_CONFIGURED: set a registry URL in Settings → Plugins");
        }
        if confirmation.trim() != url {
            bail!(
                "PLUGIN_REGISTRY_ROTATION_UNCONFIRMED: type the registry URL to confirm the key rotation"
            );
        }
        let (_, view, _) = self.load_registry_with_rotation(url, true, true).await?;
        Ok(view)
    }

    async fn load_registry_with_rotation(
        &self,
        url: &str,
        force: bool,
        allow_registry_rotation: bool,
    ) -> Result<(RegistryIndex, PluginStoreView, VerifiedKey)> {
        let url = url.trim();
        if url.is_empty() {
            bail!("PLUGIN_REGISTRY_NOT_CONFIGURED: set a registry URL in Settings → Plugins");
        }
        let cache_key = format!("registry:{url}");
        let cached = self.db().plugin_store_cache_get(&cache_key)?;
        let now = crate::domain::now_ms();
        let (raw, etag, fetched_at) = if let Some((cached_etag, body, cached_at)) = cached {
            if !force && now.saturating_sub(cached_at) < CACHE_TTL_MS {
                if cache_json_valid(&body) {
                    (body, cached_etag, cached_at)
                } else {
                    // A corrupt cache is ignored, never trusted as an index.
                    self.fetch_registry(url, None).await?
                }
            } else {
                match self.fetch_registry(url, cached_etag.as_deref()).await {
                    Ok(fresh) => fresh,
                    Err(error) if !force && cache_json_valid(&body) => {
                        // Offline/stale registry: keep the signed cached index
                        // usable instead of blocking the store. Signature and
                        // publisher pinning are still verified below.
                        eprintln!("zylara: plugin registry offline, using cache: {error:#}");
                        (body, cached_etag, cached_at)
                    }
                    Err(error) => return Err(error),
                }
            }
        } else {
            self.fetch_registry(url, None).await?
        };
        if raw.len() > MAX_REGISTRY_BYTES {
            bail!("PLUGIN_REGISTRY_INVALID: registry exceeds 4 MiB");
        }
        let mut value: Value = serde_json::from_str(&raw)
            .context("PLUGIN_REGISTRY_INVALID: registry is not valid JSON")?;
        let signature_value = value
            .get("signature")
            .cloned()
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_REGISTRY_UNSIGNED: registry has no signature"))?;
        let signature: RegistrySignature = serde_json::from_value(signature_value)
            .context("PLUGIN_REGISTRY_INVALID: signature block is invalid")?;
        if let Some(object) = value.as_object_mut() {
            object.remove("signature");
        }
        let canonical = super::signature::canonical_json_bytes(&value)?;
        let verified = super::signature::verify_registry(&canonical, &signature)
            .context("PLUGIN_REGISTRY_SIGNATURE_INVALID: registry signature does not match")?;
        let registry_publisher = format!("registry:{url}");
        // Trust-on-first-use is per registry URL, not per `(url, keyId)`: a new
        // index signed with a different key id must not silently pin a new key.
        // Pinning/rotation only happens after the whole index validates below.
        let pinned = self.db().plugin_publisher_keys(&registry_publisher)?;
        let mut needs_pin = false;
        let mut needs_rotation = false;
        if let Some(existing) = pinned
            .iter()
            .find(|key| key.key_id == verified.key_id)
        {
            if existing.revoked {
                bail!(
                    "PLUGIN_REGISTRY_KEY_REVOKED: registry `{url}` key `{}` was revoked",
                    verified.key_id
                );
            }
            if existing.public_key != verified.public_key {
                if !allow_registry_rotation {
                    bail!("PLUGIN_REGISTRY_KEY_CHANGED: registry key is not the pinned key");
                }
                needs_rotation = true;
            }
        } else if let Some(existing) = pinned.first() {
            if !allow_registry_rotation {
                let rotated_same_key = existing.public_key == verified.public_key;
                bail!(
                    "PLUGIN_REGISTRY_KEY_CHANGED: registry `{url}` is pinned to key `{}`; the index is signed by `{}` ({})",
                    existing.key_id,
                    verified.key_id,
                    if rotated_same_key { "same key material" } else { "different key material" }
                );
            }
            needs_rotation = true;
        } else {
            needs_pin = true;
        }
        let index: RegistryIndex =
            serde_json::from_value(value).context("PLUGIN_REGISTRY_INVALID: registry shape")?;
        validate_registry_index(&index)?;
        if needs_rotation {
            self.db().plugin_rotate_publisher_key(
                &registry_publisher,
                &verified.key_id,
                &verified.public_key,
                &verified.fingerprint,
            )?;
        } else if needs_pin {
            self.db().plugin_pin_publisher(
                &registry_publisher,
                &verified.key_id,
                &verified.public_key,
                &verified.fingerprint,
            )?;
        }
        self.apply_revocations(&index)?;
        let view = PluginStoreView {
            plugins: index
                .plugins
                .iter()
                .cloned()
                .map(|mut plugin| {
                    plugin.registry_url = url.to_string();
                    plugin.key_fingerprint =
                        publisher_fingerprint(&plugin.publisher.public_key);
                    plugin
                })
                .collect(),
            revoked: index.revoked.clone(),
            source_url: url.to_string(),
            fetched_at,
            registry_name: index.name.clone(),
            signature_key_id: Some(verified.key_id.clone()),
        };
        let _ = self.db().plugin_store_cache_set(&cache_key, etag.as_deref(), &raw);
        Ok((index, view, verified))
    }

    async fn fetch_registry(
        &self,
        url: &str,
        etag: Option<&str>,
    ) -> Result<(String, Option<String>, i64)> {
        let now = crate::domain::now_ms();
        let local = if let Some(path) = url.strip_prefix("file://") {
            Some(std::path::PathBuf::from(path))
        } else if !url.contains("://") && self.options().dev_mode {
            Some(std::path::PathBuf::from(url))
        } else {
            None
        };
        if let Some(path) = local {
            if !self.options().dev_mode {
                bail!("PLUGIN_REGISTRY_LOCAL_BLOCKED: enable developer mode for local registries");
            }
            let metadata = std::fs::metadata(&path)
                .with_context(|| format!("cannot read registry {}", path.display()))?;
            if metadata.len() > MAX_REGISTRY_BYTES as u64 {
                bail!("PLUGIN_REGISTRY_INVALID: registry exceeds 4 MiB");
            }
            let raw = std::fs::read_to_string(&path)
                .with_context(|| format!("cannot read registry {}", path.display()))?;
            if raw.len() > MAX_REGISTRY_BYTES {
                bail!("PLUGIN_REGISTRY_INVALID: registry exceeds 4 MiB");
            }
            return Ok((raw, None, now));
        }
        let parsed = url::Url::parse(url)
            .with_context(|| format!("PLUGIN_REGISTRY_INVALID: invalid URL `{url}`"))?;
        if parsed.scheme() != "https" {
            bail!("PLUGIN_REGISTRY_INVALID: registry URL must use https");
        }
        // The registry download uses the same SSRF-hardened fetch as packages:
        // no automatic redirects, DNS pin per hop and private/loopback blocked.
        let fetched = super::rpc::fetch_url(
            url,
            MAX_REGISTRY_BYTES,
            std::time::Duration::from_secs(20),
            etag,
        )
        .await
        .context("registry request failed")?;
        if fetched.status == 304 {
            if let Some((etag, body, fetched_at)) = self
                .db()
                .plugin_store_cache_get(&format!("registry:{url}"))?
            {
                return Ok((body, fetched.etag.or(etag), fetched_at));
            }
            bail!("PLUGIN_REGISTRY_INVALID: 304 without cache");
        }
        let etag = fetched.etag;
        let body = String::from_utf8(fetched.body).context("registry is not UTF-8")?;
        if body.len() > MAX_REGISTRY_BYTES {
            bail!("PLUGIN_REGISTRY_INVALID: registry exceeds 4 MiB");
        }
        Ok((body, etag, now))
    }

    pub async fn store_view(&self, url: &str, force: bool) -> Result<PluginStoreView> {
        let urls = registry_urls(url);
        if urls.is_empty() {
            bail!("PLUGIN_REGISTRY_NOT_CONFIGURED: set a registry URL in Settings → Plugins");
        }
        if urls.len() == 1 {
            let (_, view, _) = self.load_registry(&urls[0], force).await?;
            return Ok(view);
        }
        let mut views = Vec::new();
        let mut last_error = None;
        for registry_url in &urls {
            match self.load_registry(registry_url, force).await {
                Ok((_, view, _)) => views.push(view),
                Err(error) => {
                    if is_hard_registry_error(&error) {
                        return Err(error);
                    }
                    last_error = Some(error);
                }
            }
        }
        let Some(first) = views.first() else {
            return Err(last_error.unwrap_or_else(|| anyhow::anyhow!("PLUGIN_REGISTRY_INVALID")));
        };
        let mut plugins: BTreeMap<String, RegistryPlugin> = BTreeMap::new();
        let mut revoked: BTreeMap<(String, String), RevokedPlugin> = BTreeMap::new();
        let mut fetched_at = 0;
        let mut registry_names = Vec::new();
        let mut signature_key_id = None;
        for view in &views {
            fetched_at = fetched_at.max(view.fetched_at);
            registry_names.push(view.registry_name.clone());
            signature_key_id = signature_key_id.or_else(|| view.signature_key_id.clone());
            for plugin in &view.plugins {
                let replace = match plugins.get(&plugin.id) {
                    None => true,
                    Some(current) => match (current.yanked, plugin.yanked) {
                        (true, false) => true,
                        (false, true) => false,
                        _ => version::is_newer(&plugin.version, &current.version),
                    },
                };
                if replace {
                    plugins.insert(plugin.id.clone(), plugin.clone());
                }
            }
            for entry in &view.revoked {
                revoked
                    .entry((entry.id.clone(), entry.version.clone()))
                    .or_insert_with(|| entry.clone());
            }
        }
        Ok(PluginStoreView {
            plugins: plugins.into_values().collect(),
            revoked: revoked.into_values().collect(),
            source_url: urls.join("\n"),
            fetched_at,
            registry_name: if registry_names.is_empty() {
                first.registry_name.clone()
            } else {
                registry_names.join(" + ")
            },
            signature_key_id,
        })
    }

    /// Only the `stable` channel is offered by default. Beta/dev builds require
    /// developer mode (there is no separate channel setting yet), so a stable
    /// user never receives a candidate the publisher marked as beta.
    fn channel_allowed(&self, channel: &str) -> bool {
        matches!(channel, "stable" | "beta") && (channel == "stable" || self.options().dev_mode)
    }

    pub async fn check_updates(&self, url: &str, force: bool) -> Result<Vec<PluginUpdateInfo>> {
        let urls = registry_urls(url);
        if urls.is_empty() {
            bail!("PLUGIN_REGISTRY_NOT_CONFIGURED: set a registry URL in Settings → Plugins");
        }
        let mut indexes: Vec<RegistryIndex> = Vec::new();
        let mut revoked: HashSet<(String, String)> = HashSet::new();
        let mut last_error = None;
        for registry_url in &urls {
            match self.load_registry(registry_url, force).await {
                Ok((index, _, _)) => {
                    for entry in &index.revoked {
                        revoked.insert((entry.id.clone(), entry.version.clone()));
                    }
                    indexes.push(index);
                }
                Err(error) => {
                    if is_hard_registry_error(&error) {
                        return Err(error);
                    }
                    last_error = Some(error);
                }
            }
        }
        if indexes.is_empty() {
            return Err(last_error.unwrap_or_else(|| anyhow::anyhow!("PLUGIN_REGISTRY_INVALID")));
        }
        let mut updates = Vec::new();
        for stored in self.db().plugin_list()? {
            // Evaluate every candidate across all registries, then pick the
            // highest one that is still eligible. A yanked/revoked top version
            // must not hide an older version that is safe to offer.
            let mut best: Option<&RegistryPlugin> = None;
            for index in &indexes {
                for candidate in index.plugins.iter().filter(|plugin| plugin.id == stored.id) {
                    if candidate.yanked
                        || self.is_revoked(index, &candidate.id, &candidate.version)
                        || revoked.contains(&(candidate.id.clone(), candidate.version.clone()))
                        || self
                            .db()
                            .plugin_revoked(&candidate.id, &candidate.version)?
                            .is_some()
                    {
                        continue;
                    }
                    if !version::is_newer(&candidate.version, &stored.version)
                        || !self.channel_allowed(&candidate.channel)
                        || !candidate_app_compatible(candidate)
                    {
                        continue;
                    }
                    if best.map_or(true, |current| {
                        version::is_newer(&candidate.version, &current.version)
                    }) {
                        best = Some(candidate);
                    }
                }
            }
            let Some(candidate) = best else {
                continue;
            };
            let current_grants = self.db().plugin_granted_permissions(&stored.id)?;
            let new_permissions = candidate
                .permissions
                .iter()
                .filter(|permission| !permissions::granted_any(&current_grants, permission))
                .cloned()
                .collect();
            updates.push(PluginUpdateInfo {
                plugin_id: stored.id.clone(),
                name: candidate.name.clone(),
                current_version: stored.version.clone(),
                latest_version: candidate.version.clone(),
                package_url: candidate.package_url.clone(),
                package_sha256: candidate.package_sha256.clone(),
                key_fingerprint: candidate
                    .key_fingerprint
                    .clone()
                    .or_else(|| publisher_fingerprint(&candidate.publisher.public_key)),
                permissions: candidate.permissions.clone(),
                new_permissions,
                yanked: candidate.yanked,
                channel: candidate.channel.clone(),
                summary: Some(candidate.summary.clone()),
            });
        }
        updates.sort_by(|left, right| left.plugin_id.cmp(&right.plugin_id));
        Ok(updates)
    }

    pub async fn install_from_registry(
        &self,
        url: &str,
        plugin_id: &str,
        granted_permissions: Option<Vec<String>>,
    ) -> Result<super::PluginRecord> {
        self.install_from_registry_with_rotation(url, plugin_id, granted_permissions, false)
            .await
    }

    pub async fn install_from_registry_with_rotation(
        &self,
        url: &str,
        plugin_id: &str,
        granted_permissions: Option<Vec<String>>,
        allow_key_rotation: bool,
    ) -> Result<super::PluginRecord> {
        let urls = registry_urls(url);
        if urls.is_empty() {
            bail!("PLUGIN_REGISTRY_NOT_CONFIGURED: set a registry URL in Settings → Plugins");
        }
        let mut last_error = None;
        let mut raw_candidates: Vec<(String, RegistryIndex, RegistryPlugin)> = Vec::new();
        for registry_url in &urls {
            match self.load_registry(registry_url, false).await {
                Ok((index, _, _)) => {
                    if let Some(candidate) = index
                        .plugins
                        .iter()
                        .find(|plugin| plugin.id == plugin_id)
                        .cloned()
                    {
                        raw_candidates.push((registry_url.clone(), index, candidate));
                    }
                }
                Err(error) => {
                    if is_hard_registry_error(&error) {
                        return Err(error);
                    }
                    last_error = Some(error);
                }
            }
        }
        // Filter eligibility across every registry before sorting, so a yanked
        // or revoked top version does not hide a lower eligible version and a
        // hard install error can never silently fall back to an older build.
        let mut candidates: Vec<(String, RegistryIndex, RegistryPlugin)> = Vec::new();
        for (registry_url, index, candidate) in raw_candidates {
            if candidate.yanked
                || self.is_revoked(&index, &candidate.id, &candidate.version)
                || self
                    .db()
                    .plugin_revoked(&candidate.id, &candidate.version)?
                    .is_some()
            {
                last_error = Some(anyhow::anyhow!(
                    "PLUGIN_REVOKED: `{}@{}` is yanked or revoked",
                    candidate.id,
                    candidate.version
                ));
                continue;
            }
            if !self.channel_allowed(&candidate.channel) {
                last_error = Some(anyhow::anyhow!(
                    "PLUGIN_CHANNEL_BLOCKED: `{}` is published on the `{}` channel",
                    candidate.id,
                    candidate.channel
                ));
                continue;
            }
            if !candidate_app_compatible(&candidate) {
                last_error = Some(anyhow::anyhow!(
                    "PLUGIN_INCOMPATIBLE: `{}@{}` requires a newer Zylara",
                    candidate.id,
                    candidate.version
                ));
                continue;
            }
            candidates.push((registry_url, index, candidate));
        }
        if candidates.is_empty() {
            if let Some(error) = last_error {
                return Err(error);
            }
            bail!("PLUGIN_NOT_FOUND: `{plugin_id}` is not in any configured registry");
        }
        candidates.sort_by(|left, right| {
            if version::is_newer(&left.2.version, &right.2.version) {
                std::cmp::Ordering::Less
            } else if version::is_newer(&right.2.version, &left.2.version) {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Equal
            }
        });
        let mut last_error = None;
        for (registry_url, index, candidate) in candidates {
            match self
                .install_registry_candidate(
                    &registry_url,
                    &index,
                    &candidate,
                    granted_permissions.clone(),
                    allow_key_rotation,
                )
                .await
            {
                Ok(record) => return Ok(record),
                Err(error) => {
                    if is_retryable_package_error(&error) {
                        last_error = Some(error);
                        continue;
                    }
                    // Signature, hash, revocation, channel or consent failures
                    // must surface; never downgrade to another registry version.
                    return Err(error);
                }
            }
        }
        if let Some(error) = last_error {
            return Err(error);
        }
        bail!("PLUGIN_NOT_FOUND: `{plugin_id}` is not in any configured registry")
    }

    async fn install_registry_candidate(
        &self,
        registry_url: &str,
        index: &RegistryIndex,
        candidate: &RegistryPlugin,
        granted_permissions: Option<Vec<String>>,
        allow_key_rotation: bool,
    ) -> Result<super::PluginRecord> {
        if candidate.yanked
            || self.is_revoked(index, &candidate.id, &candidate.version)
            || self
                .db()
                .plugin_revoked(&candidate.id, &candidate.version)?
                .is_some()
        {
            bail!("PLUGIN_REVOKED: this version is not installable");
        }
        if !self.channel_allowed(&candidate.channel) {
            bail!(
                "PLUGIN_CHANNEL_BLOCKED: `{}` is published on the `{}` channel",
                candidate.id,
                candidate.channel
            );
        }
        if candidate
            .min_app_version
            .as_deref()
            .is_some_and(|minimum| version::is_newer(minimum, env!("CARGO_PKG_VERSION")))
        {
            bail!("PLUGIN_INCOMPATIBLE: plugin requires a newer Zylara");
        }
        let bytes = self
            .download_package(
                &resolve_package_url(registry_url, &candidate.package_url)?,
                candidate.package_size,
            )
            .await?;
        // A registry install always pins the bytes: without a hash the download
        // is only protected by TLS to a host the user may not control.
        let Some(expected) = candidate.package_sha256.as_deref() else {
            bail!(
                "PLUGIN_REGISTRY_INVALID: entry for `{}` has no packageSha256",
                candidate.id
            );
        };
        let actual = sha256_hex(&bytes);
        if !expected.eq_ignore_ascii_case(&actual) {
            bail!("PLUGIN_PACKAGE_HASH_MISMATCH: registry hash does not match the download");
        }
        let package = super::package::read_bytes(&bytes, false)?;
        if package.manifest.id != candidate.id {
            bail!("PLUGIN_PUBLISHER_MISMATCH: package id does not match the registry entry");
        }
        if package.manifest.version != candidate.version {
            bail!("PLUGIN_VERSION_MISMATCH: package version does not match the registry entry");
        }
        // The package signature must belong to the registry publisher key,
        // checked before extraction so a failed update never disturbs the
        // installed version.
        if candidate.publisher.public_key.trim().is_empty() {
            bail!("PLUGIN_PUBLISHER_MISSING: registry entry has no publisher publicKey");
        }
        {
            use base64::Engine as _;
            let key = base64::engine::general_purpose::STANDARD
                .decode(candidate.publisher.public_key.trim())
                .context("registry publisher publicKey is invalid")?;
            let expected = super::signature::key_fingerprint(&key);
            if package
                .verified
                .as_ref()
                .map(|verified| verified.fingerprint.as_str())
                != Some(expected.as_str())
            {
                bail!("PLUGIN_PUBLISHER_MISMATCH: package was not signed by the registry publisher key");
            }
        }
        self.install_package_offloaded(
            package,
            super::InstallOptions {
                source: format!("store:{registry_url}"),
                allow_unsigned: false,
                granted_permissions,
            },
            allow_key_rotation,
        )
        .await
    }

    pub async fn update_from_registry(
        &self,
        url: &str,
        plugin_id: &str,
        granted_permissions: Option<Vec<String>>,
    ) -> Result<super::PluginRecord> {
        self.install_from_registry(url, plugin_id, granted_permissions).await
    }

    pub async fn update_from_registry_with_rotation(
        &self,
        url: &str,
        plugin_id: &str,
        granted_permissions: Option<Vec<String>>,
        allow_key_rotation: bool,
    ) -> Result<super::PluginRecord> {
        self.install_from_registry_with_rotation(
            url,
            plugin_id,
            granted_permissions,
            allow_key_rotation,
        )
        .await
    }

    async fn download_package(&self, url: &str, size_hint: Option<u64>) -> Result<Vec<u8>> {
        let local = if let Some(path) = url.strip_prefix("file://") {
            Some(std::path::PathBuf::from(path))
        } else if !url.contains("://") && self.options().dev_mode {
            Some(std::path::PathBuf::from(url))
        } else {
            None
        };
        if let Some(path) = local {
            if !self.options().dev_mode {
                bail!("PLUGIN_PACKAGE_URL: local packages require developer mode");
            }
            let metadata =
                std::fs::metadata(&path).with_context(|| format!("cannot read {}", path.display()))?;
            if metadata.len() > super::contract::limits().trusted_package_bytes {
                bail!("PLUGIN_PACKAGE_TOO_LARGE: package exceeds the limit");
            }
            return std::fs::read(&path)
                .with_context(|| format!("cannot read {}", path.display()));
        }
        let limit = super::contract::limits().trusted_package_bytes as usize;
        if size_hint.is_some_and(|size| size > limit as u64) {
            bail!("PLUGIN_PACKAGE_TOO_LARGE: registry advertises an oversized package");
        }
        super::rpc::fetch_package_bytes(url, limit, std::time::Duration::from_secs(120)).await
    }

    fn is_revoked(&self, index: &RegistryIndex, id: &str, version: &str) -> bool {
        index
            .revoked
            .iter()
            .any(|entry| entry.id == id && entry.version == version)
    }

    pub(crate) fn apply_revocations(&self, index: &RegistryIndex) -> Result<()> {
        let mut changed = false;
        for entry in &index.revoked {
            // Persist the revocation even when the plugin is not installed, so
            // a later re-enable or rollback can refuse the revoked version.
            self.db()
                .plugin_revocation_record(&entry.id, &entry.version, &entry.reason)?;
            if let Some(stored) = self.db().plugin_get(&entry.id)? {
                if stored.version == entry.version && stored.enabled {
                    self.db()
                        .plugin_set_enabled(&entry.id, false, Some("revoked"))?;
                    self.fail_pending_for(&entry.id, "PLUGIN_REVOKED: this version was revoked");
                    let _ = self.db().plugin_log(
                        &entry.id,
                        "error",
                        &format!("version {} was revoked: {}", entry.version, entry.reason),
                    );
                    let _ = self
                        .db()
                        .plugin_audit(&entry.id, "revocation", None, "disabled");
                    changed = true;
                }
            }
        }
        if changed {
            self.reload();
            self.emit_changed();
        }
        Ok(())
    }

    pub fn registry_url_from_settings(&self, url: &str) -> String {
        url.trim().to_string()
    }
}
