mod cache;
mod commands;
mod media;
#[cfg(target_os = "macos")]
mod menu;
mod preview;
mod project_store;

use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .targets([
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir {
                        file_name: Some("cutcube".into()),
                    }),
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Webview),
                ])
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_store::Builder::default().build());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_window_state::Builder::default().build())
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }));
    }

    builder
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                let menu = menu::build(app.handle())?;
                app.set_menu(menu)?;
            }
            #[cfg(not(target_os = "macos"))]
            {
                let _ = app;
            }
            Ok(())
        })
        .on_menu_event(|app, event| {
            let id = event.id().as_ref().to_string();
            let _ = app.emit("menu", id);
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::movie_info,
            commands::detect_scenes,
            commands::scan_videos,
            commands::prepare_project,
            commands::generate_thumbnails,
            commands::generate_waveform,
            commands::extract_preview_frame,
            preview::create_preview_proxy,
            commands::recent_logs,
            commands::save_voiceover,
            commands::import_voiceover,
            commands::cancel_job,
            commands::project_save,
            commands::project_load,
            commands::project_clear,
            commands::export_project,
            commands::export_reel,
            commands::open_settings_window,
            commands::open_release_notes_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
