use crate::cache::ArtifactCache;
use crate::media;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    name: String,
    version: String,
    platform: String,
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        name: "CutCube".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        platform: std::env::consts::OS.into(),
    }
}

/// Opens Settings in its own window, or focuses the existing one.
#[tauri::command]
pub async fn open_settings_window(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("settings") {
        let _ = window.set_focus();
        return Ok(());
    }

    tauri::WebviewWindowBuilder::new(
        &app,
        "settings",
        tauri::WebviewUrl::App("index.html".into()),
    )
    .title("Settings")
    .inner_size(1000.0, 700.0)
    .min_inner_size(760.0, 480.0)
    .decorations(false)
    .build()
    .map_err(|error| error.to_string())?;

    Ok(())
}

/// Opens Release notes in its own window, or focuses the existing one.
#[tauri::command]
pub async fn open_release_notes_window(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("release-notes") {
        let _ = window.set_focus();
        return Ok(());
    }

    tauri::WebviewWindowBuilder::new(
        &app,
        "release-notes",
        tauri::WebviewUrl::App("index.html".into()),
    )
    .title("Release notes")
    .inner_size(720.0, 640.0)
    .min_inner_size(520.0, 420.0)
    .decorations(false)
    .build()
    .map_err(|error| error.to_string())?;

    Ok(())
}

/// Asks the running FFmpeg job to stop.
#[tauri::command]
pub fn cancel_job() {
    media::request_cancel();
}

/// Hidden workspace kept inside a project folder. Everything in it is
/// generated and can be recreated from the source media.
pub const PROJECT_WORKSPACE: &str = ".cutcube";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLayout {
    root: String,
    workspace: String,
    database: String,
    objects: String,
    renders: String,
    exports: String,
}

/// Creates the hidden workspace for a project folder and returns its paths.
#[tauri::command]
pub fn prepare_project(root: String) -> Result<ProjectLayout, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err("Choose an existing folder for the project.".into());
    }

    let workspace = root_path.join(PROJECT_WORKSPACE);
    let objects = workspace.join("objects");
    let renders = workspace.join("renders");
    let exports = workspace.join("exports");
    for directory in [&workspace, &objects, &renders, &exports] {
        fs::create_dir_all(directory)
            .map_err(|error| format!("Could not create {}: {error}", directory.display()))?;
    }

    Ok(ProjectLayout {
        root: root_path.to_string_lossy().to_string(),
        workspace: workspace.to_string_lossy().to_string(),
        database: workspace.join("project.db").to_string_lossy().to_string(),
        objects: objects.to_string_lossy().to_string(),
        renders: renders.to_string_lossy().to_string(),
        exports: exports.to_string_lossy().to_string(),
    })
}

fn project_db_path(app: &AppHandle, root: Option<&str>) -> Result<PathBuf, String> {
    if let Some(root) = root {
        return Ok(PathBuf::from(root)
            .join(PROJECT_WORKSPACE)
            .join("project.db"));
    }
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("cutcube.db"))
        .map_err(|error| format!("Could not find the data folder: {error}"))
}

/// Persists the current project document in the project folder (or app data
/// when the project has no folder yet).
#[tauri::command]
pub async fn project_save(
    app: AppHandle,
    snapshot: String,
    root: Option<String>,
) -> Result<(), String> {
    let path = project_db_path(&app, root.as_deref())?;
    tauri::async_runtime::spawn_blocking(move || crate::project_store::save(&path, &snapshot))
        .await
        .map_err(|error| format!("Could not save the project: {error}"))?
}

/// Reads the last saved project document.
#[tauri::command]
pub async fn project_load(app: AppHandle, root: Option<String>) -> Result<Option<String>, String> {
    let path = project_db_path(&app, root.as_deref())?;
    // A missing database just means "nothing saved yet"; do not create folders
    // for a project root that may have been moved or deleted.
    if !path.is_file() {
        return Ok(None);
    }
    tauri::async_runtime::spawn_blocking(move || crate::project_store::load(&path))
        .await
        .map_err(|error| format!("Could not load the project: {error}"))?
}

