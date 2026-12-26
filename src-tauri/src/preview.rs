use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, UNIX_EPOCH};

use tauri::{AppHandle, Manager};

use crate::{commands::PROJECT_WORKSPACE, media};

const PROXY_TIMEOUT: Duration = Duration::from_secs(180);
static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

#[tauri::command]
pub async fn create_preview_proxy(
    app: AppHandle,
    path: String,
    root: Option<String>,
) -> Result<String, String> {
    let source = PathBuf::from(path);
    if !source.is_file() {
        return Err("The video file is missing or unavailable.".to_string());
    }
    let output_dir = match root {
        Some(root) => PathBuf::from(root).join(PROJECT_WORKSPACE).join("renders"),
        None => app
            .path()
            .app_cache_dir()
            .map_err(|error| {
                log::error!("Could not locate app preview cache: {error}");
                "Could not prepare a place to save the preview.".to_string()
            })?
            .join("renders"),
    };
    fs::create_dir_all(&output_dir).map_err(|error| {
        log::error!("Could not create preview output directory: {error}");
        "Could not prepare a place to save the preview.".to_string()
    })?;

    tauri::async_runtime::spawn_blocking(move || render_proxy(&source, &output_dir))
        .await
        .map_err(|error| {
            log::error!("Preview task failed: {error}");
            "Could not finish preparing the video preview.".to_string()
        })?
}

fn proxy_cache_name(source: &Path, size: u64, modified_nanos: u128) -> String {
    let mut hasher = DefaultHasher::new();
    source.to_string_lossy().hash(&mut hasher);
    size.hash(&mut hasher);
    modified_nanos.hash(&mut hasher);
    format!("preview-{:016x}.mp4", hasher.finish())
}

fn cleanup_temporary(path: &Path) {
    if let Err(error) = fs::remove_file(path) {
        if error.kind() != std::io::ErrorKind::NotFound {
            log::warn!("Could not remove temporary preview file: {error}");
        }
    }
}

fn stop_child(child: &mut Child) {
    if let Err(error) = child.kill() {
        log::debug!("Preview process was already stopped: {error}");
    }
    if let Err(error) = child.wait() {
        log::warn!("Could not wait for preview process shutdown: {error}");
    }
}

fn render_proxy(source: &Path, output_dir: &Path) -> Result<String, String> {
    media::probe(source).map_err(|error| {
        log::error!("Could not inspect video for preview: {error}");
        "Could not read this video for preview.".to_string()
    })?;
    let metadata =
        fs::metadata(source).map_err(|_| "The video file is unavailable.".to_string())?;
    let modified = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |time| time.as_nanos());
    let output = output_dir.join(proxy_cache_name(source, metadata.len(), modified));
    if output.is_file() && fs::metadata(&output).is_ok_and(|file| file.len() > 0) {
        return Ok(output.to_string_lossy().to_string());
    }

    let temp_id = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let temporary = output_dir.join(format!("preview-{}-{temp_id}.part.mp4", std::process::id()));
    let ffmpeg = media::ffmpeg_path().map_err(|error| {
        log::error!("FFmpeg is unavailable for preview generation: {error}");
        "The media tools are unavailable.".to_string()
    })?;
    let mut child = Command::new(ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-i"])
        .arg(source)
        .args([
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-vf",
            "scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "28",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            "-y",
        ])
        .arg(&temporary)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Could not start preview generation.".to_string())?;

    let deadline = Instant::now() + PROXY_TIMEOUT;
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(_)) => {
                cleanup_temporary(&temporary);
                return Err("Could not create a preview copy of this video.".to_string());
            }
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(100)),
            Ok(None) => {
                stop_child(&mut child);
                cleanup_temporary(&temporary);
                return Err("Preview generation took too long. Try a shorter video.".to_string());
            }
            Err(_) => {
                stop_child(&mut child);
                cleanup_temporary(&temporary);
                return Err("Could not finish generating the preview.".to_string());
            }
        }
    }

    if let Err(error) = fs::rename(&temporary, &output) {
        cleanup_temporary(&temporary);
        log::error!("Could not move generated preview into cache: {error}");
        return Err("Could not save the preview copy.".to_string());
    }
    Ok(output.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_preview_name_does_not_include_source_path() {
        let name = proxy_cache_name(Path::new("/private/movies/../../secret.mp4"), 1, 0);

        assert!(name.starts_with("preview-"));
        assert!(!name.contains("/"));
        assert!(name.ends_with(".mp4"));
    }

    #[test]
    fn source_revision_changes_preview_cache_name() {
        let source = Path::new("/private/movies/movie.mp4");
        assert_ne!(
            proxy_cache_name(source, 1, 0),
            proxy_cache_name(source, 2, 0),
        );
    }
}
