//! Thin REST v3.1 client. All routes live here so a contract change touches
//! one file; tool registration and UI never build URLs.

use std::sync::Arc;
use std::time::Duration;

use anyhow::{anyhow, Result};
use serde_json::{json, Value};

use super::model::{optional_str, required_str};
use super::transport::ComposioTransport;
use crate::domain::{
    ComposioConnectionList, ComposioConnectionSummary, ComposioExecuteResult, ComposioStatus,
    ComposioToolkitSummary,
};

pub const API_BASE: &str = "https://backend.composio.dev/api/v3.1";

pub struct ComposioClient {
    transport: Arc<dyn ComposioTransport>,
    api_key: String,
}

impl ComposioClient {
    pub fn new(transport: Arc<dyn ComposioTransport>, api_key: String) -> Self {
        Self { transport, api_key }
    }

    /// Retries only idempotent GETs; no retry for `execute`/`link`, which can
    /// have side effects (a second call could send two emails).
    async fn request(
        &self,
        method: &str,
        path: &str,
        query: Vec<(String, String)>,
        body: Option<Value>,
        retry: bool,
    ) -> Result<Value> {
        for attempt in 0..3 {
            match self
                .transport
                .request(method, path, &query, body.clone(), Some(&self.api_key))
                .await
            {
                Ok(value) => return Ok(value),
                Err(error) => {
                    let message = error.to_string();
                    let code = message
                        .split_whitespace()
                        .next()
                        .unwrap_or_default()
                        .trim_end_matches(':');
                    let transient = super::model::is_retryable_code(code);
                    if !retry || !transient || attempt == 2 {
                        return Err(error);
                    }
                    let retry_after = message
                        .split("COMPOSIO_RETRY_AFTER_MS:")
                        .nth(1)
                        .and_then(|value| value.split_whitespace().next())
                        .and_then(|value| value.parse::<u64>().ok())
                        .unwrap_or(200 * (attempt as u64 + 1))
                        .min(5_000);
                    tokio::time::sleep(Duration::from_millis(retry_after)).await;
                }
            }
        }
        Err(anyhow!("COMPOSIO_RETRY_EXHAUSTED"))
    }

    pub async fn create_session(&self, user_id: &str) -> Result<String> {
        let value = self
            .request(
                "POST",
                "/tool_router/session",
                Vec::new(),
                Some(json!({ "user_id": user_id })),
                false,
            )
            .await?;
        required_str(&value, "session_id")
    }

    pub async fn list_session_tools(
        &self,
        session_id: &str,
        cursor: Option<&str>,
    ) -> Result<Value> {
        let mut query = vec![("limit".to_string(), "500".to_string())];
        if let Some(cursor) = cursor {
            query.push(("cursor".to_string(), cursor.to_string()));
        }
        self.request(
            "GET",
            &format!("/tool_router/session/{session_id}/tools"),
            query,
            None,
            true,
        )
        .await
    }

    pub async fn execute(
        &self,
        session_id: &str,
        tool_slug: &str,
        arguments: Value,
    ) -> Result<ComposioExecuteResult> {
        let value = self
            .request(
                "POST",
                &format!("/tool_router/session/{session_id}/execute"),
                Vec::new(),
                Some(json!({ "tool_slug": tool_slug, "arguments": arguments })),
                false,
            )
            .await?;
        serde_json::from_value(value).map_err(|error| anyhow!("COMPOSIO_INVALID_RESULT: {error}"))
    }

    pub async fn execute_meta(
        &self,
        session_id: &str,
        slug: &str,
        arguments: Value,
    ) -> Result<ComposioExecuteResult> {
        let value = self
            .request(
                "POST",
                &format!("/tool_router/session/{session_id}/execute_meta"),
                Vec::new(),
                Some(json!({ "slug": slug, "arguments": arguments })),
                false,
            )
            .await?;
        serde_json::from_value(value).map_err(|error| anyhow!("COMPOSIO_INVALID_RESULT: {error}"))
    }

    pub async fn link(&self, session_id: &str, toolkit: &str) -> Result<String> {
        let value = self
            .request(
                "POST",
                &format!("/tool_router/session/{session_id}/link"),
                Vec::new(),
                Some(json!({ "toolkit": toolkit })),
                false,
            )
            .await?;
        required_str(&value, "redirect_url")
            .or_else(|_| required_str(value.get("data").unwrap_or(&Value::Null), "redirect_url"))
    }

