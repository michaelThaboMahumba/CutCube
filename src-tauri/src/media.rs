use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};

use ffmpeg_sidecar::command::FfmpegCommand;
use ffmpeg_sidecar::event::FfmpegEvent;
use serde::{Deserialize, Serialize};

static CANCEL_REQUESTED: AtomicBool = AtomicBool::new(false);

/// Asks the running FFmpeg job (scene detection or export) to stop.
pub fn request_cancel() {
    CANCEL_REQUESTED.store(true, Ordering::SeqCst);
}

fn reset_cancel() {
    CANCEL_REQUESTED.store(false, Ordering::SeqCst);
}

fn cancel_requested() -> bool {
    CANCEL_REQUESTED.load(Ordering::SeqCst)
}

/// Directory holding the bundled/downloaded FFmpeg binaries.
pub fn tools_dir() -> PathBuf {
    if let Ok(dir) = env::var("CUTCUBE_TOOLS_DIR") {
        return PathBuf::from(dir);
    }
    let home = env::var("HOME")
        .or_else(|_| env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".into());
    PathBuf::from(home)
        .join(".cache")
        .join("cutcube")
        .join("tools")
}

fn resolve_binary(name: &str) -> Option<PathBuf> {
    let filename = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    };
    let local = tools_dir().join(filename);
    if local.is_file() {
        return Some(local);
    }

    let on_path = Command::new(name).arg("-version").output();
    match on_path {
        Ok(output) if output.status.success() => Some(PathBuf::from(name)),
        _ => None,
    }
}

pub fn ffmpeg_path() -> Result<PathBuf, String> {
    resolve_binary("ffmpeg").ok_or_else(|| {
        "FFmpeg was not found. Install it or place the binary in the CutCube tools folder."
            .to_string()
    })
}

pub fn ffprobe_path() -> Result<PathBuf, String> {
    resolve_binary("ffprobe").ok_or_else(|| {
        "FFprobe was not found. Install it or place the binary in the CutCube tools folder."
            .to_string()
    })
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub duration_seconds: f64,
    pub width: u32,
    pub height: u32,
    pub video_codec: String,
    pub audio_codec: Option<String>,
    pub fps: f64,
}

#[derive(Deserialize)]
struct ProbeOutput {
    format: Option<ProbeFormat>,
    streams: Vec<ProbeStream>,
}

#[derive(Deserialize)]
struct ProbeFormat {
    duration: Option<String>,
}

#[derive(Deserialize)]
struct ProbeStream {
    codec_type: String,
    codec_name: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    avg_frame_rate: Option<String>,
    duration: Option<String>,
}

fn parse_rate(value: &str) -> f64 {
    let mut parts = value.split('/');
    let numerator = parts.next().and_then(|part| part.parse::<f64>().ok());
    let denominator = parts.next().and_then(|part| part.parse::<f64>().ok());
    match (numerator, denominator) {
        (Some(num), Some(den)) if den > 0.0 => num / den,
        _ => 0.0,
    }
}

/// Probes a media file with FFprobe.
pub fn probe(path: &Path) -> Result<MediaInfo, String> {
    let output = Command::new(ffprobe_path()?)
        .args([
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(path)
        .output()
        .map_err(|error| format!("Could not run FFprobe: {error}"))?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }

    let probe: ProbeOutput = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("Could not read FFprobe output: {error}"))?;

    let video = probe
        .streams
        .iter()
        .find(|stream| stream.codec_type == "video")
        .ok_or_else(|| "The file has no video stream.".to_string())?;
    let audio = probe
        .streams
        .iter()
        .find(|stream| stream.codec_type == "audio");

    let duration = probe
        .format
        .as_ref()
        .and_then(|format| format.duration.as_deref())
        .and_then(|value| value.parse::<f64>().ok())
        .or_else(|| {
            video
                .duration
                .as_deref()
                .and_then(|value| value.parse::<f64>().ok())
        })
        .unwrap_or(0.0);

    Ok(MediaInfo {
        duration_seconds: duration,
        width: video.width.unwrap_or(0),
        height: video.height.unwrap_or(0),
        video_codec: video.codec_name.clone().unwrap_or_default(),
        audio_codec: audio.and_then(|stream| stream.codec_name.clone()),
        fps: video
            .avg_frame_rate
            .as_deref()
            .map(parse_rate)
            .unwrap_or(0.0),
    })
}

/// Reads only the container duration, so audio-only files work too.
pub fn probe_duration(path: &Path) -> Result<f64, String> {
    let output = Command::new(ffprobe_path()?)
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
        ])
        .arg(path)
        .output()
        .map_err(|error| format!("Could not run FFprobe: {error}"))?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }

    String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse::<f64>()
        .map_err(|error| format!("Could not read the duration: {error}"))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SceneCut {
    pub start: f64,
    pub end: f64,
}

