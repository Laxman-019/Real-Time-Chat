import { describe, expect, it } from "vitest";
import { attachmentLabel, formatDuration, formatSize } from "./media";

describe("formatSize", () => {
  it("returns an empty string when there is no size", () => {
    expect(formatSize(null)).toBe("");
    expect(formatSize(undefined)).toBe("");
  });

  it("formats bytes, kilobytes and megabytes", () => {
    expect(formatSize(512)).toBe("512 B");
    expect(formatSize(2048)).toBe("2 KB");
    expect(formatSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});

describe("formatDuration", () => {
  it("formats seconds as m:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65)).toBe("1:05");
    expect(formatDuration(300)).toBe("5:00");
  });

  it("rounds and tolerates missing values", () => {
    expect(formatDuration(59.6)).toBe("1:00");
    expect(formatDuration(undefined)).toBe("0:00");
  });
});

describe("attachmentLabel", () => {
  it("describes images, voice messages and files", () => {
    expect(attachmentLabel("image/png", "cat.png")).toBe("📷 Photo");
    expect(attachmentLabel("audio/webm", "voice.webm")).toBe("🎤 Voice message");
    expect(attachmentLabel("application/pdf", "report.pdf")).toBe("📎 report.pdf");
  });

  it("falls back to a generic file label", () => {
    expect(attachmentLabel("application/pdf", "")).toBe("📎 File");
    expect(attachmentLabel(undefined, undefined)).toBe("📎 File");
  });
});