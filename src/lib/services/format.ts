import type { MediaTags } from "../types";

const SIZE_UNITS = ["B", "KB", "MB", "GB", "TB"];
const SIZE_BASE = 1000;

export function formatSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes === 0) return "0 B";

  let i = Math.min(Math.floor(Math.log(bytes) / Math.log(SIZE_BASE)), SIZE_UNITS.length - 1);
  const digits = () => (i >= 3 ? 1 : 0);
  if (
    Number((bytes / SIZE_BASE ** i).toFixed(digits())) >= SIZE_BASE &&
    i < SIZE_UNITS.length - 1
  ) {
    i++;
  }
  return `${(bytes / SIZE_BASE ** i).toFixed(digits())} ${SIZE_UNITS[i]}`;
}

export function hasMediaInfo(tags: MediaTags | null | undefined): boolean {
  if (!tags) return false;
  return (
    tags.duration_secs != null ||
    tags.bitrate != null ||
    tags.sample_rate != null ||
    tags.channels != null ||
    tags.title != null ||
    tags.artist != null ||
    tags.album != null ||
    tags.genre != null ||
    tags.year != null ||
    tags.track_number != null ||
    tags.video_codec != null ||
    tags.fps != null
  );
}

const CODEC_NAMES: Record<string, string> = {
  h264: "H.264",
  hevc: "HEVC (H.265)",
  av1: "AV1",
  vp8: "VP8",
  vp9: "VP9",
  mpeg4: "MPEG-4",
  mpeg2video: "MPEG-2",
  mpeg1video: "MPEG-1",
  msmpeg4v3: "MPEG-4 (MS)",
  wmv1: "WMV 7",
  wmv2: "WMV 8",
  wmv3: "WMV 9",
  vc1: "VC-1",
  prores: "ProRes",
  mjpeg: "Motion JPEG",
  flv1: "Sorenson Spark",
};

export function formatCodec(codec: string): string {
  return CODEC_NAMES[codec] ?? codec.toUpperCase();
}

export function formatFps(fps: number): string {
  return String(Number(fps.toFixed(3)));
}

export function formatDate(secs: number | null): string {
  if (secs == null) return "—";
  const d = new Date(secs * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDuration(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatBitrate(kbps: number): string {
  return `${kbps} kbps`;
}

export function formatSampleRate(hz: number): string {
  return `${(hz / 1000).toFixed(1)} kHz`;
}

export function getFileColor(extension: string | null, isDir: boolean): string {
  if (isDir) return "var(--file-folder)";
  if (!extension) return "var(--file-default)";

  const ext = extension.toLowerCase();

  const imageExts = ["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "tiff"];
  const codeExts = [
    "ts",
    "js",
    "tsx",
    "jsx",
    "rs",
    "py",
    "go",
    "c",
    "cpp",
    "h",
    "java",
    "rb",
    "php",
    "css",
    "html",
    "svelte",
    "vue",
  ];
  const docExts = [
    "pdf",
    "doc",
    "docx",
    "txt",
    "md",
    "rtf",
    "odt",
    "xls",
    "xlsx",
    "ppt",
    "pptx",
    "csv",
  ];
  const archiveExts = ["zip", "tar", "gz", "rar", "7z", "bz2", "xz", "dmg", "iso"];
  const mediaExts = ["mp3", "mp4", "wav", "flac", "ogg", "avi", "mkv", "mov", "wmv", "m4a"];

  if (imageExts.includes(ext)) return "var(--file-image)";
  if (codeExts.includes(ext)) return "var(--file-code)";
  if (docExts.includes(ext)) return "var(--file-doc)";
  if (archiveExts.includes(ext)) return "var(--file-archive)";
  if (mediaExts.includes(ext)) return "var(--file-media)";

  return "var(--file-default)";
}
