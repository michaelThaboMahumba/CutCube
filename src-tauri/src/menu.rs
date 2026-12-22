use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};

fn about() -> AboutMetadata<'static> {
    AboutMetadata {
        name: Some("CutCube".into()),
        version: Some(env!("CARGO_PKG_VERSION").into()),
        comments: Some("Turn movies into narrated reels.".into()),
        ..Default::default()
    }
}

/// Builds the native application menu. Menu item ids are command ids on the
/// frontend, emitted as a `menu` event and dispatched by the command registry.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let new_project =
        MenuItem::with_id(app, "project.new", "New Project", true, Some("CmdOrCtrl+N"))?;
    let open_movie =
        MenuItem::with_id(app, "movie.open", "Open Movie…", true, Some("CmdOrCtrl+O"))?;
    let export_reel = MenuItem::with_id(
        app,
        "export.open",
        "Export Reel…",
        true,
        Some("CmdOrCtrl+E"),
    )?;
    let preferences = MenuItem::with_id(
        app,
        "app.preferences",
        "Preferences…",
        true,
        Some("CmdOrCtrl+,"),
    )?;

    #[cfg(target_os = "macos")]
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &new_project,
            &open_movie,
            &export_reel,
            &PredefinedMenuItem::separator(app)?,
            &preferences,
        ],
    )?;

    #[cfg(not(target_os = "macos"))]
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &new_project,
            &open_movie,
            &export_reel,
            &PredefinedMenuItem::separator(app)?,
            &preferences,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;

    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;

    let palette = MenuItem::with_id(
        app,
        "app.command-palette",
        "Command Palette…",
        true,
        Some("CmdOrCtrl+K"),
    )?;
    let play_pause = MenuItem::with_id(app, "playback.toggle", "Play / Pause", true, None::<&str>)?;
    let toggle_left = MenuItem::with_id(
        app,
        "view.toggle-left-sidebar",
        "Toggle Workflow Sidebar",
        true,
        Some("CmdOrCtrl+B"),
    )?;
    let toggle_right = MenuItem::with_id(
        app,
        "view.toggle-right-sidebar",
        "Toggle Step Panel",
        true,
        Some("CmdOrCtrl+Shift+B"),
    )?;
    let settings = MenuItem::with_id(app, "app.settings", "Settings", true, None::<&str>)?;

    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &palette,
            &play_pause,
            &PredefinedMenuItem::separator(app)?,
            &toggle_left,
            &toggle_right,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;

    let check_updates = MenuItem::with_id(
        app,
        "app.check-updates",
        "Check for Updates…",
        true,
        None::<&str>,
    )?;

    let help = Submenu::with_items(
        app,
        "Help",
        true,
        &[
            &check_updates,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::about(app, None, Some(about()))?,
        ],
    )?;

    #[cfg(target_os = "macos")]
    {
        let app_menu = Submenu::with_items(
            app,
            "CutCube",
            true,
            &[
                &PredefinedMenuItem::about(app, None, Some(about()))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::show_all(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;

        return Menu::with_items(app, &[&app_menu, &file, &edit, &view, &help]);
    }

    #[cfg(not(target_os = "macos"))]
    Menu::with_items(app, &[&file, &edit, &view, &help])
}