    pub async fn list_connections(
        &self,
        user_id: &str,
        cursor: Option<&str>,
    ) -> Result<ComposioConnectionList> {
        let mut query = vec![
            ("user_ids".to_string(), user_id.to_string()),
            ("limit".to_string(), "100".to_string()),
        ];
        if let Some(cursor) = cursor {
            query.push(("cursor".to_string(), cursor.to_string()));
        }
        let value = self
            .request("GET", "/connected_accounts", query, None, true)
            .await?;
        let items = value.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
        let mut out = Vec::with_capacity(items.len());
        for item in items {
            let toolkit = optional_str(item.get("toolkit").unwrap_or(&Value::Null), "slug")
                .unwrap_or_default();
            if toolkit.is_empty() {
                continue;
            }
            out.push(ComposioConnectionSummary {
                toolkit,
                status: optional_str(&item, "status").unwrap_or_default(),
                connected_account_id: required_str(&item, "id")?,
                alias: optional_str(&item, "alias"),
                word_id: optional_str(&item, "word_id"),
            });
        }
        Ok(ComposioConnectionList {
            items: out,
            next_cursor: optional_str(&value, "next_cursor"),
        })
    }

    /// Removes a connected account from Composio. It does not revoke the grant
    /// at the upstream provider (a separate endpoint).
    pub async fn delete_connection(&self, connected_account_id: &str) -> Result<()> {
        self.request(
            "DELETE",
            &format!("/connected_accounts/{connected_account_id}"),
            Vec::new(),
            None,
            false,
        )
        .await?;
        Ok(())
    }

    pub async fn list_toolkits(&self) -> Result<Vec<ComposioToolkitSummary>> {
        let value = self
            .request("GET", "/toolkits", vec![("limit".into(), "1000".into())], None, true)
            .await?;
        let items = value.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
        Ok(items
            .iter()
            .filter_map(|item| {
                let slug = optional_str(item, "slug")?;
                let meta = item.get("meta").unwrap_or(&Value::Null);
                Some(ComposioToolkitSummary {
                    slug,
                    name: optional_str(item, "name"),
                    description: optional_str(meta, "description"),
                    app: optional_str(item, "app"),
                    logo_url: optional_str(meta, "logo"),
                    categories: meta
                        .get("categories")
                        .and_then(Value::as_array)
                        .map(|values| {
                            values
                                .iter()
                                .filter_map(|entry| {
                                    optional_str(entry, "slug")
                                        .or_else(|| optional_str(entry, "name"))
                                        .or_else(|| entry.as_str().map(str::to_string))
                                })
                                .collect()
                        })
                        .unwrap_or_default(),
                    tools_count: meta
                        .get("tools_count")
                        .and_then(Value::as_u64)
                        .and_then(|count| u32::try_from(count).ok()),
                })
            })
            .collect())
    }
}

/// Kept private to the module: the status DTO is built by `ComposioManager`
/// from local state, never from the API response.
pub(crate) fn local_status(
    user_id: String,
    key: Option<String>,
    key_source: String,
    keychain_warning: Option<String>,
    masked: Option<String>,
    error: Option<String>,
) -> ComposioStatus {
    ComposioStatus {
        state: if error.is_some() {
            "error"
        } else if key.is_some() {
            "configured"
        } else {
            "not_configured"
        }
        .to_string(),
        user_id,
        source: if key.is_some() { "settings" } else { "none" }.to_string(),
        key_source,
        keychain_warning,
        masked_key: masked,
        error,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::composio::transport::fake::FakeTransport;

    #[tokio::test]
    async fn rate_limited_get_retries_but_execute_does_not() {
        let fake = Arc::new(FakeTransport::new());
        fake.push_error("COMPOSIO_RATE_LIMITED: slow down");
        fake.push(json!({ "items": [] }));
        let client = ComposioClient::new(fake.clone(), "key".to_string());
        client.list_toolkits().await.expect("retried GET");
        assert_eq!(fake.calls().len(), 2);

        let write_fake = Arc::new(FakeTransport::new());
        write_fake.push_error("COMPOSIO_RATE_LIMITED: slow down");
        let write_client = ComposioClient::new(write_fake.clone(), "key".to_string());
        assert!(write_client
            .execute("sess-1", "GMAIL_SEND_EMAIL", json!({}))
            .await
            .is_err());
        assert_eq!(write_fake.calls().len(), 1);
    }

    #[tokio::test]
    async fn list_toolkits_extracts_catalog_metadata() {
        let fake = Arc::new(FakeTransport::new());
        fake.push(json!({
            "items": [{
                "slug": "gmail",
                "name": "Gmail",
                "app": "Gmail",
                "meta": {
                    "description": "Send and read mail",
                    "logo": "https://example.test/gmail.svg",
                    "categories": [{ "slug": "Communication" }, "Email"],
                    "tools_count": 42
                }
            }]
        }));
        let client = ComposioClient::new(fake, "key".to_string());
        let toolkits = client.list_toolkits().await.expect("toolkits");
        let gmail = &toolkits[0];
        assert_eq!(gmail.description.as_deref(), Some("Send and read mail"));
        assert_eq!(gmail.logo_url.as_deref(), Some("https://example.test/gmail.svg"));
        assert_eq!(gmail.categories, vec!["Communication".to_string(), "Email".to_string()]);
        assert_eq!(gmail.tools_count, Some(42));
    }
}
