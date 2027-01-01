use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;

use rusqlite::Connection;
use serde::Deserialize;

use crate::db::{MediaInfo, insert_media_tags};

pub const AUDIO_EXTENSIONS: &[&str] = &[
    "mp3", "flac", "ogg", "opus", "wav", "aiff", "aif", "m4a", "m4b", "aac", "wma", "ape", "wv",
    "mpc",
];
pub const VIDEO_EXTENSIONS: &[&str] = &["mp4", "m4v", "mov", "avi", "mkv", "wmv", "webm", "flv"];

pub fn is_media_file(extension: Option<&str>) -> bool {
    extension
        .map(|e| {
            let e = e.to_lowercase();
            AUDIO_EXTENSIONS.contains(&e.as_str()) || VIDEO_EXTENSIONS.contains(&e.as_str())
        })
        .unwrap_or(false)
}

// A Finder-launched app does not inherit the shell PATH, so Homebrew's dirs are searched too.
const FFPROBE_DIRS: &[&str] = &["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"];

pub fn find_ffprobe() -> Option<PathBuf> {
    let path_dirs = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect::<Vec<_>>())
        .unwrap_or_default();
    path_dirs
        .into_iter()
        .chain(FFPROBE_DIRS.iter().map(PathBuf::from))
        .map(|dir| dir.join("ffprobe"))
        .find(|candidate| candidate.is_file() && runs(candidate))
}

// A Homebrew upgrade can leave ffprobe in place but unable to start.
fn runs(ffprobe: &Path) -> bool {
    Command::new(ffprobe)
        .arg("-version")
        .output()
        .is_ok_and(|o| o.status.success())
}

#[derive(Deserialize)]
struct Probe {
    #[serde(default)]
    format: ProbeFormat,
    #[serde(default)]
    streams: Vec<ProbeStream>,
}

#[derive(Deserialize, Default)]
struct ProbeFormat {
    duration: Option<String>,
    bit_rate: Option<String>,
    #[serde(default)]
    tags: HashMap<String, String>,
}

#[derive(Deserialize)]
struct ProbeStream {
    codec_type: Option<String>,
    codec_name: Option<String>,
    sample_rate: Option<String>,
    channels: Option<u8>,
    avg_frame_rate: Option<String>,
    r_frame_rate: Option<String>,
    #[serde(default)]
    disposition: HashMap<String, i64>,
    #[serde(default)]
    tags: HashMap<String, String>,
}

fn frame_rate(rate: Option<&str>) -> Option<f64> {
    let (num, den) = rate?.split_once('/')?;
    let (num, den): (f64, f64) = (num.parse().ok()?, den.parse().ok()?);
    (num > 0.0 && den > 0.0).then_some(num / den)
}

fn leading_number(value: &str) -> Option<u32> {
    let digits: String = value
        .trim()
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    digits.parse().ok()
}

pub(crate) fn parse_probe(json: &str) -> Option<MediaInfo> {
    let probe: Probe = serde_json::from_str(json).ok()?;
    let duration_secs = probe
        .format
        .duration
        .as_deref()
        .and_then(|d| d.parse::<f64>().ok())
        .filter(|d| *d > 0.0);
    let bitrate = probe
        .format
        .bit_rate
        .as_deref()
        .and_then(|b| b.parse::<u64>().ok())
        .and_then(|b| u32::try_from((b + 500) / 1000).ok());

    let is = |s: &&ProbeStream, kind: &str| s.codec_type.as_deref() == Some(kind);
    let video = probe
        .streams
        .iter()
        .find(|s| is(s, "video") && s.disposition.get("attached_pic") != Some(&1));

    if let Some(video) = video {
        return Some(MediaInfo {
            duration_secs,
            bitrate,
            video_codec: video.codec_name.clone(),
            fps: frame_rate(video.avg_frame_rate.as_deref())
                .or_else(|| frame_rate(video.r_frame_rate.as_deref())),
            ..Default::default()
        });
    }

    let audio = probe.streams.iter().find(|s| is(s, "audio"))?;
    let mut tags: HashMap<String, String> = HashMap::new();
    for (key, value) in audio.tags.iter().chain(&probe.format.tags) {
        tags.insert(key.to_lowercase(), value.trim().to_string());
    }
    let tag = |key: &str| tags.get(key).filter(|v| !v.is_empty()).cloned();

    Some(MediaInfo {
        duration_secs,
        bitrate,
        sample_rate: audio.sample_rate.as_deref().and_then(|r| r.parse().ok()),
        channels: audio.channels,
        title: tag("title"),
        artist: tag("artist").or_else(|| tag("album_artist")),
        album: tag("album"),
        genre: tag("genre"),
        year: tag("date")
            .or_else(|| tag("year"))
            .as_deref()
            .and_then(leading_number),
        track_number: tag("track").as_deref().and_then(leading_number),
        ..Default::default()
    })
}

