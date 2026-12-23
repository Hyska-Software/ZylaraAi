//! Permission validation shared by install, UI contributions and the RPC broker.
//!
//! The renderer never decides a permission: it asks the backend, which checks
//! the persisted grants of the plugin. Capability errors use stable codes so the
//! UI can offer an actionable fix.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use anyhow::{bail, Result};

use super::contract;

/// Canonical host used by URL checks and `net:` grants: domains are lowercased
/// (trailing dot removed), IPv4 is normalized and IPv6 is accepted either as a
/// URL-bracketed literal (`[::1]`) or bare (`::1`) and normalized to its
/// unbracketed compressed form.
pub fn canonical_net_host(host: &str) -> Option<String> {
    let mut trimmed = host.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(inner) = trimmed
        .strip_prefix('[')
        .and_then(|value| value.strip_suffix(']'))
    {
        return inner.parse::<Ipv6Addr>().ok().map(|ip| ip.to_string());
    }
    if trimmed.contains(':') {
        return trimmed.parse::<Ipv6Addr>().ok().map(|ip| ip.to_string());
    }
    trimmed = trimmed.trim_end_matches('.');
    let lower = trimmed.to_ascii_lowercase();
    if lower.is_empty()
        || lower.len() > 253
        || lower.starts_with('.')
        || lower.ends_with('.')
        || lower.contains("..")
    {
        return None;
    }
    if lower.parse::<Ipv4Addr>().is_ok()
        || lower
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_'))
    {
        Some(lower)
    } else {
        None
    }
}

pub const ERR_PERMISSION_DENIED: &str = "PLUGIN_PERMISSION_DENIED";
pub const ERR_PERMISSION_UNKNOWN: &str = "PLUGIN_PERMISSION_UNKNOWN";

pub fn normalize_permissions(permissions: &[String]) -> Vec<String> {
    let mut values: Vec<String> = permissions
        .iter()
        .map(|permission| permission.trim().to_string())
        .filter(|permission| !permission.is_empty())
        .collect();
    values.sort();
    values.dedup();
    values
}

pub fn validate_declared(permissions: &[String]) -> Result<()> {
    for permission in permissions {
        let base = contract::permission_base(permission);
        // Reserved ids are intentionally not present in `permissions`, so this
        // check must come before `permission_known` to return the stable
        // PLUGIN_PERMISSION_RESERVED code.
        if contract::permission_reserved(permission) {
            bail!("PLUGIN_PERMISSION_RESERVED: `{base}` is not implemented by this host");
        }
        if !contract::permission_known(permission) {
            bail!("{ERR_PERMISSION_UNKNOWN}: `{permission}` is not a known permission");
        }
        let scoped = contract::permission_scoped(base);
        match permission.split_once(':') {
            Some((_, scope)) if scoped => validate_scope(base, scope)?,
            Some(_) => {
                bail!("{ERR_PERMISSION_UNKNOWN}: `{permission}` does not accept a scope");
            }
            None if scoped => {
                bail!("{ERR_PERMISSION_UNKNOWN}: scoped permission `{permission}` needs a scope");
            }
            None => {}
        }
    }
    Ok(())
}

