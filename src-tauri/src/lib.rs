//! Zylara — desktop AI chat harness.
//!
//! Layer map:
//! - `catalog`:   bundled model catalog (protocols + reasoning capabilities)
//! - `providers`: wire protocols (OpenAI chat/responses, Anthropic, Google)
//! - `harness`:   agent loop (system prompt, tools, streaming, persistence)
//! - `tools`:     web search, page fetch, file creation, code execution and skills
//! - `documents`: attachment text extraction (pdf, docx, xlsx, pptx, text, images)
//!                and artifact previews (docx→html, xlsx, pptx)
//! - `db`:        SQLite persistence
//! - `commands`:  Tauri command surface used by the React app
//! - `process_env`: environment hygiene for child processes (loader/AppImage/git)

mod agents;
mod acp;
mod audio;
mod catalog;
mod commands;
mod composio;
mod computer;
mod concurrency;
mod config;
mod db;
mod documents;
mod domain;
mod events;
mod github;
mod harness;
mod http;
mod i18n;
#[cfg(windows)]
mod installer;
mod jobs;
mod keychain;
mod mcp;
mod oauth;
mod plugins;
mod policy;
mod process_env;
mod providers;
mod state;
mod terminal;
mod themes;
mod tools;
mod tray;
mod update;
mod workspace;
mod zylara;

