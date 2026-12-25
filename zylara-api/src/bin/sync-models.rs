//! CLI: synchronize the model catalog (official upstream models APIs) and
//! prices (models.dev catalog, the same source the app uses).
//!
//! Usage: `sync-models` (env-based config) or `zylara-api --sync-models-only`.

use anyhow::Context;
use zylara_api::config::Config;
use zylara_api::models::sync::sync_all;
use zylara_api::state::{connect_db, default_http_client, run_migrations};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let log_handle = zylara_api::logging::init();
    let config = Config::from_env().context("carregando configuração")?;
    let pool = connect_db(&config.database_url)
        .await
        .context("conectando ao PostgreSQL")?;
    run_migrations(&pool)
        .await
        .context("aplicando migrations")?;
    log_handle.attach_pool(pool.clone());
    let http = default_http_client();
    let reports = sync_all(&pool, &http, &config).await;
    let result = if reports.is_empty() {
        println!("nenhum upstream com API key configurada; nada a sincronizar");
        Ok(())
    } else {
        let mut failed = false;
        for report in &reports {
            println!(
                "{}: ok={} models_seen={} priced={} upserted={} error={:?}",
                report.upstream,
                report.ok,
                report.models_seen,
                report.prices_seen,
                report.models_upserted,
                report.error
            );
            if !report.ok {
                failed = true;
            }
        }
        if failed {
            Err(anyhow::anyhow!(
                "um ou mais upstreams falharam no sync (snapshots anteriores preservados)"
            ))
        } else {
            Ok(())
        }
    };
    log_handle.flush().await;
    result
}