/// Finds scene changes with FFmpeg's scene score filter.
pub fn detect_scenes(
    path: &Path,
    duration: f64,
    threshold: f64,
    mut on_progress: impl FnMut(f64),
) -> Result<Vec<SceneCut>, String> {
    let ffmpeg = ffmpeg_path()?;
    reset_cancel();
    let filter = format!("scale=320:-2,select='gt(scene,{threshold})',showinfo");

    let mut command = FfmpegCommand::new_with_path(&ffmpeg);
    command
        .hide_banner()
        .input(path)
        .args(["-vf", filter.as_str(), "-an", "-f", "null", "-"]);

    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not start FFmpeg: {error}"))?;

    let mut cuts = vec![0.0_f64];
    let mut cancelled = false;
    {
        let iter = child
            .iter()
            .map_err(|error| format!("Could not read FFmpeg output: {error}"))?;

        for event in iter {
            if cancel_requested() {
                cancelled = true;
                break;
            }
            match event {
                FfmpegEvent::Log(_, line) => {
                    if let Some(position) = line.find("pts_time:") {
                        let rest = &line[position + "pts_time:".len()..];
                        let token: String = rest
                            .chars()
                            .take_while(|character| character.is_ascii_digit() || *character == '.')
                            .collect();
                        if let Ok(time) = token.parse::<f64>() {
                            cuts.push(time);
                        }
                    }
                }
                FfmpegEvent::Progress(progress) => {
                    if duration > 0.0 {
                        if let Some(time) = parse_progress_time(&progress.time) {
                            on_progress((time / duration * 100.0).clamp(0.0, 99.0));
                        }
                    }
                }
                FfmpegEvent::Error(error) => return Err(error),
                _ => {}
            }
        }
    }

    if cancelled {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Cancelled.".to_string());
    }

    let status = child
        .wait()
        .map_err(|error| format!("FFmpeg did not finish: {error}"))?;
    if !status.success() {
        return Err("FFmpeg could not analyze this file.".to_string());
    }

    cuts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    cuts.dedup_by(|a, b| (*a - *b).abs() < 0.25);

    let mut scenes = Vec::new();
    for (index, start) in cuts.iter().enumerate() {
        let end =
            cuts.get(index + 1)
                .copied()
                .unwrap_or(if duration > 0.0 { duration } else { *start });
        if end - start >= 1.0 {
            scenes.push(SceneCut { start: *start, end });
        }
    }

    on_progress(100.0);
    Ok(scenes)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReelScene {
    pub start: f64,
    pub end: f64,
    /// Index of the source video in the export input list.
    #[serde(default)]
    pub source: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MixLevels {
    pub narration: f64,
    pub movie: f64,
    pub music: f64,
    pub ducking: bool,
}

impl Default for MixLevels {
    fn default() -> Self {
        Self {
            narration: 80.0,
            movie: 35.0,
            music: 20.0,
            ducking: true,
        }
    }
}

/// Builds the FFmpeg `filter_complex` graph for a reel export.
///
/// `audio_inputs[i]` says whether source input `i` has an audio stream;
/// `voiceover_input` is the input index of the narration track, if any.
pub fn build_filter_graph(
    format: &str,
    scenes: &[ReelScene],
    audio_inputs: &[bool],
    voiceover_input: Option<usize>,
    mix: &MixLevels,
) -> Result<String, String> {
    if scenes.is_empty() {
        return Err("No scenes to export.".into());
    }

    let (width, height) = if format == "horizontal" {
        (1920, 1080)
    } else {
        (1080, 1920)
    };
    // One source keeps the original pipeline. Several sources must be made
    // identical (size, sar, fps, sample format) before concat can join them.
    let multiple_sources = audio_inputs.len() > 1;
    let want_audio = audio_inputs.iter().any(|has_audio| *has_audio) || voiceover_input.is_some();

    let mut graph = String::new();
    let mut concat_inputs = String::new();

    for (index, scene) in scenes.iter().enumerate() {
        let source = scene.source;
        let start = scene.start.max(0.0);
        let end = scene.end.max(start + 0.1);
        let length = end - start;

        let normalize = if multiple_sources {
            format!(",scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1,fps=30")
        } else {
            String::new()
        };
        graph.push_str(&format!(
            "[{source}:v]trim=start={start:.3}:end={end:.3},setpts=PTS-STARTPTS{normalize}[v{index}];"
        ));

        if want_audio {
            if audio_inputs.get(source).copied().unwrap_or(false) {
                let resample = if multiple_sources {
                    ",aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"
                } else {
                    ""
                };
                graph.push_str(&format!(
                    "[{source}:a]atrim=start={start:.3}:end={end:.3},asetpts=PTS-STARTPTS{resample}[a{index}];"
                ));
            } else {
                graph.push_str(&format!(
                    "anullsrc=r=48000:cl=stereo,atrim=0:{length:.3},asetpts=PTS-STARTPTS[a{index}];"
                ));
            }
            concat_inputs.push_str(&format!("[v{index}][a{index}]"));
        } else {
            concat_inputs.push_str(&format!("[v{index}]"));
        }
    }

    let count = scenes.len();
    if want_audio {
        graph.push_str(&format!("{concat_inputs}concat=n={count}:v=1:a=1[vc][ac];"));
    } else {
        graph.push_str(&format!("{concat_inputs}concat=n={count}:v=1:a=0[vc];"));
    }

    if multiple_sources {
        graph.push_str("[vc]setsar=1[vout];");
    } else {
        graph.push_str(&format!(
            "[vc]scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1[vout];"
        ));
    }

    if want_audio {
        let movie_volume = (mix.movie / 100.0).clamp(0.0, 2.0);
        let narration_volume = (mix.narration / 100.0).clamp(0.0, 2.0);

        if let Some(voiceover) = voiceover_input {
            let duck = if mix.ducking { 0.55 } else { 1.0 };
            graph.push_str(&format!("[ac]volume={:.2}[amovie];", movie_volume * duck));
            graph.push_str(&format!(
                "[{voiceover}:a]volume={:.2},aresample=48000[avo];",
                narration_volume
            ));
            graph.push_str("[amovie][avo]amix=inputs=2:duration=first:dropout_transition=2[aout]");
        } else {
            graph.push_str(&format!("[ac]volume={movie_volume:.2}[aout]"));
        }
    }

    Ok(graph)
}

/// Renders the selected scenes into a single reel. Scenes may come from
/// several source videos; each is trimmed from its own input.
pub fn export_reel(
    sources: &[PathBuf],
    output: &Path,
    format: &str,
    scenes: &[ReelScene],
    voiceover: Option<&Path>,
    mix: &MixLevels,
    mut on_progress: impl FnMut(f64),
) -> Result<(), String> {
    if sources.is_empty() {
        return Err("No videos to export.".into());
    }

    let ffmpeg = ffmpeg_path()?;
    reset_cancel();

    let audio_inputs: Vec<bool> = sources
        .iter()
        .map(|source| {
            probe(source)
                .map(|info| info.audio_codec.is_some())
                .unwrap_or(false)
        })
        .collect();
    let voiceover_input = voiceover.map(|_| sources.len());
    let graph = build_filter_graph(format, scenes, &audio_inputs, voiceover_input, mix)?;

    let mut command = FfmpegCommand::new_with_path(&ffmpeg);
    command.hide_banner();
    for source in sources {
        command.input(source);
    }
    if let Some(voiceover) = voiceover {
        command.input(voiceover);
    }

    let has_audio = audio_inputs.iter().any(|has_audio| *has_audio) || voiceover.is_some();

    command.args(["-filter_complex", graph.as_str(), "-map", "[vout]"]);
    if has_audio {
        command.args(["-map", "[aout]", "-c:a", "aac", "-b:a", "192k"]);
    } else {
        command.args(["-an"]);
    }

    command
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-movflags",
            "+faststart",
        ])
        .overwrite()
        .output(output);

    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not start FFmpeg: {error}"))?;

    let total: f64 = scenes
        .iter()
        .map(|scene| (scene.end - scene.start).max(0.0))
        .sum::<f64>()
        .max(0.1);

    let mut cancelled = false;
    {
        let iter = child
            .iter()
            .map_err(|error| format!("Could not read FFmpeg output: {error}"))?;

        for event in iter {
            if cancel_requested() {
                cancelled = true;
                break;
            }
            match event {
                FfmpegEvent::Progress(progress) => {
                    if let Some(time) = parse_progress_time(&progress.time) {
                        on_progress((time / total * 100.0).clamp(0.0, 99.0));
                    }
                }
                FfmpegEvent::Error(error) => return Err(error),
                _ => {}
            }
        }
    }

    if cancelled {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Cancelled.".to_string());
    }

    let status = child
        .wait()
        .map_err(|error| format!("FFmpeg did not finish: {error}"))?;
    if !status.success() {
        return Err("FFmpeg could not render the reel.".to_string());
    }

    on_progress(100.0);
    Ok(())
}

