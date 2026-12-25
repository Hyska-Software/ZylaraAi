//! Writer assíncrono de `active_logs`: recebe `LogRecord`s de um canal
//! limitado, agrupa em lotes e insere no Postgres sem bloquear a API.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use sqlx::{PgPool, Postgres, QueryBuilder};
use tokio::sync::{mpsc, oneshot};

use super::layer::LogRecord;
use super::sanitize::sanitize_text;

pub const LOG_CHANNEL_CAPACITY: usize = 4096;
pub const LOG_BATCH_MAX: usize = 200;
const BATCH_WINDOW: Duration = Duration::from_millis(50);
const INSERT_RETRIES: u32 = 2;

pub enum WriterCommand {
    SetPool(PgPool),
    Flush(oneshot::Sender<()>),
}

/// Inicia a task de escrita. O pool é conectado depois via `SetPool` (o boot
/// só o possui após as migrations).
pub fn spawn_writer(
    mut rx: mpsc::Receiver<LogRecord>,
    dropped: Arc<AtomicU64>,
) -> mpsc::Sender<WriterCommand> {
    let (cmd_tx, mut cmd_rx) = mpsc::channel::<WriterCommand>(8);
    tokio::spawn(async move {
        let mut pool: Option<PgPool> = None;
        let mut buffer: Vec<LogRecord> = Vec::with_capacity(LOG_BATCH_MAX);
        let mut commands_open = true;

        loop {
            if pool.is_none() {
                if !commands_open {
                    // Sem pool e sem comandos: nada mais será persistido.
                    break;
                }
                match cmd_rx.recv().await {
                    Some(WriterCommand::SetPool(next)) => pool = Some(next),
                    Some(WriterCommand::Flush(ack)) => {
                        let _ = ack.send(());
                    }
                    None => commands_open = false,
                }
                continue;
            }

            tokio::select! {
                biased;
                command = cmd_rx.recv(), if commands_open => {
                    match command {
                        Some(WriterCommand::SetPool(next)) => pool = Some(next),
                        Some(WriterCommand::Flush(ack)) => {
                            if let Some(active) = pool.as_ref() {
                                drain_all(&mut rx, &mut buffer, active, &dropped).await;
                            }
                            let _ = ack.send(());
                        }
                        None => commands_open = false,
                    }
                }
                maybe_record = rx.recv() => {
                    let Some(first) = maybe_record else {
                        if let Some(active) = pool.as_ref() {
                            drain_all(&mut rx, &mut buffer, active, &dropped).await;
                        }
                        break;
                    };
                    buffer.push(first);
                    tokio::time::sleep(BATCH_WINDOW).await;
                    while buffer.len() < LOG_BATCH_MAX {
                        match rx.try_recv() {
                            Ok(record) => buffer.push(record),
                            Err(_) => break,
                        }
                    }
                    if let Some(active) = pool.as_ref() {
                        flush_batch(active, &mut buffer, &dropped).await;
                    }
                }
            }
        }
    });
    cmd_tx
}

async fn drain_all(
    rx: &mut mpsc::Receiver<LogRecord>,
    buffer: &mut Vec<LogRecord>,
    pool: &PgPool,
    dropped: &Arc<AtomicU64>,
) {
    while let Ok(record) = rx.try_recv() {
        buffer.push(record);
        if buffer.len() >= LOG_BATCH_MAX {
            flush_batch(pool, buffer, dropped).await;
        }
    }
    flush_batch(pool, buffer, dropped).await;
}

async fn flush_batch(pool: &PgPool, buffer: &mut Vec<LogRecord>, dropped: &Arc<AtomicU64>) {
    if buffer.is_empty() {
        report_dropped(dropped);
        return;
    }
    let records = std::mem::take(buffer);
    let mut attempt = 0_u32;
    loop {
        match insert_records(pool, &records).await {
            Ok(()) => break,
            Err(_) if attempt < INSERT_RETRIES => {
                attempt += 1;
                tokio::time::sleep(Duration::from_millis(200 * u64::from(attempt))).await;
            }
            Err(error) => {
                let detail = sanitize_text(&format!("{error:#}"), 400);
                tracing::warn!(
                    target: "zylara_api::logging::store",
                    error = %detail,
                    count = records.len(),
                    "falha ao persistir active_logs"
                );
                break;
            }
        }
    }
    report_dropped(dropped);
}

fn report_dropped(dropped: &Arc<AtomicU64>) {
    let count = dropped.swap(0, Ordering::Relaxed);
    if count > 0 {
        tracing::warn!(
            target: "zylara_api::logging::store",
            dropped = count,
            "fila de active_logs cheia; registros descartados"
        );
    }
}

/// Insere um lote de registros em `active_logs` (também usado nos testes de
/// persistência sem precisar instalar o subscriber global).
pub async fn insert_records(pool: &PgPool, records: &[LogRecord]) -> anyhow::Result<()> {
    if records.is_empty() {
        return Ok(());
    }
    let mut builder: QueryBuilder<Postgres> = QueryBuilder::new(
        "INSERT INTO active_logs (occurred_at, level, target, message, request_id, method, path, route, status, latency_ms, user_id, api_key_id, ip_hash, user_agent_hash, error_code, upstream, model_id, metadata) ",
    );
    builder.push_values(records, |mut row, record| {
        row.push_bind(record.occurred_at)
            .push_bind(record.level.as_str())
            .push_bind(record.target.as_str())
            .push_bind(record.message.as_str())
            .push_bind(record.request_id.as_deref())
            .push_bind(record.method.as_deref())
            .push_bind(record.path.as_deref())
            .push_bind(record.route.as_deref())
            .push_bind(record.status)
            .push_bind(record.latency_ms)
            .push_bind(record.user_id)
            .push_bind(record.api_key_id)
            .push_bind(record.ip_hash.as_deref())
            .push_bind(record.user_agent_hash.as_deref())
            .push_bind(record.error_code.as_deref())
            .push_bind(record.upstream.as_deref())
            .push_bind(record.model_id.as_deref())
            .push_bind(record.metadata.clone());
    });
    builder.build().execute(pool).await?;
    Ok(())
}

/// Remove logs ativos mais antigos que a janela de retenção (dias).
pub async fn cleanup_active_logs(pool: &PgPool, retention_days: i64) -> anyhow::Result<u64> {
    let days = retention_days.clamp(1, 3650);
    let result = sqlx::query(
        "DELETE FROM active_logs
          WHERE occurred_at < now() - ($1::bigint * interval '1 day')",
    )
    .bind(days)
    .execute(pool)
    .await?;
    Ok(result.rows_affected())
}