use tauri::{Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

pub fn run() {
    plugins::capture_deep_links(std::env::args());
    #[cfg(unix)]
    if let Some(job) = update::managed::helper_requested() {
        update::managed::run_helper(&job);
    }

    let context = tauri::generate_context!();

    #[cfg(windows)]
    if let Some(mode) = installer::requested_mode() {
        installer::run(mode, context);
        return;
    }


    run_app(context);
}

/// Starts the app shutdown: cancel active turns, give them a short window to
/// persist partial state, then exit. Shared by window close and the tray menu.
pub(crate) fn begin_graceful_exit(app_handle: &tauri::AppHandle) {
    if app_handle.try_state::<state::AppState>().is_none() {
        return;
    }
    let app_handle = app_handle.clone();
    tauri::async_runtime::spawn(async move {
        let app_state = app_handle.state::<state::AppState>();
        app_state.begin_shutdown();
        app_state.audio.shutdown();
        crate::state::wait_until_idle(
            || app_state.active_turns().is_empty(),
            std::time::Duration::from_millis(2_000),
        )
        .await;
        crate::acp::client::close_all().await;
        app_handle.state::<state::AppState>().mcp.shutdown();
        app_handle.exit(0);
    });
}

fn run_app(context: tauri::Context<tauri::Wry>) {
    let app = tauri::Builder::default()
        // Must be the first plugin: a second instance focuses the existing
        // window instead of racing the rotating OAuth refresh token and the
        // secrets file.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(url) = plugins::capture_deep_links(argv) {
                plugins::clear_pending_deep_link();
                let _ = app.emit("zylara:plugin-deep-link", url);
            }
            // A hidden window has no taskbar entry: bring it back instead of
            // only focusing it.
            crate::tray::show_main_window(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        // Plugin assets live on their own origin. Only active plugins are
        // served; the sandboxed iframe never sees the host origin.
        .register_uri_scheme_protocol("zplugin", |context, request| {
            let Some(state) = context.app_handle().try_state::<state::AppState>() else {
                return tauri::http::Response::builder()
                    .status(503)
                    .body(Vec::new())
                    .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()));
            };
            plugins::handle_asset_request(&state.plugins, &request)
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                let app = window.app_handle();
                let Some(state) = app.try_state::<state::AppState>() else {
                    return;
                };
                // Fechar a janela (inclusive escondendo na bandeja) nunca deixa
                // o microfone do ditado aberto em segundo plano.
                state.audio.shutdown();
                // O updater setup asks the running app to close with a real
                // WM_CLOSE; that close must quit, not hide.
                if state.take_exit_on_close() {
                    return;
                }
                if crate::config::load_settings(app).close_to_tray
                    && crate::tray::is_available(app)
                {
                    api.prevent_close();
                    // Without a tray icon the hidden window would be unreachable;
                    // the close proceeds and ExitRequested quits the app.
                    if let Err(error) = window.hide() {
                        eprintln!("zylara: failed to hide the main window: {error}");
                    }
                }
            }
        })
        .setup(|app| {
            // Deep links opened at runtime (`zylara://plugin?...`) arrive
            // through the deep-link plugin rather than process args.
            let deep_link_app = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                let urls: Vec<String> = event
                    .urls()
                    .into_iter()
                    .map(|url| url.to_string())
                    .collect();
                if let Some(url) = plugins::capture_deep_links(urls) {
                    plugins::clear_pending_deep_link();
                    let _ = deep_link_app.emit("zylara:plugin-deep-link", url);
                }
            });
            crate::state::ensure_dirs(app.handle()).expect("failed to create app dirs");
            let state = crate::state::AppState::init(app.handle())
                .expect("failed to initialize Zylara state");
            app.manage(state);
            // Discover ACP agents already installed on the device and probe
            // their login state in the background; failures are non-fatal.
            let acp_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                crate::acp::detect::boot_scan(&acp_handle).await;
            });
            let settings = crate::config::load_settings(app.handle());
            if let Err(error) = crate::tray::init(app.handle(), &settings) {
                // A missing notification area must not prevent the app from
                // booting; a second launch restores a hidden window.
                eprintln!("zylara: system tray unavailable: {error}");
            }
            // Independent of the tray icon and of the single-instance plugin's
            // window messages: a launch rewrites the marker and we show again.
            crate::tray::watch_activation(app.handle().clone());
            let data_dir = crate::config::data_dir(app.handle())
                .expect("failed to resolve the app data directory");
            let home = app.path().home_dir().unwrap_or_default();
            app.manage(crate::update::UpdateState::new(data_dir, home));
            // Agent routines run only while the app is open. A tick every 30s
            // keeps the schedule responsive without a cloud worker.
            let scheduler = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                crate::commands::routines::scheduler_tick(scheduler.clone()).await;
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(30)).await;
                    crate::commands::routines::scheduler_tick(scheduler.clone()).await;
                }
            });
            // Event-triggered routines are drained on boot and every 5s.
            let event_scheduler = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                crate::commands::routines::event_tick(event_scheduler.clone()).await;
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                    crate::commands::routines::event_tick(event_scheduler.clone()).await;
                }
            });
            // Routine executions wait for their agent's primary conversation.
            // The queue is persistent; a 2s tick starts the next pending turn.
            let routine_queue = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                crate::commands::routines::routine_queue_tick(routine_queue.clone()).await;
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                    crate::commands::routines::routine_queue_tick(routine_queue.clone()).await;
                }
            });
            // Delegated tasks are latency-sensitive: pick them up quickly while
            // still respecting the concurrency governor.
            let task_scheduler = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                    crate::commands::tasks::scheduler_tick(task_scheduler.clone()).await;
                }
            });
            let channel_scheduler = app.handle().clone();
            let channel_state = app.state::<crate::state::AppState>();
            match channel_state.db.recover_interrupted_channel_runs(crate::domain::now_ms()) {
                Ok(runs) => for run in runs {
                    let _ = crate::commands::channels::cancel_channel_run_children(app.handle(), &channel_state, &run.id);
                },
                Err(error) => eprintln!("Channel recovery: {error:#}"),
            }
            if let Err(error) = channel_state.db.recover_interrupted_channel_tasks(crate::domain::now_ms()) {
                eprintln!("Channel task recovery: {error:#}");
            }
            tauri::async_runtime::spawn(async move {
                loop {
                    crate::commands::channel_coordination::tick(channel_scheduler.clone()).await;
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                }
            });
            // Direct messages: deliver pending inbox rows immediately after boot
            // and every 5s while the app is open.
            let inbox_scheduler = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                crate::commands::inbox::inbox_tick(inbox_scheduler.clone()).await;
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                    crate::commands::inbox::inbox_tick(inbox_scheduler.clone()).await;
                }
            });
            // Orphan containers and audit sessions from a previous process are
            // not live. Clean them once at boot; periodic cleanup would kill
            // legitimate terminal/run_code containers.
            let boot_cleanup = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let state = boot_cleanup.state::<crate::state::AppState>();
                let now = crate::domain::now_ms();
                let _ = state.db.sweep_agent_tasks(now);
                let _ = state.db.sweep_agent_routine_leases(now);
                let _ = state.db.finish_interrupted_agent_routine_runs(now);
                let _ = state
                    .db
                    .end_all_computer_sessions("stopped", now);
                let _ = state.db.reset_all_computer_controls();
                let _ = state
                    .db
                    .interrupt_pending_computer_actions(crate::domain::now_ms());
                let retention = crate::domain::now_ms() - 24 * 60 * 60 * 1000;
                let _ = crate::computer::prune_old_screenshots(
                    &state.data_dir.join("computer"),
                    retention,
                );
                let _ = crate::computer::prune_old_screenshots(
                    &state.data_dir.join("tool-images"),
                    retention,
                );
                if let Err(error) = crate::commands::docker::cleanup_containers(&state).await {
                    eprintln!("zylara: limpeza de containers no boot falhou: {error}");
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            /* -------- ditado por voz local -------- */
            commands::audio::get_audio_dictation_status,
            commands::audio::download_audio_model,
            commands::audio::cancel_audio_model_download,
            commands::audio::delete_audio_model,
            commands::audio::start_audio_dictation,
            commands::audio::stop_audio_dictation,
            commands::audio::cancel_audio_dictation,
            commands::turn::run_turn,
            commands::turn::cancel_turn,
            commands::turn::cancel_all_turns,
            commands::turn::cancel_conversation,
            commands::turn::list_active_turns,
            commands::turn::list_turn_events,
            commands::docker::docker_status,
            commands::docker::docker_pull_image,
            commands::docker::docker_start_daemon,
            commands::docker::docker_validate_image,
            commands::docker::docker_cleanup,
            commands::notifications::notify_desktop,
            commands::computer::list_computer_actions,
            commands::computer::list_computer_sessions,
            commands::computer::list_active_computer_sessions,
            commands::computer::stop_computer_session,
            commands::computer::stop_all_computer_sessions,
            commands::computer::computer_screenshot_preview,
            commands::computer::tool_image_preview,
            commands::computer::computer_preview,
            commands::computer::computer_open_stream,
            commands::computer::computer_control_status,
            commands::computer::computer_live_state,
            commands::computer::computer_start_local_stream,
            commands::computer::computer_stop_local_stream,
            commands::computer::set_computer_paused,
            commands::computer::set_computer_mode,
            commands::computer::computer_take_control,
            commands::computer::release_computer_control,
            commands::browser::browser_session_status,
            commands::browser::browser_session_open,
            commands::browser::browser_session_close,
            commands::browser::browser_tabs,
            commands::browser::browser_new_tab,
            commands::browser::browser_close_tab,
            commands::browser::browser_activate_tab,
            commands::browser::browser_navigate,
            commands::browser::browser_history,
            commands::browser::browser_frame,
            commands::browser::browser_start_stream,
            commands::browser::browser_stop_stream,
            commands::browser::browser_click_at,
            commands::browser::browser_human_input,
            commands::browser::browser_press_key,
            commands::browser::browser_insert_text,
            commands::browser::browser_snapshot,
            commands::browser::browser_take_control,
            commands::diagnostics::platform_diagnostics,
            commands::models::get_catalog,
            commands::acp::acp_list_registry,
            commands::acp::acp_refresh_registry,
            commands::acp::acp_install_agent,
            commands::acp::acp_add_custom_agent,
            commands::acp::acp_remove_agent,
            commands::acp::acp_set_trusted,
            commands::acp::acp_set_env_secret,
            commands::acp::acp_auth_status,
            commands::acp::acp_auth,
            commands::acp::acp_test_agent,
            commands::acp::acp_refresh_models,
            commands::acp::acp_enable_agent,
            commands::acp::acp_rescan_devices,
            commands::models::save_custom_provider,
            commands::models::delete_custom_provider,
            commands::models::refresh_catalog,
            commands::models::refresh_catalog_if_due,
            commands::models::list_remote_models,
            commands::oauth::refresh_provider_models,
            commands::oauth::openai_login_start,
            commands::oauth::openai_login_wait,
            commands::oauth::openai_login_cancel,
            commands::oauth::openai_sign_out,
            commands::oauth::openai_auth_status,
            /* -------- ZylaraAI nativo (conta, créditos, uso, API keys, checkout) -------- */
            commands::zylara::zylara_auth_status,
            commands::zylara::zylara_login_start,
            commands::zylara::zylara_login_wait,
            commands::zylara::zylara_login_cancel,
            commands::zylara::zylara_sign_out,
            commands::zylara::zylara_overview,
            commands::zylara::zylara_set_quota,
            commands::zylara::zylara_usage,
            commands::zylara::zylara_usage_summary,
            commands::zylara::zylara_credits_ledger,
            commands::zylara::zylara_api_keys_list,
            commands::zylara::zylara_api_keys_create,
            commands::zylara::zylara_api_keys_revoke,
            commands::zylara::zylara_billing_packs,
            commands::zylara::zylara_create_checkout,
            commands::zylara::zylara_billing_portal,
            commands::agents::list_agents,
            commands::agents::get_agent,
            commands::agents::create_agent,
            commands::agents::update_agent,
            commands::agents::set_agent_avatar,
            commands::agents::import_agent_avatar_image,
            commands::agents::set_agent_pinned,
            commands::agents::reorder_agents,
            commands::agents::archive_agent,
            commands::agents::restore_agent,
            commands::agents::delete_agent,
            commands::agents::list_agent_threads,
            commands::agents::list_agent_memories,
            commands::agents::create_agent_memory,
            commands::agents::update_agent_memory,
            commands::agents::delete_agent_memory,
            commands::agents::clear_agent_memories,
            commands::agents::list_shared_agent_memories,
            commands::agents::delete_shared_agent_memory,
            commands::agents::get_agent_usage,
            commands::agents::list_agent_usage,
            commands::agents::get_usage_stats,
            commands::agents::duplicate_agent,
            commands::agents::export_agent,
            commands::agents::import_agent,
            commands::agents::suggest_agent,
            commands::agents::revise_agent,
            commands::agents::list_agent_suggestions,
            commands::agents::accept_agent_suggestion,
            commands::agents::dismiss_agent_suggestion,
            commands::agents::list_agent_boundary_rules,
            commands::agents::create_agent_boundary_rule,
            commands::agents::delete_agent_boundary_rule,
            commands::routines::list_agent_routines,
            commands::routines::list_all_agent_routines,
            commands::routines::list_agent_routine_runs,
            commands::routines::create_agent_routine,
            commands::routines::update_agent_routine,
            commands::routines::set_agent_routine_enabled,
            commands::routines::delete_agent_routine,
            commands::routines::run_agent_routine_now,
            commands::playbooks::list_agent_playbooks,
            commands::playbooks::create_agent_playbook,
            commands::playbooks::update_agent_playbook,
            commands::playbooks::delete_agent_playbook,
            commands::playbooks::start_agent_playbook,
            commands::playbooks::list_agent_playbook_runs,
            commands::playbooks::get_agent_playbook_run,
            commands::channels::list_agent_channels,
            commands::channels::reorder_agent_channels,
            commands::channels::set_agent_channel_pinned,
            commands::channels::create_agent_channel,
            commands::channels::update_agent_channel,
            commands::channels::delete_agent_channel,
            commands::channels::list_agent_channel_messages,
            commands::channels::list_agent_channel_runs,
            commands::channels::list_agent_channel_run_messages,
            commands::channels::cancel_agent_channel_run,
            commands::inbox::list_agent_channel_inbox_counts,
            commands::channels::post_agent_channel_message,
            commands::tasks::list_agent_tasks,
            commands::tasks::get_agent_task,
            commands::tasks::create_agent_task,
            commands::tasks::cancel_agent_task,
            commands::tasks::resume_agent_task,
            commands::tasks::respond_agent_task,
            commands::tasks::reassign_agent_task,
            commands::tasks::run_agent_task_now,
            commands::conversations::list_conversations,
            commands::conversations::list_subagent_conversations,
            commands::conversations::create_conversation,
            commands::conversations::get_conversation,
            commands::cache::get_cache_stats,
            commands::conversations::rename_conversation,
            commands::conversations::delete_conversation,
            commands::conversations::clear_main_conversation,
            commands::conversations::set_conversation_pinned,
            commands::conversations::reorder_conversations,
            commands::conversations::set_conversation_code_linked,
            commands::conversations::set_conversation_model,
            commands::conversations::search_conversations,
            commands::conversations::truncate_conversation,
            commands::conversations::export_conversation,
            commands::settings::get_settings,
            commands::settings::save_settings,
            commands::settings::set_provider_key,
            commands::settings::app_info,
            commands::settings::open_data_dir,
            commands::settings::reset_app_data,
            commands::settings::validate_provider,
            commands::settings::test_custom_provider,
            commands::settings::get_code_environment,
            commands::settings::open_skills_dir,
            commands::themes::list_themes,
            commands::themes::install_theme,
            commands::themes::uninstall_theme,
            commands::themes::get_theme_asset,
            commands::themes::open_themes_dir,
            /* -------- atualizações -------- */
            commands::update::update_status,
            commands::update::check_for_update,
            commands::update::get_update_notes,
            commands::update::download_update,
            commands::update::cancel_update_download,
            commands::update::install_update,
            commands::update::reveal_update,
            commands::update::set_update_preferences,
            commands::update::skip_update_version,
            commands::update::mark_update_notified,
            commands::update::snooze_update_reminder,
            commands::update::acknowledge_update_result,
            commands::skills::get_skills,
            commands::skills::set_skill_enabled,
            commands::skills::delete_skill,
            commands::skills::get_skill_content,
            commands::skills::save_skill,
            commands::skills::list_skill_versions,
            commands::attachments::import_attachments,
            commands::attachments::get_attachment,
            commands::attachments::delete_attachment,
            commands::attachments::import_clipboard_attachments,
            commands::attachments::get_attachment_content,
            commands::attachments::get_attachment_preview,
            commands::attachments::get_attachment_thumbnail,
            commands::artifacts::list_artifacts,
            commands::artifacts::list_library_artifacts,
            commands::artifacts::import_library_files,
            commands::artifacts::rename_artifact,
            commands::artifacts::set_artifact_favorite,
            commands::artifacts::get_artifact_thumbnail,
            commands::artifacts::get_artifact_content,
            commands::artifacts::get_artifact_preview,
            commands::artifacts::save_artifact,
            commands::artifacts::open_artifact,
            commands::artifacts::delete_artifact,
            commands::artifacts::share_agent_artifact,
            commands::artifacts::list_artifact_shares,
            /* -------- harness de código: workspace -------- */
            commands::workspace::pick_workspace_folder,
            commands::workspace::pick_workspace_icon,
            commands::workspace::add_workspace,
            commands::workspace::list_workspaces,
            commands::workspace::reorder_workspaces,
            commands::workspace::get_workspace_context,
            commands::workspace::rename_workspace,
            commands::workspace::update_workspace,
            commands::workspace::remove_workspace,
            commands::workspace::set_workspace_trusted,
            commands::workspace::set_conversation_workspace,
            commands::workspace::open_workspace_in_explorer,
            commands::workspace::list_workspace_files,
            commands::workspace::refresh_workspace_tree,
            commands::workspace::watch_workspace,
            commands::workspace::unwatch_workspace,
            commands::workspace::search_workspace_files,
            commands::workspace::read_workspace_file,
            commands::workspace::write_workspace_file,
            commands::workspace::create_workspace_file,
            commands::workspace::create_workspace_dir,
            commands::workspace::rename_workspace_entry,
            commands::workspace::move_workspace_entries,
            commands::workspace::duplicate_workspace_entry,
            commands::workspace::delete_workspace_entry,
            commands::workspace::reveal_workspace_entry,
            commands::workspace::save_workspace_file,
            /* -------- harness de código: sessão -------- */
            commands::code::get_code_session_state,
            commands::code::set_permission_mode,
            commands::code::set_plan_mode,
            commands::code::set_creator_mode,
            commands::code::plugin_modes_state,
            commands::code::set_plugin_mode,
            commands::code::respond_approval,
            commands::code::respond_question,
            /* -------- MCP servers -------- */
            commands::mcp::mcp_status,
            commands::mcp::mcp_refresh,
            commands::mcp::mcp_save_server,
            commands::mcp::mcp_set_server_enabled,
            commands::mcp::mcp_remove_server,
            commands::mcp::respond_mcp_setup,
            commands::mcp::mcp_oauth_start,
            commands::mcp::mcp_oauth_wait,
            commands::mcp::mcp_oauth_cancel,
            commands::mcp::mcp_oauth_sign_out,
            /* -------- Composio apps (F1) -------- */
            commands::composio::composio_status,
            commands::composio::composio_set_key,
            commands::composio::composio_sessions_reset,
            commands::composio::composio_connections,
            commands::composio::composio_link,
            commands::composio::composio_toolkits,
            commands::composio::composio_disconnect,
            commands::code::list_approval_rules,
            commands::code::save_approval_rule,
            commands::code::delete_approval_rule,
            commands::code::get_workspace_changes,
            commands::code::get_file_diff,
            commands::code::get_file_diff_head,
            commands::code::get_file_diff_at,
            commands::code::revert_file,
            commands::code::revert_turn,
            commands::code::compact_session,
            /* -------- harness de código: objetivo (Goal) -------- */
            commands::code::create_goal,
            commands::code::update_goal,
            commands::code::list_goal_rounds,
            commands::code::goal_can_continue,
            /* -------- harness de código: jobs em background -------- */
            commands::code::list_jobs,
            commands::code::get_job_output,
            commands::code::kill_job,
            /* -------- harness de código: git -------- */
            commands::git::git_status,
            commands::git::git_compare,
            commands::git::git_fetch,
            commands::git::git_pull,
            commands::git::git_push,
            commands::git::git_diff,
            commands::git::git_stage,
            commands::git::git_stage_all,
            commands::git::git_unstage,
            commands::git::git_unstage_all,
            commands::git::git_discard,
            commands::git::git_discard_all,
            commands::git::git_commit,
            commands::git::git_branches,
            commands::git::git_create_branch,
            commands::git::git_switch_branch,
            commands::git::git_log,
            commands::git::git_log_graph,
            commands::git::git_commit_detail,
            commands::git::suggest_commit_message,
            /* -------- GitHub: PRs e Issues -------- */
            commands::github::github_account,
            commands::github::github_set_token,
            commands::github::github_clear_token,
            commands::github::github_connection,
            commands::github::github_list_pull_requests,
            commands::github::github_list_issues,
            commands::github::github_pull_request,
            commands::github::github_pull_request_files,
            commands::github::github_pull_request_commits,
            commands::github::github_issue,
            commands::github::github_issue_timeline,
            commands::github::github_labels,
            commands::github::github_assignable_users,
            commands::github::github_milestones,
            commands::github::github_branches,
            commands::github::github_create_pull_request,
            commands::github::github_update_pull_request,
            commands::github::github_merge_pull_request,
            commands::github::github_request_reviewers,
            commands::github::github_mark_pull_request_ready,
            commands::github::github_convert_pull_request_to_draft,
            commands::github::github_update_pull_request_branch,
            commands::github::github_submit_review,
            commands::github::github_checkout_pull_request,
            commands::github::github_create_issue,
            commands::github::github_update_issue,
            commands::github::github_set_issue_locked,
            commands::github::github_add_comment,
            commands::github::github_update_comment,
            commands::github::github_delete_comment,
            commands::github::github_set_labels,
            commands::github::github_set_assignees,
            /* -------- terminal PTY -------- */
            commands::terminal::open_terminal,
            commands::terminal::write_terminal,
            commands::terminal::resize_terminal,
            commands::terminal::kill_terminal,
            commands::terminal::close_terminal,
            commands::terminal::list_terminals,
            /* -------- plugins -------- */
            commands::plugins::list_plugins,
            commands::plugins::inspect_plugin_package,
            commands::plugins::inspect_plugin_folder,
            commands::plugins::inspect_plugin_url,
            commands::plugins::install_plugin,
            commands::plugins::install_plugin_folder,
            commands::plugins::install_plugin_url,
            commands::plugins::install_plugin_store,
            commands::plugins::uninstall_plugin,
            commands::plugins::set_plugin_enabled,
            commands::plugins::set_plugin_permissions,
            commands::plugins::plugin_rpc,
            commands::plugins::plugin_call_result,
            commands::plugins::list_plugin_logs,
            commands::plugins::list_plugin_audit,
            commands::plugins::list_plugin_tool_calls,
            commands::plugins::open_plugin_dir,
            commands::plugins::open_plugins_dir,
            commands::plugins::plugin_dev_reload,
            commands::plugins::plugin_runtime_ready,
            commands::plugins::plugin_leave_safe_mode,
            commands::plugins::take_plugin_deep_link,
            commands::plugins::plugin_set_active_conversation,
            commands::plugins::rotate_plugin_registry_key,
            commands::plugins::get_plugin_locales,
            commands::plugins::plugin_asset_text,
            commands::plugins::store_refresh,
            commands::plugins::check_plugin_updates,
            commands::plugins::update_plugin,
            commands::plugins::rollback_plugin,
            commands::plugins::set_plugin_auto_update,
            commands::plugins::set_plugin_secret,
            commands::plugins::list_plugin_secrets,
        ])
        .build(context)
        .expect("error while building Zylara");

    app.run(|app_handle, event| match event {
        tauri::RunEvent::ExitRequested { code: None, api, .. } => {
            // User close (X/Alt+F4/Cmd+Q). Keep the process alive just long
            // enough for cancelled turns to persist their partial state. The
            // close-to-tray path prevents the close before reaching here.
            if app_handle.try_state::<state::AppState>().is_none() {
                return;
            }
            api.prevent_exit();
            begin_graceful_exit(app_handle);
        }
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => crate::tray::show_main_window(app_handle),
        tauri::RunEvent::Exit => {
            // PTYs use ConPTY and have no OS-level job object: kill the process
            // trees explicitly so no `npm run dev`/build survives the app.
            if let Some(state) = app_handle.try_state::<state::AppState>() {
                state.terminals.close_all();
                state.audio.shutdown();
                state.mcp.shutdown();
            }
            tauri::async_runtime::spawn(async {
                crate::acp::client::close_all().await;
            });
        }
        _ => {}
    });
}

/// `reqwest` is built with `rustls-tls-webpki-roots-no-provider`, so every
/// process that creates a default `reqwest::Client` (including the test
/// binary) needs a rustls CryptoProvider installed. Production installs it in
/// the HTTP/MCP client builders; tests install it once before any test runs.
#[cfg(test)]
#[ctor::ctor(unsafe)]
fn install_rustls_provider_for_tests() {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
}