/// Forgets the last saved project.
#[tauri::command]
pub async fn project_clear(app: AppHandle, root: Option<String>) -> Result<(), String> {
    let path = project_db_path(&app, root.as_deref())?;
    if !path.is_file() {
        return Ok(());
    }
    tauri::async_runtime::spawn_blocking(move || crate::project_store::clear(&path))
        .await
        .map_err(|error| format!("Could not clear the project: {error}"))?
}

/// Returns the most recent log lines for bug reports.
const VIDEO_EXTENSIONS: [&str; 6] = ["mp4", "mov", "mkv", "webm", "avi", "m4v"];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedVideo {
    path: String,
    name: String,
    size_bytes: u64,
}

#[tauri::command]
pub fn scan_videos(folder: String) -> Result<Vec<ScannedVideo>, String> {
    let root = PathBuf::from(&folder);
    if !root.is_dir() {
        return Err("Choose a folder to scan.".into());
    }

    let mut found = Vec::new();
    collect_videos(&root, &mut found, 0)?;
    found.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(found)
}

fn collect_videos(dir: &Path, out: &mut Vec<ScannedVideo>, depth: usize) -> Result<(), String> {
    if depth > 6 {
        return Ok(());
    }

    let entries =
        fs::read_dir(dir).map_err(|error| format!("Could not read {}: {error}", dir.display()))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            // Skip hidden folders, including the project workspace.
            let hidden = path
                .file_name()
                .and_then(|name| name.to_str())
                .map(|name| name.starts_with('.'))
                .unwrap_or(false);
            if hidden {
                continue;
            }
            collect_videos(&path, out, depth + 1)?;
            continue;
        }

        let extension = path
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
            .to_lowercase();
        if !VIDEO_EXTENSIONS.contains(&extension.as_str()) {
            continue;
        }

        let Ok(metadata) = fs::metadata(&path) else {
            continue;
        };
        out.push(ScannedVideo {
            path: path.to_string_lossy().to_string(),
            name: path
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("video")
                .to_string(),
            size_bytes: metadata.len(),
        });
    }

    Ok(())
}

