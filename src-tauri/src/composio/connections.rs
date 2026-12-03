//! Toolkit slug validation shared by the link command and future tools.

use anyhow::{bail, Result};

/// Composio toolkit slugs are short lowercase identifiers. Validating before
/// interpolation keeps a user-supplied string out of a REST path.
pub fn validate_toolkit(slug: &str) -> Result<()> {
    let length = slug.chars().count();
    if length == 0 || length > 64 {
        bail!("{}", crate::i18n::t("composio.errors.invalidToolkit"));
    }
    if !slug
        .chars()
        .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '_' || ch == '-')
    {
        bail!("{}", crate::i18n::t("composio.errors.invalidToolkit"));
    }
    Ok(())
}

/// App tool slugs use the `{TOOLKIT}_{ACTION}` uppercase form, unlike the
/// lowercase toolkit slugs used by the connection endpoints.
pub fn validate_tool_slug(slug: &str) -> Result<()> {
    let length = slug.chars().count();
    if length == 0 || length > 128 {
        bail!("{}", crate::i18n::t("composio.errors.invalidToolkit"));
    }
    if !slug
        .chars()
        .all(|ch| ch.is_ascii_uppercase() || ch.is_ascii_digit() || ch == '_')
    {
        bail!("{}", crate::i18n::t("composio.errors.invalidToolkit"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_realistic_slugs_and_rejects_path_traversal() {
        for slug in ["gmail", "googlesheets", "github", "linkedin_sales"] {
            assert!(validate_toolkit(slug).is_ok(), "{slug}");
        }
        for slug in ["", "../gmail", "GMAIL", "git hub", &"a".repeat(65)] {
            assert!(validate_toolkit(slug).is_err(), "{slug}");
        }
    }

    #[test]
    fn accepts_tool_slugs_and_rejects_lowercase_or_injected_paths() {
        for slug in ["GMAIL_FETCH_EMAILS", "COMPOSIO_SEARCH_TOOLS", "A1_B2"] {
            assert!(validate_tool_slug(slug).is_ok(), "{slug}");
        }
        for slug in ["gmail", "../GMAIL", "GMAIL FETCH", ""] {
            assert!(validate_tool_slug(slug).is_err(), "{slug}");
        }
    }
}