/// Validates the scope part of a scoped permission against the contract. A
/// consent string must describe exactly what it grants: no `ui.slot:*`, no
/// `fs.read:*` for the whole disk and no host that is really a URL.
fn validate_scope(base: &str, scope: &str) -> Result<()> {
    let scope = scope.trim();
    if scope.is_empty() {
        bail!("{ERR_PERMISSION_UNKNOWN}: `{base}:` needs a scope");
    }
    if scope == "*" {
        if contract::permission_wildcard(base) {
            return Ok(());
        }
        bail!("{ERR_PERMISSION_UNKNOWN}: `{base}:*` is not allowed; declare the scope explicitly");
    }
    if contract::permission_wildcard(base) && scope.contains('*') {
        // `net:*.example.com` is the only nested wildcard: it names the exact
        // subdomain family the user consented to, unlike the bare `net:*`.
        let subdomain_family = contract::permission_scope_kind(base) == "host"
            && scope.starts_with("*.")
            && !scope[2..].contains('*');
        if !subdomain_family {
            bail!("{ERR_PERMISSION_UNKNOWN}: `{base}:{scope}` wildcards are only allowed as `{base}:*`");
        }
    }
    match contract::permission_scope_kind(base) {
        "id" => {
            let known = match base {
                "ui.slot" => {
                    contract::slot_ids().contains(&scope) && !contract::slot_reserved(scope)
                }
                "ui.override" => {
                    contract::component_spec(scope).is_some() && !contract::component_reserved(scope)
                }
                _ => false,
            };
            if !known {
                bail!("{ERR_PERMISSION_UNKNOWN}: `{scope}` is not a declared, non-reserved {base} id");
            }
        }
        "host" => {
            let wildcard = scope.starts_with("*.");
            let raw = scope.strip_prefix("*.").unwrap_or(scope);
            if raw.is_empty()
                || raw.starts_with('.')
                || raw.ends_with('.')
                || raw.contains("..")
                || raw.contains(['/', '\\', ' ', '@', '#', '?', '*'])
            {
                bail!("{ERR_PERMISSION_UNKNOWN}: `{base}:{scope}` is not a valid host");
            }
            let Some(host) = canonical_net_host(raw) else {
                bail!("{ERR_PERMISSION_UNKNOWN}: `{base}:{scope}` is not a valid host");
            };
            if wildcard && host.parse::<IpAddr>().is_ok() {
                bail!("{ERR_PERMISSION_UNKNOWN}: `{base}:{scope}` cannot wildcard an IP address");
            }
        }
        "path" => {
            validate_path_scope(base, scope)?;
        }
        "event" => {
            if !contract::contract()
                .events
                .iter()
                .any(|event| event.scope == scope)
            {
                bail!("{ERR_PERMISSION_UNKNOWN}: `{scope}` is not a declared event scope");
            }
        }
        _ => {
            bail!("{ERR_PERMISSION_UNKNOWN}: `{base}` has no declared scope kind");
        }
    }
    Ok(())
}

fn validate_path_scope(base: &str, scope: &str) -> Result<()> {
    let normalized = scope.replace('\\', "/");
    let absolute = normalized.starts_with('/')
        || (normalized.len() > 2
            && normalized.as_bytes()[1] == b':'
            && normalized.as_bytes()[2] == b'/');
    if !absolute {
        bail!("{ERR_PERMISSION_UNKNOWN}: `{base}:{scope}` must be an absolute path");
    }
    if normalized
        .split('/')
        .any(|segment| segment == ".." || segment == ".")
    {
        bail!("{ERR_PERMISSION_UNKNOWN}: `{base}:{scope}` must not contain `..`");
    }
    let rest = if normalized.starts_with('/') {
        normalized.trim_start_matches('/')
    } else {
        normalized.get(3..).unwrap_or("")
    };
    let segments = rest.split('/').filter(|part| !part.is_empty()).count();
    if segments == 0 || (segments == 1 && rest.contains(['*', '?', '[', '{'])) {
        bail!("{ERR_PERMISSION_UNKNOWN}: `{base}:{scope}` must point at a directory, not the root");
    }
    // Glob syntax is only allowed in the last segment, so a grant can never
    // silently cover a different tree (`C:/work/**/../..` style traps).
    let mut parts = rest.split('/').peekable();
    while let Some(part) = parts.next() {
        if part.contains(['*', '?', '[', '{']) && parts.peek().is_some() {
            bail!("{ERR_PERMISSION_UNKNOWN}: `{base}:{scope}` may only use a glob in the last segment");
        }
    }
    Ok(())
}

pub fn granted_any(grants: &[String], required: &str) -> bool {
    grants
        .iter()
        .any(|granted| contract::permission_matches(granted, required))
}

