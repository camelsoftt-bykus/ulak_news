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
