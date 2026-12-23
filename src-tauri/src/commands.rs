use crate::media;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::Command;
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

/// Asks the running FFmpeg job to stop.
#[tauri::command]
pub fn cancel_job() {
    media::request_cancel();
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

fn voiceover_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not find the app data folder: {error}"))?
        .join("voiceovers");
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
) -> Result<VoiceoverFile, String> {
    let extension = extension.unwrap_or_else(|| "webm".into());
    let path = voiceover_dir(&app)?.join(format!("voiceover-{}.{extension}", voiceover_stamp()));

    fs::write(&path, data).map_err(|error| format!("Could not save the recording: {error}"))?;

    let duration_seconds = media::probe_duration(&path).unwrap_or(0.0);
    Ok(VoiceoverFile {
        path: path.to_string_lossy().to_string(),
        duration_seconds,
    })
}

#[tauri::command]
pub fn import_voiceover(app: AppHandle, path: String) -> Result<VoiceoverFile, String> {
    let source = PathBuf::from(path);
    if !source.is_file() {
        return Err("The audio file could not be found.".into());
    }

    let extension = source
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("audio")
        .to_lowercase();
    let target = voiceover_dir(&app)?.join(format!("voiceover-{}.{extension}", voiceover_stamp()));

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
    data_url: String,
}

/// Extracts one small frame per scene with FFmpeg and returns them as data URLs.
#[tauri::command]
pub async fn generate_thumbnails(
    app: AppHandle,
    path: String,
    requests: Vec<ThumbnailRequest>,
) -> Result<Vec<Thumbnail>, String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("Could not find the cache folder: {error}"))?
        .join("thumbnails");
    fs::create_dir_all(&cache_dir)
        .map_err(|error| format!("Could not create the thumbnail folder: {error}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = media::ffmpeg_path()?;
        let source = PathBuf::from(path);
        let mut thumbnails = Vec::new();

        for request in requests {
            let file = cache_dir.join(format!("{}.jpg", slugify(&request.id)));

            if !file.is_file() {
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
            }

            let bytes = fs::read(&file).map_err(|error| error.to_string())?;
            let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
            thumbnails.push(Thumbnail {
                id: request.id,
                data_url: format!("data:image/jpeg;base64,{encoded}"),
            });
        }

        Ok(thumbnails)
    })
    .await
    .map_err(|error| format!("Thumbnail task failed: {error}"))?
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
        media::detect_scenes(&file, duration, 0.3, |percent| {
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

    let movie = payload
        .movie_path
        .as_ref()
        .map(PathBuf::from)
        .filter(|path| path.is_file())
        .ok_or_else(|| "The movie file is no longer available.".to_string())?;

    let output = Path::new(&folder).join("reel.mp4");
    let scenes: Vec<media::ReelScene> = payload
        .scenes
        .iter()
        .map(|scene| media::ReelScene {
            start: scene.start,
            end: scene.end,
        })
        .collect();

    let voiceover = payload
        .voiceover_path
        .as_ref()
        .map(PathBuf::from)
        .filter(|path| path.is_file());
    let mix = payload.mix.clone();
    let format = payload.format.clone();
    let has_audio = media::probe(&movie)
        .map(|info| info.audio_codec.is_some())
        .unwrap_or(true);

    let output_for_task = output.clone();
    let progress_app = app.clone();

    let render = tauri::async_runtime::spawn_blocking(move || {
        media::export_reel(
            &movie,
            &output_for_task,
            &format,
            &scenes,
            voiceover.as_deref(),
            &mix,
            has_audio,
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
}