fn readable(path: &Path) -> bool {
    std::fs::File::open(path)
        .and_then(|mut f| f.read(&mut [0u8; 1]))
        .is_ok()
}

pub fn extract_and_store_tags(
    conn: &Connection,
    ffprobe: &Path,
    file_entry_id: i64,
    file_path: &Path,
) -> Result<bool, String> {
    if !readable(file_path) {
        return Ok(false);
    }
    let Ok(output) = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(file_path)
        .output()
    else {
        return Ok(false);
    };

    let info = output
        .status
        .success()
        .then(|| parse_probe(&String::from_utf8_lossy(&output.stdout)))
        .flatten();
    let stored = info.is_some();
    insert_media_tags(conn, file_entry_id, &info.unwrap_or_default())
        .map_err(|e| format!("failed to insert media tags for {file_path:?}: {e}"))?;
    Ok(stored)
}

#[cfg(test)]
mod tests {
    use super::{extract_and_store_tags, find_ffprobe, is_media_file, parse_probe, runs};
    use crate::db::{get_media_tags, insert_catalog, insert_file_entry, run_migrations};
    use rusqlite::Connection;
    use std::path::PathBuf;

    #[test]
    fn recognizes_media_extensions() {
        assert!(is_media_file(Some("mp3")));
        assert!(is_media_file(Some("MP3")));
        assert!(is_media_file(Some("flac")));
        assert!(is_media_file(Some("mp4")));
        assert!(is_media_file(Some("mkv")));
        assert!(is_media_file(Some("webm")));
    }

    #[test]
    fn rejects_non_media() {
        assert!(!is_media_file(Some("txt")));
        assert!(!is_media_file(Some("")));
        assert!(!is_media_file(None));
    }

