//! Thin Tauri shell. The logic lives in `api-caffeine-core`; commands only
//! validate input, call it and convert the result for the webview.

mod commands;

use tauri::Manager;
use tauri_plugin_deep_link::DeepLinkExt;

pub fn run() {
    tauri::Builder::default()
        // Must be first: a second launch hands its links to the running app.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let links = app.state::<commands::auth::PendingLinks>();
            for arg in argv.iter().skip(1) {
                commands::auth::push_link(app, &links, arg);
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            app.manage(commands::settings::SettingsState::new(
                dir.join("settings.json"),
            ));
            let secrets =
                commands::auth::SecretState(api_caffeine_core::secrets::device_store(dir.clone()));
            // Before anything reads the stores it fills, so no default is written first.
            app.manage(commands::legacy::LegacyState::import(
                &dir,
                secrets.0.as_ref(),
            ));
            app.manage(secrets);
            app.manage(commands::auth::PendingLinks::default());
            app.manage(commands::requests::RequestsState::default());
            app.manage(commands::streaming::StreamState::new(dir.join("llm_chats")));
            app.manage(commands::streaming::CallPageState::default());
            app.manage(commands::streaming::CallPageState::default());
            app.manage(commands::pipelines::PipelinesState::default());
            app.manage(commands::mcp::McpState::default());
            app.manage(commands::mcp::McpPreferenceState::new(
                dir.join("mcp_lab.json"),
            ));
            app.manage(commands::drafts::DraftState::new(
                dir.join("request_drafts.json"),
            ));
            app.manage(commands::selection::SelectionState::new(
                dir.join("selection.json"),
            ));
            app.manage(commands::release_notes::ReleaseNotesState::new(
                dir.join("release_notes.json"),
            ));

            // The installer registers the scheme; a dev build has no installer, so
            // register it for this run (Windows and Linux only).
            #[cfg(all(debug_assertions, any(windows, target_os = "linux")))]
            app.deep_link().register_all()?;

            // An AppImage has no installer either. Register on every start, because the
            // file may have moved. The app still works without it, so do not stop here.
            #[cfg(all(not(debug_assertions), target_os = "linux"))]
            if app.env().appimage.is_some()
                && let Err(error) = app.deep_link().register_all()
            {
                eprintln!("Could not register api-caffeine:// links: {error}");
            }

            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                let links = handle.state::<commands::auth::PendingLinks>();
                for url in event.urls() {
                    commands::auth::push_link(&handle, &links, url.as_str());
                }
            });
            // A link that started the app (cold start).
            if let Some(urls) = app.deep_link().get_current()? {
                let links = app.state::<commands::auth::PendingLinks>();
                for url in urls {
                    commands::auth::push_link(app.handle(), &links, url.as_str());
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::settings::get_settings,
            commands::settings::update_settings,
            commands::streaming::stream_set_scope,
            commands::streaming::stream_read_secrets,
            commands::streaming::stream_write_secrets,
            commands::streaming::stream_connect,
            commands::streaming::stream_llm_models,
            commands::streaming::stream_chats_list,
            commands::streaming::stream_chat_read,
            commands::streaming::stream_chat_save,
            commands::streaming::stream_chat_delete,
            commands::streaming::stream_chat_add_image,
            commands::streaming::stream_chat_image,
            commands::streaming::stream_chats_keep,
            commands::streaming::stream_chats_delete,
            commands::streaming::stream_chats_clear,
            commands::streaming::stream_disconnect,
            commands::streaming::stream_forget,
            commands::streaming::stream_rows,
            commands::streaming::stream_message,
            commands::streaming::stream_search,
            commands::streaming::stream_check,
            commands::streaming::stream_set_mapping,
            commands::streaming::stream_suggest_fields,
            commands::streaming::stream_send,
            commands::streaming::stream_close,
            commands::streaming::stream_drop,
            commands::streaming::stream_fault,
            commands::streaming::stream_describe,
            commands::streaming::stream_call_servers,
            commands::streaming::stream_call_offer,
            commands::streaming::stream_call_close,
            commands::streaming::stream_call_page_open,
            commands::streaming::stream_call_page_send,
            commands::streaming::stream_call_page_close,
            commands::streaming::stream_export,
            commands::streaming::stream_join,
            commands::connectivity::check_internet,
            commands::auth::auth_storage_get,
            commands::auth::auth_storage_set,
            commands::auth::auth_storage_remove,
            commands::auth::take_pending_links,
            commands::auth::open_external,
            commands::drafts::save_request_drafts,
            commands::drafts::pending_request_drafts,
            commands::drafts::clear_request_drafts,
            commands::import::parse_curl_command,
            commands::import::pick_postman_collection,
            commands::selection::get_last_selection,
            commands::selection::set_last_selection,
            commands::release_notes::save_release_notes,
            commands::release_notes::pending_release_notes,
            commands::release_notes::clear_release_notes,
            commands::secrets::get_environment_secrets,
            commands::secrets::set_environment_secrets,
            commands::secrets::remove_environment_secrets,
            commands::pipelines::run_pipeline,
            commands::pipelines::answer_pipeline_authorization,
            commands::pipelines::cancel_pipeline,
            commands::pipelines::duplicate_pipeline_definition,
            commands::pipelines::edit_pipeline_definition,
            commands::pipelines::pipeline_dependents,
            commands::pipelines::describe_pipeline_steps,
            commands::pipelines::saved_destinations,
            commands::pipelines::check_pipeline,
            commands::pipelines::build_override,
            commands::pipelines::build_assertion,
            commands::pipelines::editable_bindings,
            commands::pipelines::valid_expressions,
            commands::pipelines::preview_step_request,
            commands::pipelines::sample_response_fields,
            commands::requests::send_request,
            commands::requests::cancel_request,
            commands::requests::read_response_body,
            commands::requests::release_response,
            commands::requests::response_json_location,
            commands::requests::response_mind_map,
            commands::mcp::mcp_set_scope,
            commands::mcp::mcp_validate_server,
            commands::mcp::mcp_read_secrets,
            commands::mcp::mcp_write_secrets,
            commands::mcp::mcp_inspect_server,
            commands::mcp::mcp_connect,
            commands::mcp::mcp_approve,
            commands::mcp::mcp_disconnect,
            commands::mcp::mcp_retain,
            commands::mcp::mcp_list_tools,
            commands::mcp::mcp_call_tool,
            commands::mcp::mcp_plan_schema,
            commands::mcp::mcp_check_arguments,
            commands::mcp::mcp_restore_form,
            commands::mcp::mcp_prepare_preview,
            commands::mcp::mcp_list_resources,
            commands::mcp::mcp_read_resource,
            commands::mcp::mcp_resource_uri_problem,
            commands::mcp::mcp_template_state,
            commands::mcp::mcp_complete_template,
            commands::mcp::mcp_list_prompts,
            commands::mcp::mcp_get_prompt,
            commands::mcp::mcp_complete_prompt,
            commands::mcp::mcp_save_resource,
            commands::mcp::mcp_monitor_snapshot,
            commands::mcp::mcp_monitor_entry,
            commands::mcp::mcp_monitor_copy,
            commands::mcp::mcp_monitor_load_full,
            commands::mcp::mcp_monitor_clear,
            commands::mcp::mcp_monitor_export,
            commands::legacy::legacy_import_report,
            commands::legacy::legacy_import_acknowledge,
            commands::mcp::get_mcp_preferences,
            commands::mcp::set_mcp_preferences,
        ])
        .build(tauri::generate_context!())
        .expect("error while running API Caffeine")
        .run(|app, event| {
            // Local MCP servers and open streams must not outlive the app.
            if let tauri::RunEvent::Exit = event {
                commands::mcp::shutdown(app);
                commands::streaming::shutdown(app);
            }
        });
}
