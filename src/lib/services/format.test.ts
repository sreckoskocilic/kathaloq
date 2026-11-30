import { describe, it, expect } from "vitest";
import { formatSize, formatDate, formatCodec, formatFps, getFileColor } from "./format";

describe("formatSize", () => {
  it("distinguishes an empty file from a missing value", () => {
    expect(formatSize(0)).toBe("0 B");
    expect(formatSize(null)).toBe("—");
    expect(formatSize(undefined)).toBe("—");
    expect(formatSize(-1)).toBe("—");
  });

  it("formats bytes", () => {
    expect(formatSize(500)).toBe("500 B");
  });

  it("matches Finder's decimal units", () => {
    expect(formatSize(1000)).toBe("1 KB");
    expect(formatSize(1500)).toBe("2 KB");
    expect(formatSize(1_000_000)).toBe("1 MB");
    expect(formatSize(1_000_000_000)).toBe("1.0 GB");
    expect(formatSize(2_000_000_000_000)).toBe("2.0 TB");
  });

  it("rounds KB and MB to whole numbers, keeps one decimal from GB up", () => {
    expect(formatSize(345_678)).toBe("346 KB");
    expect(formatSize(12_345_678)).toBe("12 MB");
    expect(formatSize(1_234_567_890)).toBe("1.2 GB");
  });

  it("rolls up to the next unit instead of printing 1000.0", () => {
    expect(formatSize(999)).toBe("999 B");
    expect(formatSize(999_999)).toBe("1 MB");
    expect(formatSize(999_999_999)).toBe("1.0 GB");
  });

  it("caps at the largest unit", () => {
    expect(formatSize(5_000_000_000_000_000)).toBe("5000.0 TB");
  });
});

describe("formatDate", () => {
  it("returns dash for null", () => {
    expect(formatDate(null)).toBe("—");
  });

  it("formats ISO date", () => {
    const result = formatDate(1_710_498_600);
    expect(result).toContain("2024");
    expect(result).toContain("15");
  });
});

describe("getFileColor", () => {
  it("returns folder color for directories", () => {
    expect(getFileColor(null, true)).toBe("var(--file-folder)");
  });

  it("returns code color for ts files", () => {
    expect(getFileColor("ts", false)).toBe("var(--file-code)");
  });

  it("returns image color for png files", () => {
    expect(getFileColor("png", false)).toBe("var(--file-image)");
  });

  it("returns default for unknown extensions", () => {
    expect(getFileColor("xyz", false)).toBe("var(--file-default)");
  });

  it("returns default for null extension", () => {
    expect(getFileColor(null, false)).toBe("var(--file-default)");
  });
});

describe("video fields", () => {
  it("names common codecs and falls back to the raw name", () => {
    expect(formatCodec("hevc")).toBe("HEVC (H.265)");
    expect(formatCodec("mpeg4")).toBe("MPEG-4");
    expect(formatCodec("theora")).toBe("THEORA");
  });

  it("shows fps without trailing zeros", () => {
    expect(formatFps(24000 / 1001)).toBe("23.976");
    expect(formatFps(25)).toBe("25");
  });
});
