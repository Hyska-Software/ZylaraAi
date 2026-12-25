//! Transactional e-mail delivery. Dev and tests use Mailpit/plain SMTP; the
//! same interface supports STARTTLS/TLS relays in production.

use std::sync::Mutex;

use async_trait::async_trait;
use lettre::message::header::ContentType;
use lettre::message::Mailbox;
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};

use crate::config::{Config, SmtpSecurity};

#[derive(Debug, Clone)]
pub struct SentMail {
    pub to: String,
    pub subject: String,
    pub body: String,
}

#[async_trait]
pub trait Mailer: Send + Sync {
    async fn send(&self, to: &str, subject: &str, body: String) -> anyhow::Result<()>;
}

/// Keeps sent messages in memory. Used by integration tests to retrieve the
/// verification/reset link without touching a real SMTP server.
#[derive(Default)]
pub struct MemoryMailer {
    sent: Mutex<Vec<SentMail>>,
}

impl MemoryMailer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn sent(&self) -> Vec<SentMail> {
        self.sent.lock().expect("mailer mutex").clone()
    }

    pub fn last_to(&self, to: &str) -> Option<SentMail> {
        self.sent
            .lock()
            .expect("mailer mutex")
            .iter()
            .rev()
            .find(|mail| mail.to.eq_ignore_ascii_case(to))
            .cloned()
    }
}

#[async_trait]
impl Mailer for MemoryMailer {
    async fn send(&self, to: &str, subject: &str, body: String) -> anyhow::Result<()> {
        self.sent.lock().expect("mailer mutex").push(SentMail {
            to: to.to_string(),
            subject: subject.to_string(),
            body,
        });
        Ok(())
    }
}

pub struct SmtpMailer {
    transport: AsyncSmtpTransport<Tokio1Executor>,
    from: Mailbox,
}

impl SmtpMailer {
    pub fn from_config(config: &Config) -> anyhow::Result<Self> {
        let from: Mailbox = config
            .email_from
            .parse()
            .map_err(|error| anyhow::anyhow!("EMAIL_FROM inválido: {error}"))?;
        let builder = match config.smtp_security {
            SmtpSecurity::None => {
                AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(config.smtp_host.as_str())
                    .port(config.smtp_port)
            }
            SmtpSecurity::StartTls => {
                let mut builder = AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(
                    config.smtp_host.as_str(),
                )?
                .port(config.smtp_port);
                if let (Ok(user), Ok(pass)) = (
                    std::env::var("SMTP_USERNAME"),
                    std::env::var("SMTP_PASSWORD"),
                ) {
                    builder = builder.credentials(Credentials::new(user, pass));
                }
                builder
            }
            SmtpSecurity::Tls => {
                let mut builder =
                    AsyncSmtpTransport::<Tokio1Executor>::relay(config.smtp_host.as_str())?
                        .port(config.smtp_port);
                if let (Ok(user), Ok(pass)) = (
                    std::env::var("SMTP_USERNAME"),
                    std::env::var("SMTP_PASSWORD"),
                ) {
                    builder = builder.credentials(Credentials::new(user, pass));
                }
                builder
            }
        };
        Ok(Self {
            transport: builder.build(),
            from,
        })
    }
}

#[async_trait]
impl Mailer for SmtpMailer {
    async fn send(&self, to: &str, subject: &str, body: String) -> anyhow::Result<()> {
        let to: Mailbox = to
            .parse()
            .map_err(|error| anyhow::anyhow!("destinatário inválido: {error}"))?;
        let message = Message::builder()
            .from(self.from.clone())
            .to(to)
            .subject(subject)
            .header(ContentType::TEXT_PLAIN)
            .body(body)?;
        self.transport
            .send(message)
            .await
            .map_err(|error| anyhow::anyhow!("falha ao enviar e-mail: {error}"))?;
        Ok(())
    }
}
