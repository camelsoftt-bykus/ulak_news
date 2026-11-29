import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validatePublication } from "./validate-publication.mjs";

function fixture(newsCount, segmentCount) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ulak-gate-"));
  const news = Array.from({ length: newsCount }, (_, i) => ({
    title: `Haber başlığı ${i + 1}`,
    link: `https://example.com/haber-${i + 1}`
  }));
  const speechSegments = Array.from({ length: segmentCount }, (_, i) => ({
    type: i === 0 ? "intro" : i === segmentCount - 1 ? "closing" : "story",
    text: `Konuşma bölümü ${i + 1}`
  }));
  fs.writeFileSync(path.join(root, "daily.json"), JSON.stringify({
    script: "ULAK günlük haber bülteni.",
    news,
    speechSegments,
    audioSegments: Array.from({ length: segmentCount }, (_, i) =>
      `seg-${String(i).padStart(2, "0")}.wav`),
    generatedAt: new Date().toISOString()
  }));
  return root;
}

test("yayın kapısı 8'den az haberi reddeder", async () => {
  const dir = fixture(7, 9);
  try {
    await assert.rejects(
      validatePublication(dir),
      /tam 8 haber gerekli/i
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("yayın kapısı 8 haberle 10'dan farklı segment sayısını reddeder", async () => {
  const dir = fixture(8, 9);
  try {
    await assert.rejects(
      validatePublication(dir),
      /tam 10 konuşma bölümü gerekli/i
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("tam 8 haber, 10 WAV, geçerli MP4 ve JPEG yayın kapısından geçer", async () => {
  const dir = fixture(8, 10);
  const fakeFfprobe = path.join(dir, "fake-ffprobe");
  fs.writeFileSync(fakeFfprobe, `#!/usr/bin/env node
const file = process.argv.at(-1);
if (file.endsWith("daily.mp4")) {
  process.stdout.write(JSON.stringify({
    streams: [
      { codec_type: "video", codec_name: "h264", width: 1280, height: 720 },
      { codec_type: "audio", codec_name: "aac" }
    ],
    format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "10" }
  }));
} else {
  process.stdout.write(JSON.stringify({
    streams: [{ codec_type: "audio", codec_name: "pcm_s16le" }],
    format: { format_name: "wav", duration: "1" }
  }));
}
`);
  fs.chmodSync(fakeFfprobe, 0o755);
  try {
    for (const name of ["daily.mp4", ...Array.from({ length: 10 }, (_, i) => `seg-${String(i).padStart(2, "0")}.wav`)]) {
      fs.writeFileSync(path.join(dir, name), Buffer.alloc(128, 1));
    }
    fs.writeFileSync(path.join(dir, "daily-poster.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0x00, 0xff, 0xd9]));
    const result = await validatePublication(dir, { ffprobePath: fakeFfprobe });
    assert.equal(result.newsCount, 8);
    assert.equal(result.segmentCount, 10);
    assert.equal(result.wavCount, 10);
    assert.equal(result.audioSeconds, 10);
    assert.equal(result.videoSeconds, 10);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("yayın kapısı yinelenen haber bağlantılarını reddeder", async () => {
  const dir = fixture(8, 10);
  try {
    const dailyPath = path.join(dir, "daily.json");
    const daily = JSON.parse(fs.readFileSync(dailyPath, "utf8"));
    daily.news[1].link = daily.news[0].link;
    fs.writeFileSync(dailyPath, JSON.stringify(daily));
    await assert.rejects(validatePublication(dir), /benzersiz/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