pub fn require(grants: &[String], required: &str) -> Result<()> {
    if granted_any(grants, required) {
        return Ok(());
    }
    bail!("{ERR_PERMISSION_DENIED}: `{required}` was not granted")
}

pub fn require_any(grants: &[String], required: &[&str]) -> Result<()> {
    if required.iter().any(|permission| granted_any(grants, permission)) {
        return Ok(());
    }
    bail!(
        "{ERR_PERMISSION_DENIED}: one of `{}` was not granted",
        required.join("`, `")
    )
}

/// `net:raw.githubusercontent.com` matches exactly that host, and
/// `net:*.example.com` matches its subdomains. A bare host never widens to its
/// subdomains: the consent dialog shows exactly what was declared.
pub fn net_host_allowed(grants: &[String], host: &str) -> bool {
    let Some(host) = canonical_net_host(host) else {
        return false;
    };
    grants.iter().any(|grant| {
        let Some(scope) = grant.strip_prefix("net:") else {
            return false;
        };
        if scope == "*" {
            return true;
        }
        if let Some(family) = scope.strip_prefix("*.") {
            let Some(family) = canonical_net_host(family) else {
                return false;
            };
            if family.parse::<IpAddr>().is_ok() {
                return false;
            }
            return host.ends_with(&format!(".{family}"));
        }
        let Some(scope) = canonical_net_host(scope) else {
            return false;
        };
        host == scope
    })
}

pub fn net_scope(grants: &[String]) -> Vec<String> {
    grants
        .iter()
        .filter_map(|grant| grant.strip_prefix("net:").map(str::to_string))
        .collect()
}

/// Scoped filesystem grants use glob patterns (`fs.read:C:/work/**`). The path
/// is compared after canonicalization by the caller so `..` and symlinks cannot
/// escape the granted pattern. There is no `fs.read:*` shortcut: a grant always
/// names the tree it covers.
pub fn fs_path_allowed(grants: &[String], base: &str, path: &std::path::Path) -> bool {
    let raw = path.to_string_lossy().replace('\\', "/");
    let normalized = if cfg!(windows) {
        raw.to_ascii_lowercase()
    } else {
        raw
    };
    grants.iter().any(|grant| {
        let Some(scope) = grant.strip_prefix(&format!("{base}:")) else {
            return false;
        };
        let scope = scope.trim();
        if scope.is_empty() || scope == "*" || scope == "**" {
            return false;
        }
        let scope = if cfg!(windows) {
            scope.replace('\\', "/").to_ascii_lowercase()
        } else {
            scope.replace('\\', "/")
        };
        globset::GlobBuilder::new(&scope)
            .literal_separator(true)
            .case_insensitive(cfg!(windows))
            .build()
            .map(|glob| glob.compile_matcher().is_match(&normalized))
            .unwrap_or(false)
    })
}

pub fn fs_scope(grants: &[String], base: &str) -> Vec<String> {
    grants
        .iter()
        .filter_map(|grant| grant.strip_prefix(&format!("{base}:")).map(str::to_string))
        .collect()
}