    const MKV_PROBE: &str = r#"{
        "streams": [
            {"codec_type": "video", "codec_name": "hevc", "avg_frame_rate": "24000/1001",
             "r_frame_rate": "24000/1001", "disposition": {"attached_pic": 0}},
            {"codec_type": "audio", "codec_name": "ac3", "sample_rate": "48000", "channels": 6,
             "avg_frame_rate": "0/0"}
        ],
        "format": {"duration": "2730.353000", "bit_rate": "1650520",
                   "tags": {"title": "DS9 S02E03 The Siege  [1080p x265 10bit Joy][UTR]"}}
    }"#;

    const MP3_PROBE: &str = r#"{
        "streams": [
            {"codec_type": "audio", "codec_name": "mp3", "sample_rate": "44100", "channels": 2},
            {"codec_type": "video", "codec_name": "mjpeg", "avg_frame_rate": "90000/1",
             "disposition": {"attached_pic": 1}}
        ],
        "format": {"duration": "215.4", "bit_rate": "320000",
                   "tags": {"TITLE": "Song", "artist": "Band", "album": "LP", "genre": "Rock",
                            "date": "2004-05-01", "track": "3/12"}}
    }"#;

    #[test]
    fn a_video_keeps_only_duration_bitrate_codec_and_fps() {
        let info = parse_probe(MKV_PROBE).unwrap();
        assert_eq!(info.duration_secs, Some(2730.353));
        assert_eq!(info.bitrate, Some(1651));
        assert_eq!(info.video_codec.as_deref(), Some("hevc"));
        assert!((info.fps.unwrap() - 23.976).abs() < 0.001);
        assert_eq!(
            (info.title, info.sample_rate, info.channels),
            (None, None, None),
            "title, sample rate and channels are not shown for video"
        );
    }

    #[test]
    fn music_reads_tags_and_ignores_cover_art_as_video() {
        let info = parse_probe(MP3_PROBE).unwrap();
        assert_eq!(info.video_codec, None, "embedded cover art is not a video");
        assert_eq!(info.fps, None);
        assert_eq!(info.sample_rate, Some(44100));
        assert_eq!(info.channels, Some(2));
        assert_eq!(info.bitrate, Some(320));
        assert_eq!(
            info.title.as_deref(),
            Some("Song"),
            "tag keys are case-insensitive"
        );
        assert_eq!(info.artist.as_deref(), Some("Band"));
        assert_eq!(info.year, Some(2004));
        assert_eq!(info.track_number, Some(3));
    }

    #[test]
    fn output_without_media_streams_is_not_media() {
        assert!(parse_probe(r#"{"streams": [], "format": {}}"#).is_none());
        assert!(parse_probe("not json").is_none());
    }

    struct TempFile {
        path: PathBuf,
    }

    impl TempFile {
        fn new(name: &str, bytes: &[u8]) -> Self {
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir().join(format!(
                "kathaloq-media-{}-{nanos}-{name}",
                std::process::id()
            ));
            std::fs::write(&path, bytes).unwrap();
            TempFile { path }
        }
    }

    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.path);
        }
    }

    fn wav_bytes(frames: u32) -> Vec<u8> {
        let channels: u16 = 2;
        let sample_rate: u32 = 44100;
        let bits: u16 = 16;
        let block_align: u16 = channels * bits / 8;
        let byte_rate: u32 = sample_rate * u32::from(block_align);
        let data_len: u32 = frames * u32::from(block_align);

        let mut b = Vec::new();
        b.extend_from_slice(b"RIFF");
        b.extend_from_slice(&(36 + data_len).to_le_bytes());
        b.extend_from_slice(b"WAVE");
        b.extend_from_slice(b"fmt ");
        b.extend_from_slice(&16u32.to_le_bytes());
        b.extend_from_slice(&1u16.to_le_bytes());
        b.extend_from_slice(&channels.to_le_bytes());
        b.extend_from_slice(&sample_rate.to_le_bytes());
        b.extend_from_slice(&byte_rate.to_le_bytes());
        b.extend_from_slice(&block_align.to_le_bytes());
        b.extend_from_slice(&bits.to_le_bytes());
        b.extend_from_slice(b"data");
        b.extend_from_slice(&data_len.to_le_bytes());
        b.resize(b.len() + data_len as usize, 0);
        b
    }

    fn ffprobe() -> PathBuf {
        find_ffprobe().expect("a working ffprobe must be installed")
    }

    #[test]
    fn a_program_that_fails_to_start_does_not_count_as_ffprobe() {
        assert!(runs(&ffprobe()));
        assert!(!runs(&PathBuf::from("/usr/bin/false")));
        assert!(!runs(&PathBuf::from("/nonexistent/ffprobe")));
    }

    fn db_with_file(ext: &str) -> (Connection, i64) {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        run_migrations(&c).unwrap();
        let cat = insert_catalog(&c, "t", "/r", 1_767_225_600).unwrap();
        let name = format!("song.{ext}");
        let id = insert_file_entry(&c, cat, None, &name, &name, false, 1, None, Some(ext)).unwrap();
        (c, id)
    }

    #[test]
    fn a_readable_wav_stores_its_audio_properties() {
        let file = TempFile::new("song.wav", &wav_bytes(4410));
        let (c, id) = db_with_file("wav");

        let stored = extract_and_store_tags(&c, &ffprobe(), id, &file.path).unwrap();
        assert!(stored, "a parseable file reports that it stored tags");

        let tags = get_media_tags(&c, id).unwrap().expect("a row was written");
        assert_eq!(tags.video_codec, None);
        assert_eq!(tags.sample_rate, Some(44100));
        assert_eq!(tags.channels, Some(2));
        let secs = tags.duration_secs.expect("duration was read");
        assert!((secs - 0.1).abs() < 0.01, "0.1s of frames, got {secs}");
    }

    #[test]
    fn a_real_video_is_read_through_ffprobe() {
        let ffmpeg = ffprobe().with_file_name("ffmpeg");
        let file = TempFile::new("clip.mkv", b"");
        let made = std::process::Command::new(ffmpeg)
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=64x48:rate=25",
            ])
            .args(["-t", "1", "-c:v", "mpeg4"])
            .arg(&file.path)
            .status()
            .expect("ffmpeg must be installed next to ffprobe");
        assert!(made.success());
        let (c, id) = db_with_file("mkv");

        assert!(extract_and_store_tags(&c, &ffprobe(), id, &file.path).unwrap());
        let tags = get_media_tags(&c, id).unwrap().unwrap();
        assert_eq!(tags.video_codec.as_deref(), Some("mpeg4"));
        assert_eq!(tags.fps, Some(25.0));
        assert!((tags.duration_secs.unwrap() - 1.0).abs() < 0.1);
    }

    #[test]
    fn an_unparseable_media_file_is_marked_so_the_next_scan_skips_it() {
        let file = TempFile::new("broken.mp3", &vec![0xAAu8; 4096]);
        let (c, id) = db_with_file("mp3");

        let stored = extract_and_store_tags(&c, &ffprobe(), id, &file.path).unwrap();
        assert!(!stored, "nothing was actually read off the file");

        assert!(
            get_media_tags(&c, id).unwrap().is_some(),
            "an empty row must stand in, or every later scan re-reads the same broken file"
        );
    }

    #[test]
    fn an_unreadable_file_stays_retryable() {
        let (c, id) = db_with_file("mp3");
        let missing = std::env::temp_dir().join("kathaloq-media-does-not-exist.mp3");

        let stored = extract_and_store_tags(&c, &ffprobe(), id, &missing).unwrap();
        assert!(!stored);
        assert!(
            get_media_tags(&c, id).unwrap().is_none(),
            "a file that was merely unreachable must not be written off"
        );
    }
}
