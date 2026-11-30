// Test yardımcıları: gerçek ffmpeg ile küçük sahte WAV/MP4/JPEG üretir. Gemini/TTS veya ağ kullanılmaz.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { REQUIRED_NEWS, SEGMENT_FILENAMES } from "../lib/bulletin-contract.mjs";

export const ff = (...args) =>
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);

export const istanbulDate = (ms) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date(ms));

export function tempDir(prefix = "ulak-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function makeDaily({ nowMs = Date.now(), news = REQUIRED_NEWS } = {}) {
  const generatedMs = nowMs - 60 * 1000;
  const items = Array.from({ length: news }, (_, i) => ({
    sourceId: `kaynak-${i}`,
    sourceName: `Kaynak ${i}`,
    title: `Test haberi numara ${i + 1}`,
    link: `https://example.com/haber/${i + 1}`,
    summary: `Özet ${i + 1}`,
    publishedAt: new Date(generatedMs - 3600 * 1000).toISOString(),
    imageSource: "none",
    broadcastImageUrl: "",
    broadcastImagePageUrl: "",
    broadcastImageLicense: ""
  }));
  const speechSegments = [
    { type: "intro", index: 0, text: "Günaydın!" },
    ...items.map((_, i) => ({ type: "story", index: i + 1, text: `Haber metni ${i + 1}.` })),
    { type: "closing", index: items.length + 1, text: "Yeniden görüşmek üzere." }
  ];
  return {
    count: items.length,
    edition: "morning",
    editionDate: istanbulDate(generatedMs),
    script: speechSegments.map((s) => s.text).join("\n\n"),
    sources: items.map(({ sourceName, title, link }) => ({ sourceName, title, link })),
    speechSegments,
    news: items,
    generatedAt: new Date(generatedMs).toISOString(),
    audioSegments: SEGMENT_FILENAMES.slice(0, speechSegments.length)
  };
}

export function makeWav(file, seconds = 1.5, frequency = 440) {
  ff("-f", "lavfi", "-i", `sine=frequency=${frequency}:duration=${seconds}:sample_rate=24000`,
    "-ac", "1", "-c:a", "pcm_s16le", file);
}

export function makeSilentWav(file, seconds = 1.5) {
  ff("-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", String(seconds), "-c:a", "pcm_s16le", file);
}

export function makeMp4(file, { seconds, audio = true, width = 1280, height = 720, black = false } = {}) {
  const video = black
    ? `color=c=black:s=${width}x${height}:r=5`
    : `testsrc=size=${width}x${height}:rate=5`;
  ff("-f", "lavfi", "-i", video,
    ...(audio ? ["-f", "lavfi", "-i", "sine=frequency=330:sample_rate=48000"] : []),
    "-t", String(seconds), "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
    ...(audio ? ["-c:a", "aac"] : []), file);
}

export function makePoster(file) {
  ff("-f", "lavfi", "-i", "testsrc=size=1280x720", "-frames:v", "1", "-q:v", "2", file);
}

/** 10 WAV + MP4 + poster + daily.json içeren geçerli bir staging dizini üretir. */
export function buildStage({ nowMs = Date.now(), wavSeconds = 1.5 } = {}) {
  const dir = tempDir("ulak-stage-");
  fs.writeFileSync(path.join(dir, "daily.json"), JSON.stringify(makeDaily({ nowMs })));
  SEGMENT_FILENAMES.forEach((name, i) => makeWav(path.join(dir, name), wavSeconds, 440 + i * 20));
  makeMp4(path.join(dir, "daily.mp4"), { seconds: wavSeconds * SEGMENT_FILENAMES.length });
  makePoster(path.join(dir, "daily-poster.jpg"));
  return { dir, nowMs, audioSeconds: wavSeconds * SEGMENT_FILENAMES.length };
}

export function cloneDir(dir) {
  const copy = tempDir("ulak-clone-");
  fs.cpSync(dir, copy, { recursive: true });
  return copy;
}

export const readDaily = (dir) => JSON.parse(fs.readFileSync(path.join(dir, "daily.json"), "utf8"));
export const writeDaily = (dir, daily) =>
  fs.writeFileSync(path.join(dir, "daily.json"), JSON.stringify(daily));
