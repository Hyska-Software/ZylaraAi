//! HTTP transport plus an in-process fake used by every unit test.
//!
//! Keeping the transport behind a trait means no test needs a live Composio
//! account, a mock HTTP crate, or a listening socket (except the one wire test
//! for `HttpTransport` itself).

use std::sync::Arc;
use std::time::Duration;

use anyhow::{anyhow, Result};
use async_trait::async_trait;
use serde_json::Value;

#[async_trait]
pub trait ComposioTransport: Send + Sync {
    async fn request(
        &self,
        method: &str,
        path: &str,
        query: &[(String, String)],
        body: Option<Value>,
        api_key: Option<&str>,
    ) -> Result<Value>;
}

pub struct HttpTransport {
    http: reqwest::Client,
    base: String,
}

impl HttpTransport {
    pub fn new(http: reqwest::Client) -> Self {
        Self {
            http,
            base: super::client::API_BASE.to_string(),
        }
    }
}

#[async_trait]
impl ComposioTransport for HttpTransport {
    async fn request(
        &self,
        method: &str,
        path: &str,
        query: &[(String, String)],
        body: Option<Value>,
        api_key: Option<&str>,
    ) -> Result<Value> {
        let url = format!("{}{}", self.base, path);
        let mut request = self
            .http
            .request(method.parse::<reqwest::Method>()?, &url)
            .header("accept", "application/json");
        if !query.is_empty() {
            request = request.query(query);
        }
        if let Some(key) = api_key {
            request = request.header("x-api-key", key);
        }
        if let Some(body) = body {
            request = request.json(&body);
        }
        let response = match tokio::time::timeout(Duration::from_secs(60), request.send()).await {
            Ok(Ok(response)) => response,
            Ok(Err(error)) => return Err(anyhow!("COMPOSIO_NETWORK: {error}")),
            Err(_) => return Err(anyhow!("COMPOSIO_TIMEOUT")),
        };
        let retry_after_ms = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u64>().ok())
            .map(|seconds| seconds.saturating_mul(1000))
            .unwrap_or_default();
        let status = response.status().as_u16();
        let text = match tokio::time::timeout(Duration::from_secs(60), response.text()).await {
            Ok(Ok(text)) => text,
            Ok(Err(error)) => return Err(anyhow!("COMPOSIO_NETWORK: {error}")),
            Err(_) => return Err(anyhow!("COMPOSIO_TIMEOUT")),
        };
        if !(200..300).contains(&status) {
            let mut message = super::model::error_message(&text, status);
            if retry_after_ms > 0 {
                message.push_str(&format!(" COMPOSIO_RETRY_AFTER_MS:{retry_after_ms}"));
            }
            return Err(anyhow!(message));
        }
        if text.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str(&text).map_err(|error| anyhow!("COMPOSIO_INVALID_JSON: {error}"))
    }
}

pub type SharedTransport = Arc<dyn ComposioTransport>;

#[cfg(test)]
pub mod fake {
    use super::*;
    use parking_lot::Mutex;
    use std::collections::VecDeque;

    #[derive(Debug, Clone)]
    pub struct Call {
        pub method: String,
        pub path: String,
        pub query: Vec<(String, String)>,
        pub body: Option<Value>,
    }

    /// FIFO responses; every request is recorded for assertions.
    pub struct FakeTransport {
        responses: Mutex<VecDeque<Result<Value>>>,
        calls: Mutex<Vec<Call>>,
    }

    impl FakeTransport {
        pub fn new() -> Self {
            Self {
                responses: Mutex::new(VecDeque::new()),
                calls: Mutex::new(Vec::new()),
            }
        }

        pub fn push(&self, value: Value) {
            self.responses.lock().push_back(Ok(value));
        }

        pub fn push_error(&self, message: &str) {
            self.responses.lock().push_back(Err(anyhow!(message.to_string())));
        }

        pub fn calls(&self) -> Vec<Call> {
            self.calls.lock().clone()
        }
    }

    #[async_trait]
    impl ComposioTransport for FakeTransport {
        async fn request(
            &self,
            method: &str,
            path: &str,
            query: &[(String, String)],
            body: Option<Value>,
            _api_key: Option<&str>,
        ) -> Result<Value> {
            self.calls.lock().push(Call {
                method: method.to_string(),
                path: path.to_string(),
                query: query.to_vec(),
                body: body.clone(),
            });
            self.responses
                .lock()
                .pop_front()
                .unwrap_or_else(|| Err(anyhow!("COMPOSIO_FAKE_QUEUE_EMPTY")))
        }
    }
}

#[cfg(test)]
mod wire_tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn http_transport_sends_api_key_and_query() {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind local test server");
        let address = listener.local_addr().expect("address");
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.expect("accept");
            let mut buffer = [0u8; 4096];
            let size = socket.read(&mut buffer).await.expect("read request");
            let request = String::from_utf8_lossy(&buffer[..size]).to_string();
            socket
                .write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}",
                )
                .await
                .expect("respond");
            request
        });

        let transport = HttpTransport {
            http: crate::http::client(),
            base: format!("http://{address}"),
        };
        let value = transport
            .request(
                "GET",
                "/tool_router/session",
                &[("limit".to_string(), "500".to_string())],
                None,
                Some("secret-test-key"),
            )
            .await
            .expect("request");
        assert_eq!(value["ok"], true);
        let request = server.await.expect("server task");
        assert!(request.contains("x-api-key: secret-test-key"));
        assert!(request.contains("/tool_router/session?limit=500"));
        assert!(!request.to_ascii_lowercase().contains("authorization:"));
    }
}
