import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const outputDir = path.resolve(process.argv[2] || "");
if (!process.argv[2]) {
  console.error("Kullanım: node scripts/create-render-smoke-fixture.mjs <geçici-klasör>");
  process.exit(2);
}

fs.mkdirSync(outputDir, { recursive: true });

const news = Array.from({ length: 8 }, (_, index) => ({
  title: `ULAK sentetik render testi haber ${index + 1}`,
  summary: "Yalnızca tarayıcı video kaydını sınamak için kullanılan sentetik test metni.",
  whyImportant: "Bu içerik gerçek haber değildir; yalnızca test verisidir.",
  link: `https://example.com/ulak-render-smoke/${index + 1}`,
  sourceName: "ULAK Render Smoke Test",
  imageUrl: "",
  fallbackImageUrl: "",
  broadcastImageUrl: ""
}));

const speechSegments = [
  { type: "intro", index: 0, text: "ULAK sentetik render testi başlıyor." },
  ...news.map((_, index) => ({
    type: "story",
    index: index + 1,
    text: `Sentetik test haber bölümü ${index + 1}. Bu ses gerçek bir TTS servisi kullanmaz.`
  })),
  { type: "closing", index: 9, text: "ULAK sentetik render testi tamamlandı." }
];

const audioSegments = Array.from(
  { length: 10 },
  (_, index) => `seg-${String(index).padStart(2, "0")}.wav`
);

const daily = {
  generatedAt: new Date().toISOString(),
  script: speechSegments.map((segment) => segment.text).join("\\n\\n"),
  news,
  speechSegments,
  audioSegments
};

fs.writeFileSync(path.join(outputDir, "daily.json"), JSON.stringify(daily, null, 2));

for (let index = 0; index < audioSegments.length; index += 1) {
  const frequency = 440 + index * 20;
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi",
    "-i", `sine=frequency=${frequency}:duration=1.0`,
    "-ar", "24000",
    "-ac", "1",
    "-c:a", "pcm_s16le",
    path.join(outputDir, audioSegments[index])
  ]);
}

console.log(`Sentetik render fixture hazır: ${outputDir} (8 haber, 10 WAV; Gemini/TTS çağrısı yok)`);