pub fn is_trusted_only(permission: &str) -> bool {
    contract::permission_trusted_only(contract::permission_base(permission))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scoped_net_grants_match_exactly_unless_the_scope_names_a_family() {
        let grants = vec!["net:github.com".to_string()];
        assert!(net_host_allowed(&grants, "github.com"));
        assert!(!net_host_allowed(&grants, "api.github.com"));
        assert!(!net_host_allowed(&grants, "evilgithub.com"));
        assert!(!net_host_allowed(&grants, "github.com.evil.example"));

        let family = vec!["net:*.github.com".to_string()];
        assert!(net_host_allowed(&family, "api.github.com"));
        assert!(net_host_allowed(&family, "raw.github.com"));
        assert!(!net_host_allowed(&family, "github.com"));
        assert!(!net_host_allowed(&family, "evilgithub.com"));

        assert!(net_host_allowed(&vec!["net:*".to_string()], "anywhere.example"));
    }

    #[test]
    fn subdomain_family_scopes_are_the_only_nested_net_wildcard() {
        assert!(validate_declared(&["net:*.example.com".to_string()]).is_ok());
        assert!(validate_declared(&["net:*.exa*mple.com".to_string()]).is_err());
        assert!(validate_declared(&["net:*.".to_string()]).is_err());
        assert!(validate_declared(&["net:*".to_string()]).is_ok());
    }

    #[test]
    fn ipv6_net_grants_use_canonical_host_form() {
        for grant in ["net:[2001:db8::1]", "net:2001:0db8::1"] {
            assert!(validate_declared(&[grant.to_string()]).is_ok(), "{grant}");
        }
        assert!(validate_declared(&["net:*.2001:db8::1".to_string()]).is_err());
        let grants = vec!["net:[2001:db8::1]".to_string()];
        assert!(net_host_allowed(&grants, "2001:db8::1"));
        assert!(net_host_allowed(&grants, "[2001:0db8::1]"));
        assert!(!net_host_allowed(&grants, "2001:db8::2"));
    }

    #[test]
    fn denied_capabilities_use_stable_codes() {
        let error = require(&[], "storage").expect_err("denied");
        assert!(error.to_string().starts_with(ERR_PERMISSION_DENIED));
        require(&["storage".to_string()], "storage").expect("granted");
    }

    #[test]
    fn install_validation_rejects_scoped_base_and_unknown_ids() {
        assert!(validate_declared(&["net".to_string()]).is_err());
        assert!(validate_declared(&["nope".to_string()]).is_err());
        assert!(validate_declared(&["net:api.github.com".to_string()]).is_ok());
    }

    #[test]
    fn install_validation_rejects_wildcards_that_widen_consent() {
        for permission in [
            "fs.read:*",
            "fs.write:**",
            "ui.slot:*",
            "ui.override:*",
            "events:*",
            "storage:x",
        ] {
            assert!(
                validate_declared(&[permission.to_string()]).is_err(),
                "{permission} must be rejected"
            );
        }
        assert!(validate_declared(&["net:*".to_string()]).is_ok());
        assert!(validate_declared(&["ui.slot:chat.composer.toolbar".to_string()]).is_ok());
        assert!(validate_declared(&["fs.read:C:/work/**".to_string()]).is_ok());
    }

    #[test]
    fn install_validation_rejects_bad_scopes() {
        for permission in [
            "ui.slot:naoexiste",
            "fs.read:relative/path",
            "fs.read:../evil/**",
            "fs.read:C:/**",
            "net:https://api.example.com/x",
            "events:nope",
        ] {
            assert!(
                validate_declared(&[permission.to_string()]).is_err(),
                "{permission} must be rejected"
            );
        }
    }

    #[test]
    fn whole_disk_grants_do_not_match() {
        let grants = vec!["fs.read:*".to_string()];
        assert!(!fs_path_allowed(&grants, "fs.read", std::path::Path::new("C:/Windows/system.ini")));
    }

    #[test]
    fn trusted_only_permissions_are_flagged() {
        for permission in [
            "ui.override:chat.welcome",
            "ui.shell",
            "unsafe.renderer",
            "secrets.read",
        ] {
            assert!(is_trusted_only(permission), "{permission}");
        }
        assert!(!is_trusted_only("ui.css.global"));
        assert!(!is_trusted_only("ui.nav"));
        assert!(!is_trusted_only("storage"));
    }

    #[test]
    fn scoped_fs_grants_match_globs_case_insensitively() {
        let grants = vec!["fs.read:C:/work/**".to_string()];
        assert!(fs_path_allowed(&grants, "fs.read", std::path::Path::new("C:/work/a.txt")));
        assert!(fs_path_allowed(
            &grants,
            "fs.read",
            std::path::Path::new("C:\\work\\nested\\a.txt")
        ));
        assert!(!fs_path_allowed(&grants, "fs.read", std::path::Path::new("C:/other/a.txt")));
        assert!(!fs_path_allowed(&grants, "fs.write", std::path::Path::new("C:/work/a.txt")));
    }
}