fn parse_progress_time(value: &str) -> Option<f64> {
    let mut parts = value.split(':');
    let hours: f64 = parts.next()?.parse().ok()?;
    let minutes: f64 = parts.next()?.parse().ok()?;
    let seconds: f64 = parts.next()?.parse().ok()?;
    Some(hours * 3600.0 + minutes * 60.0 + seconds)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tear_pbt::prelude::*;

    #[test]
    fn parses_progress_time() {
        assert_eq!(parse_progress_time("00:03:29.04"), Some(209.04));
        assert_eq!(parse_progress_time("01:00:00.00"), Some(3600.0));
        assert_eq!(parse_progress_time("bogus"), None);
    }

    #[test]
    fn graph_trims_every_scene_and_concatenates() {
        let scenes = vec![
            ReelScene {
                start: 1.0,
                end: 4.0,
                source: 0,
            },
            ReelScene {
                start: 10.0,
                end: 12.5,
                source: 0,
            },
        ];
        let graph = build_filter_graph(
            "vertical",
            &scenes,
            &[true],
            None,
            &MixLevels::default(),
        )
        .unwrap();

        assert!(graph.contains("[0:v]trim=start=1.000:end=4.000"));
        assert!(graph.contains("[0:v]trim=start=10.000:end=12.500"));
        assert!(graph.contains("concat=n=2:v=1:a=1"));
        assert!(graph.contains("scale=1080:1920"));
    }

    #[test]
    fn graph_rejects_empty_scene_lists() {
        assert!(build_filter_graph("vertical", &[], &[true], None, &MixLevels::default()).is_err());
    }

    #[test]
    fn graph_reads_each_scene_from_its_own_source() {
        let scenes = vec![
            ReelScene {
                start: 0.0,
                end: 1.0,
                source: 0,
            },
            ReelScene {
                start: 2.0,
                end: 3.0,
                source: 1,
            },
            ReelScene {
                start: 4.0,
                end: 5.0,
                source: 0,
            },
        ];
        let graph = build_filter_graph(
            "vertical",
            &scenes,
            &[true, false],
            Some(2),
            &MixLevels::default(),
        )
        .unwrap();

        assert!(graph.contains("[0:v]trim=start=0.000:end=1.000"));
        assert!(graph.contains("[1:v]trim=start=2.000:end=3.000"));
        assert!(graph.contains("[0:v]trim=start=4.000:end=5.000"));
        // The second source has no audio, so its segment gets silence.
        assert!(graph.contains("anullsrc=r=48000:cl=stereo"));
        // Voiceover is the input after the two sources.
        assert!(graph.contains("[2:a]volume="));
        assert!(graph.contains("concat=n=3:v=1:a=1"));
        // Every segment is normalized before concat.
        assert!(graph.contains("scale=1080:1920:force_original_aspect_ratio=increase"));
    }

    #[tear_pbt::test]
    fn graph_has_a_trim_and_concat_entry_for_every_scene() {
        property(
            gens::vec(
                gens::tuple((gens::f64_range(0.0..=600.0), gens::f64_range(0.0..=600.0))),
                1..=8,
            ),
            |_cx, pairs| {
                let scenes: Vec<ReelScene> = pairs
                    .into_iter()
                    .map(|(a, b)| ReelScene {
                        start: a.min(b),
                        end: a.max(b) + 0.1,
                        source: 0,
                    })
                    .collect();

                let graph = build_filter_graph(
                    "vertical",
                    &scenes,
                    &[true],
                    None,
                    &MixLevels::default(),
                )
                .unwrap();

                for index in 0..scenes.len() {
                    prop_assert!(graph.contains(&format!("[v{index}]")));
                    prop_assert!(graph.contains(&format!("[a{index}]")));
                }
                prop_assert!(graph.contains(&format!("concat=n={}:v=1:a=1", scenes.len())));
            },
        )
        .check();
    }

    #[test]
    fn renders_a_reel_when_ffmpeg_is_available() {
        let Ok(ffmpeg) = ffmpeg_path() else {
            return;
        };

        let dir = std::env::temp_dir().join(format!("cutcube-reel-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let source = dir.join("source.mp4");

        let status = Command::new(ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=320x240:rate=24:duration=2",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=2",
                "-shortest",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-y",
            ])
            .arg(&source)
            .status()
            .unwrap();
        assert!(status.success());

        let output = dir.join("reel.mp4");
        export_reel(
            &[source.clone()],
            &output,
            "vertical",
            &[ReelScene {
                start: 0.2,
                end: 1.2,
                source: 0,
            }],
            None,
            &MixLevels::default(),
            |_| {},
        )
        .unwrap();

        assert!(output.is_file());
        let info = probe(&output).unwrap();
        assert!(
            info.duration_seconds > 0.5,
            "duration was {}",
            info.duration_seconds
        );

        fs::remove_dir_all(&dir).ok();
    }
}