#[tauri::command]
pub fn recent_logs(app: AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .app_log_dir()
        .map_err(|error| format!("Could not find the log folder: {error}"))?;

    let mut files: Vec<(SystemTime, PathBuf)> = fs::read_dir(&dir)
        .map_err(|error| format!("Could not read the log folder: {error}"))?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| path.is_file())
        .filter_map(|path| {
            fs::metadata(&path)
                .ok()
                .and_then(|metadata| metadata.modified().ok())
                .map(|modified| (modified, path))
        })
        .collect();
    files.sort_by(|a, b| a.0.cmp(&b.0));

    let (_, path) = files
        .last()
        .ok_or_else(|| "No log files yet.".to_string())?;
    let content = fs::read_to_string(path)
        .map_err(|error| format!("Could not read the log file: {error}"))?;

    Ok(content
        .lines()
        .rev()
        .take(200)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect::<Vec<_>>()
        .join("\n"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceoverFile {
    path: String,
    duration_seconds: f64,
}

fn voiceover_dir(app: &AppHandle, root: Option<&str>) -> Result<PathBuf, String> {
    let dir = match root {
        Some(root) => PathBuf::from(root).join(PROJECT_WORKSPACE).join("audio"),
        None => app
            .path()
            .app_data_dir()
            .map_err(|error| format!("Could not find the app data folder: {error}"))?
            .join("voiceovers"),
    };
    fs::create_dir_all(&dir)
        .map_err(|error| format!("Could not create the voiceover folder: {error}"))?;
    Ok(dir)
}

fn voiceover_stamp() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

#[tauri::command]
pub fn save_voiceover(
    app: AppHandle,
    data: Vec<u8>,
    extension: Option<String>,
    root: Option<String>,
) -> Result<VoiceoverFile, String> {
    let extension = extension.unwrap_or_else(|| "webm".into());
    let path = voiceover_dir(&app, root.as_deref())?
        .join(format!("voiceover-{}.{extension}", voiceover_stamp()));

    fs::write(&path, data).map_err(|error| format!("Could not save the recording: {error}"))?;

    let duration_seconds = media::probe_duration(&path).unwrap_or(0.0);
    Ok(VoiceoverFile {
        path: path.to_string_lossy().to_string(),
        duration_seconds,
    })
}

#[tauri::command]
pub fn import_voiceover(
    app: AppHandle,
    path: String,
    root: Option<String>,
) -> Result<VoiceoverFile, String> {
    let source = PathBuf::from(path);
    if !source.is_file() {
        return Err("The audio file could not be found.".into());
    }

    let extension = source
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("audio")
        .to_lowercase();
    let target = voiceover_dir(&app, root.as_deref())?
        .join(format!("voiceover-{}.{extension}", voiceover_stamp()));

    fs::copy(&source, &target).map_err(|error| format!("Could not import the audio: {error}"))?;

    let duration_seconds = media::probe_duration(&target).unwrap_or(0.0);
    Ok(VoiceoverFile {
        path: target.to_string_lossy().to_string(),
        duration_seconds,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbnailRequest {
    id: String,
    time: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Thumbnail {
    id: String,
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Waveform {
    peaks: Vec<f32>,
    sample_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedFrame {
    path: String,
    time: f64,
}

/// Extracts one small frame per scene with FFmpeg and returns the cached file paths.
#[tauri::command]
pub async fn generate_thumbnails(
    app: AppHandle,
    path: String,
    requests: Vec<ThumbnailRequest>,
    root: Option<String>,
) -> Result<Vec<Thumbnail>, String> {
    // Generated media lives in the project workspace when a project folder is
    // open, and in the app cache otherwise.
    let (cache_dir, objects_dir, db_path) = match root.as_deref() {
        Some(root) => {
            let workspace = PathBuf::from(root).join(PROJECT_WORKSPACE);
            (
                workspace.join("thumbnails"),
                workspace.join("objects"),
                workspace.join("project.db"),
            )
        }
        None => {
            let cache = app
                .path()
                .app_cache_dir()
                .map_err(|error| format!("Could not find the cache folder: {error}"))?;
            let data = app
                .path()
                .app_data_dir()
                .map_err(|error| format!("Could not find the data folder: {error}"))?;
            (
                cache.join("thumbnails"),
                cache.join("objects"),
                data.join("cutcube.db"),
            )
        }
    };
    fs::create_dir_all(&cache_dir)
        .map_err(|error| format!("Could not create the thumbnail folder: {error}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = media::ffmpeg_path()?;
        let source = PathBuf::from(&path);
        let mtime = source_mtime(&source);
        let cache = ArtifactCache::open(&db_path, &objects_dir)?;
        let mut thumbnails = Vec::new();

        for request in requests {
            let stamp = (request.time.max(0.0) * 10.0).round() as i64;
            let variant = format!("{}-{stamp}", slugify(&request.id));

            if let Some(existing) = cache.get("thumbnails", &path, mtime, &variant)? {
                thumbnails.push(Thumbnail {
                    id: request.id,
                    path: existing.to_string_lossy().to_string(),
                });
                continue;
            }

            let file = cache_dir.join(format!("{mtime}-{variant}.jpg"));
            let status = Command::new(&ffmpeg)
                .args([
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-ss",
                    &format!("{:.3}", request.time.max(0.0)),
                    "-i",
                ])
                .arg(&source)
                .args(["-frames:v", "1", "-vf", "scale=228:-2", "-q:v", "5", "-y"])
                .arg(&file)
                .status()
                .map_err(|error| format!("Could not run FFmpeg: {error}"))?;

            if !status.success() {
                continue;
            }

            let bytes = fs::read(&file).map_err(|error| error.to_string())?;
            let stored = cache.put("thumbnails", &path, mtime, &variant, "jpg", &bytes)?;
            let _ = fs::remove_file(&file);

            thumbnails.push(Thumbnail {
                id: request.id,
                path: stored.to_string_lossy().to_string(),
            });
        }

        // Best effort: drop objects nobody has touched in a month.
        let _ = cache.sweep(std::time::Duration::from_secs(60 * 60 * 24 * 30));

        Ok(thumbnails)
    })
    .await
    .map_err(|error| format!("Thumbnail task failed: {error}"))?
}

#[tauri::command]
pub async fn generate_waveform(app: AppHandle, path: String) -> Result<Waveform, String> {
    let source = PathBuf::from(&path);
    if !source.is_file() {
        return Err("The selected audio or video file is missing.".into());
    }

    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("Could not find the app cache: {error}"))?
        .join("cutcube");
    let objects_dir = cache.join("objects");
    let db_path = cache.join("cutcube.db");

    tauri::async_runtime::spawn_blocking(move || {
        let mtime = source_mtime(&source);
        let cache = ArtifactCache::open(&db_path, &objects_dir)?;
        let variant = "400-peaks-v1";
        if let Some(cached) = cache.get("waveforms", &path, mtime, variant)? {
            let bytes = fs::read(cached).map_err(|error| error.to_string())?;
            let peaks = bytes
                .chunks_exact(4)
                .map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
                .collect::<Vec<_>>();
            return Ok(Waveform { sample_count: peaks.len(), peaks });
        }

        let ffmpeg = media::ffmpeg_path()?;
        let status = Command::new(&ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-i"])
            .arg(&source)
            .args([
                "-map",
                "0:a:0",
                "-ac",
                "1",
                "-ar",
                "4000",
                "-f",
                "f32le",
            ])
            .arg("-")
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("Could not start waveform analysis: {error}"))?
            .wait_with_output()
            .map_err(|error| format!("Could not read waveform audio: {error}"))?;

        if !status.status.success() {
            return Err("This file has no readable audio track.".into());
        }

        let mut peaks = Vec::with_capacity(400);
        let chunk_size = status.stdout.len().div_ceil(400);
        if chunk_size == 0 {
            return Err("No audio samples were found.".into());
        }
        for chunk in status.stdout.chunks(chunk_size.max(4)) {
            if chunk.len() < 4 {
                continue;
            }
            let peak = chunk
                .chunks_exact(4)
                .take_while(|sample| sample.len() == 4)
                .map(|sample| f32::from_le_bytes([sample[0], sample[1], sample[2], sample[3]]).abs())
                .fold(0.0_f32, f32::max);
            peaks.push(peak.min(1.0));
        }

        let mut bytes = Vec::with_capacity(peaks.len() * 4);
        for peak in &peaks {
            bytes.extend_from_slice(&peak.to_le_bytes());
        }
        let _ = cache.put("waveforms", &path, mtime, variant, "f32", &bytes)?;
        Ok(Waveform { sample_count: peaks.len(), peaks })
    })
    .await
    .map_err(|error| format!("Waveform task failed: {error}"))?
}

#[tauri::command]
pub async fn extract_preview_frame(
    app: AppHandle,
    path: String,
    time: f64,
) -> Result<ExtractedFrame, String> {
    let source = PathBuf::from(&path);
    if !source.is_file() {
        return Err("The selected video file is missing.".into());
    }

    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("Could not find the app cache: {error}"))?
        .join("cutcube");
    let objects_dir = cache.join("objects");
    let db_path = cache.join("cutcube.db");

    tauri::async_runtime::spawn_blocking(move || {
        let mtime = source_mtime(&source);
        let stamp = (time.max(0.0) * 1000.0).round() as i64;
        let variant = format!("frame-{stamp}-v1");
        let cache = ArtifactCache::open(&db_path, &objects_dir)?;
        if let Some(cached) = cache.get("frames", &path, mtime, &variant)? {
            return Ok(ExtractedFrame { path: cached.to_string_lossy().to_string(), time: time.max(0.0) });
        }

        let ffmpeg = media::ffmpeg_path()?;
        let temporary = std::env::temp_dir().join(format!(
            "cutcube-frame-{}-{}.jpg",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|duration| duration.as_nanos())
                .unwrap_or(0)
        ));
        let status = Command::new(ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-ss"])
            .arg(format!("{:.3}", time.max(0.0)))
            .args(["-i"])
            .arg(&source)
            .args(["-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", "-y"])
            .arg(&temporary)
            .status()
            .map_err(|error| format!("Could not run frame extraction: {error}"))?;
        if !status.success() || !temporary.is_file() {
            let _ = fs::remove_file(&temporary);
            return Err("Could not extract a frame from this video.".into());
        }

        let bytes = fs::read(&temporary).map_err(|error| error.to_string())?;
        let stored = cache.put("frames", &path, mtime, &variant, "jpg", &bytes)?;
        let _ = fs::remove_file(&temporary);
        Ok(ExtractedFrame { path: stored.to_string_lossy().to_string(), time: time.max(0.0) })
    })
    .await
    .map_err(|error| format!("Frame extraction failed: {error}"))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovieInfo {
    name: String,
    size_bytes: u64,
    duration_seconds: Option<f64>,
    extension: String,
    width: u32,
    height: u32,
    video_codec: Option<String>,
    audio_codec: Option<String>,
    fps: f64,
}

#[tauri::command]
pub fn movie_info(path: String) -> Result<MovieInfo, String> {
    let file_path = Path::new(&path);
    let metadata =
        fs::metadata(file_path).map_err(|error| format!("Could not read the file: {error}"))?;

    if !metadata.is_file() {
        return Err("The selected path is not a file.".into());
    }

    let extension = file_path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_lowercase();

    let probe = media::probe(file_path).ok();

    let duration_seconds = probe
        .as_ref()
        .map(|info| info.duration_seconds)
        .filter(|duration| *duration > 0.0)
        .or_else(|| {
            if matches!(extension.as_str(), "mp4" | "m4v" | "mov") {
                read_mp4_duration(file_path).ok().flatten()
            } else {
                None
            }
        });

    Ok(MovieInfo {
        name: file_path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("movie")
            .to_string(),
        size_bytes: metadata.len(),
        duration_seconds,
        extension,
        width: probe.as_ref().map(|info| info.width).unwrap_or(0),
        height: probe.as_ref().map(|info| info.height).unwrap_or(0),
        video_codec: probe.as_ref().map(|info| info.video_codec.clone()),
        audio_codec: probe.as_ref().and_then(|info| info.audio_codec.clone()),
        fps: probe.as_ref().map(|info| info.fps).unwrap_or(0.0),
    })
}

/// Finds scene cuts with FFmpeg and streams progress to the frontend.
#[tauri::command]
pub async fn detect_scenes(app: AppHandle, path: String) -> Result<Vec<media::SceneCut>, String> {
    let file = PathBuf::from(path);
    let duration = media::probe(&file)
        .map(|info| info.duration_seconds)
        .unwrap_or(0.0);

    tauri::async_runtime::spawn_blocking(move || {
        let mut last_emit = std::time::Instant::now()
            .checked_sub(std::time::Duration::from_secs(1))
            .unwrap_or_else(std::time::Instant::now);
        media::detect_scenes(&file, duration, 0.3, |percent| {
            // FFmpeg reports very often: coalesce to ~10 updates a second.
            let now = std::time::Instant::now();
            if percent < 100.0 && now.duration_since(last_emit).as_millis() < 100 {
                return;
            }
            last_emit = now;
            let _ = app.emit("analysis-progress", percent);
        })
    })
    .await
    .map_err(|error| format!("Scene detection failed: {error}"))?
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportScene {
    id: String,
    title: String,
    start: f64,
    end: f64,
    script: String,
    /// The video this scene was cut from. Older projects fall back to `moviePath`.
    #[serde(default)]
    source_path: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPayload {
    project_name: String,
    movie_path: Option<String>,
    format: String,
    script: String,
    mix: media::MixLevels,
    scenes: Vec<ExportScene>,
    #[serde(default)]
    voiceover_path: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    folder: String,
    video_path: Option<String>,
    warning: Option<String>,
}

fn write_bundle(destination: &str, payload: &ExportPayload) -> Result<String, String> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or_default();
    let folder = Path::new(destination).join(format!("{}-{stamp}", slugify(&payload.project_name)));

    fs::create_dir_all(&folder)
        .map_err(|error| format!("Could not create the export folder: {error}"))?;

    let project = serde_json::json!({
        "name": &payload.project_name,
        "moviePath": &payload.movie_path,
        "format": &payload.format,
        "mix": &payload.mix,
        "voiceoverPath": &payload.voiceover_path,
        "scenes": &payload.scenes,
    });

    fs::write(
        folder.join("project.json"),
        serde_json::to_vec_pretty(&project).map_err(|error| error.to_string())?,
    )
    .map_err(|error| format!("Could not write project.json: {error}"))?;

    let mut narration = String::new();
    for scene in &payload.scenes {
        narration.push_str(&format!("## {}\n{}\n\n", scene.title, scene.script.trim()));
    }
    if narration.trim().is_empty() {
        narration = payload.script.clone();
    }

    fs::write(folder.join("script.txt"), narration)
        .map_err(|error| format!("Could not write script.txt: {error}"))?;

    Ok(folder.to_string_lossy().to_string())
}

#[tauri::command]
pub fn export_project(destination: String, payload: ExportPayload) -> Result<String, String> {
    write_bundle(&destination, &payload)
}

/// Writes the project bundle and renders the selected scenes into `reel.mp4`.
#[tauri::command]
pub async fn export_reel(
    app: AppHandle,
    destination: String,
    payload: ExportPayload,
) -> Result<ExportResult, String> {
    let folder = write_bundle(&destination, &payload)?;
    let output = Path::new(&folder).join("reel.mp4");

    let mut sources: Vec<PathBuf> = Vec::new();
    let mut scenes: Vec<media::ReelScene> = Vec::new();
    for scene in &payload.scenes {
        let source = scene
            .source_path
            .as_deref()
            .or(payload.movie_path.as_deref())
            .map(PathBuf::from)
            .filter(|path| path.is_file())
            .ok_or_else(|| "A video used by this reel is no longer available.".to_string())?;
        let index = match sources.iter().position(|entry| entry == &source) {
            Some(index) => index,
            None => {
                sources.push(source);
                sources.len() - 1
            }
        };
        scenes.push(media::ReelScene {
            start: scene.start,
            end: scene.end,
            source: index,
        });
    }

    let voiceover = payload
        .voiceover_path
        .as_ref()
        .map(PathBuf::from)
        .filter(|path| path.is_file());
    let mix = payload.mix.clone();
    let format = payload.format.clone();

    let output_for_task = output.clone();
    let progress_app = app.clone();

    let render = tauri::async_runtime::spawn_blocking(move || {
        media::export_reel(
            &sources,
            &output_for_task,
            &format,
            &scenes,
            voiceover.as_deref(),
            &mix,
            |percent| {
                let _ = progress_app.emit("export-progress", percent);
            },
        )
    })
    .await
    .map_err(|error| format!("Render task failed: {error}"))?;

    match render {
        Ok(()) => Ok(ExportResult {
            folder,
            video_path: Some(output.to_string_lossy().to_string()),
            warning: None,
        }),
        Err(error) => Ok(ExportResult {
            folder,
            video_path: None,
            warning: Some(error),
        }),
    }
}

/// Last-modified stamp used to invalidate cached artifacts when a source changes.
fn source_mtime(source: &Path) -> u64 {
    fs::metadata(source)
        .and_then(|metadata| metadata.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}

fn slugify(value: &str) -> String {
    let mut slug = String::new();
    for character in value.chars() {
        if character.is_ascii_alphanumeric() {
            slug.push(character.to_ascii_lowercase());
        } else if !slug.ends_with('-') {
            slug.push('-');
        }
    }
    let slug = slug.trim_matches('-');
    if slug.is_empty() {
        "untitled-reel".into()
    } else {
        slug.to_string()
    }
}

/// Reads the duration from an MP4/MOV `mvhd` box.
fn read_mp4_duration(path: &Path) -> std::io::Result<Option<f64>> {
    let mut file = fs::File::open(path)?;
    let file_len = file.metadata()?.len();
    let mut offset = 0u64;

    while offset + 8 <= file_len {
        file.seek(SeekFrom::Start(offset))?;
        let mut header = [0u8; 8];
        file.read_exact(&mut header)?;

        let size = u32::from_be_bytes(header[0..4].try_into().unwrap()) as u64;
        let kind = &header[4..8];

        let (box_size, header_len) = if size == 1 {
            let mut large = [0u8; 8];
            file.read_exact(&mut large)?;
            (u64::from_be_bytes(large), 16u64)
        } else if size == 0 {
            (file_len - offset, 8u64)
        } else {
            (size, 8u64)
        };

        if box_size < header_len {
            break;
        }

        if kind == &b"moov"[..] {
            return read_mvhd(&mut file, offset + header_len, box_size - header_len);
        }

        offset += box_size;
    }

    Ok(None)
}

fn read_mvhd(file: &mut fs::File, start: u64, length: u64) -> std::io::Result<Option<f64>> {
    let end = start + length;
    let mut offset = start;

    while offset + 8 <= end {
        file.seek(SeekFrom::Start(offset))?;
        let mut header = [0u8; 8];
        file.read_exact(&mut header)?;

        let size = u32::from_be_bytes(header[0..4].try_into().unwrap()) as u64;
        let kind = &header[4..8];
        let header_len = if size == 1 { 16u64 } else { 8u64 };
        let box_size = if size == 0 { end - offset } else { size };

        if box_size < header_len {
            break;
        }

        if kind == &b"mvhd"[..] {
            let mut payload = vec![0u8; (box_size - header_len).min(64) as usize];
            file.read_exact(&mut payload)?;
            if payload.len() < 20 {
                return Ok(None);
            }

            let version = payload[0];
            let (timescale, duration) = if version == 1 {
                if payload.len() < 32 {
                    return Ok(None);
                }
                (
                    u32::from_be_bytes(payload[20..24].try_into().unwrap()) as f64,
                    u64::from_be_bytes(payload[24..32].try_into().unwrap()) as f64,
                )
            } else {
                (
                    u32::from_be_bytes(payload[12..16].try_into().unwrap()) as f64,
                    u32::from_be_bytes(payload[16..20].try_into().unwrap()) as f64,
                )
            };

            return Ok((timescale > 0.0).then(|| duration / timescale));
        }

        offset += box_size;
    }

    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tear_pbt::prelude::*;

    fn write_fake_mp4(path: &Path, timescale: u32, duration: u32) {
        // A minimal MP4: ftyp box followed by moov > mvhd (version 0).
        let mut mvhd_payload = Vec::new();
        mvhd_payload.extend_from_slice(&[0, 0, 0, 0]); // version + flags
        mvhd_payload.extend_from_slice(&0u32.to_be_bytes()); // creation
        mvhd_payload.extend_from_slice(&0u32.to_be_bytes()); // modification
        mvhd_payload.extend_from_slice(&timescale.to_be_bytes());
        mvhd_payload.extend_from_slice(&duration.to_be_bytes());

        let mvhd_size = 8 + mvhd_payload.len() as u32;
        let moov_size = 8 + mvhd_size;

        let mut bytes = Vec::new();
        bytes.extend_from_slice(&12u32.to_be_bytes());
        bytes.extend_from_slice(b"ftyp");
        bytes.extend_from_slice(b"isom");
        bytes.extend_from_slice(&moov_size.to_be_bytes());
        bytes.extend_from_slice(b"moov");
        bytes.extend_from_slice(&mvhd_size.to_be_bytes());
        bytes.extend_from_slice(b"mvhd");
        bytes.extend_from_slice(&mvhd_payload);
        fs::write(path, bytes).unwrap();
    }

    #[test]
    fn slugifies_project_names() {
        assert_eq!(slugify("Heist Night.mp4"), "heist-night-mp4");
        assert_eq!(slugify("  Vault // break-in  "), "vault-break-in");
        assert_eq!(slugify("!!!"), "untitled-reel");
    }

    #[test]
    fn reads_mp4_duration_from_mvhd() {
        let dir = std::env::temp_dir().join(format!("cutcube-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file_path = dir.join("fake.mp4");

        write_fake_mp4(&file_path, 1000, 42_000);

        assert_eq!(read_mp4_duration(&file_path).unwrap(), Some(42.0));
        fs::remove_dir_all(&dir).ok();
    }

    #[tear_pbt::test]
    fn mp4_duration_matches_mvhd(timescale: u32, duration: u32) {
        assume!(timescale > 0);
        let file_path =
            std::env::temp_dir().join(format!("cutcube-pbt-{}.mp4", std::process::id()));
        write_fake_mp4(&file_path, timescale, duration);

        let parsed = read_mp4_duration(&file_path).unwrap();
        let expected = duration as f64 / timescale as f64;
        prop_assert_eq!(parsed, Some(expected));
    }

    #[test]
    fn scans_a_folder_for_videos() {
        let dir = std::env::temp_dir().join(format!("cutcube-scan-test-{}", std::process::id()));
        let nested = dir.join("season");
        fs::create_dir_all(&nested).unwrap();
        fs::write(dir.join("a.mp4"), b"x").unwrap();
        fs::write(dir.join("notes.txt"), b"x").unwrap();
        fs::write(nested.join("b.MKV"), b"xx").unwrap();

        let found = scan_videos(dir.to_string_lossy().to_string()).unwrap();
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].name, "a.mp4");
        assert_eq!(found[1].name, "b.MKV");
        assert_eq!(found[0].size_bytes, 1);

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn exports_a_project_bundle() {
        let dir = std::env::temp_dir().join(format!("cutcube-export-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();

        let payload = ExportPayload {
            project_name: "Test Reel".into(),
            movie_path: Some("/tmp/movie.mp4".into()),
            format: "vertical".into(),
            script: "Fallback narration".into(),
            mix: media::MixLevels::default(),
            scenes: vec![ExportScene {
                id: "scene-1".into(),
                title: "Opening".into(),
                start: 0.0,
                end: 12.5,
                script: "Hello there.".into(),
                source_path: None,
            }],
            voiceover_path: None,
        };

        let path = export_project(dir.to_string_lossy().to_string(), payload).unwrap();
        let folder = Path::new(&path);

        assert_eq!(
            fs::read_to_string(folder.join("script.txt")).unwrap(),
            "## Opening\nHello there.\n\n"
        );

        let project: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(folder.join("project.json")).unwrap())
                .unwrap();
        assert_eq!(project["format"], "vertical");
        assert_eq!(project["scenes"][0]["title"], "Opening");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn prepares_the_project_workspace() {
        let dir = std::env::temp_dir().join(format!("cutcube-project-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();

        let layout = prepare_project(dir.to_string_lossy().to_string()).unwrap();
        assert!(layout.workspace.ends_with(".cutcube"));
        assert!(Path::new(&layout.workspace).is_dir());
        assert!(Path::new(&layout.objects).is_dir());
        assert!(Path::new(&layout.renders).is_dir());
        assert!(Path::new(&layout.exports).is_dir());
        assert!(layout.database.ends_with("project.db"));

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn skips_the_project_workspace_when_scanning() {
        let dir =
            std::env::temp_dir().join(format!("cutcube-workspace-scan-{}", std::process::id()));
        fs::create_dir_all(dir.join(".cutcube/renders")).unwrap();
        fs::write(dir.join("clip.mp4"), b"x").unwrap();
        fs::write(dir.join(".cutcube/renders/preview.mp4"), b"x").unwrap();

        let found = scan_videos(dir.to_string_lossy().to_string()).unwrap();
        assert_eq!(found.len(), 1);
        assert!(found[0].path.ends_with("clip.mp4"));

        fs::remove_dir_all(&dir).ok();
    }
}
