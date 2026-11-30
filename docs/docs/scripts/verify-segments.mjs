import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { assertBulletinContract } from "../lib/bulletin-contract.mjs";

const execFileAsync = promisify(execFile);

export async function verifySegments({ daily, dataDir, ffprobePath = "ffprobe" }) {
  // Proje sözleşmesi: tam 8 haber + intro + closing = 10 segment = 10 WAV.
  assertBulletinContract(daily);

  const expected = Array.from(
    { length: daily.speechSegments.length },
    (_, index) => `seg-${String(index).padStart(2, "0")}.wav`
  );

  if (
    !Array.isArray(daily.audioSegments) ||
    daily.audioSegments.length !== expected.length ||
    expected.some((filename, index) => daily.audioSegments[index] !== filename)
  ) {
    throw new Error("audioSegments, konuşma bölümü sayısıyla eşleşen seg-XX.wav dosyaları olmalı.");
  }

  const actual = fs.readdirSync(dataDir)
    .filter((filename) => /^seg-\d+\.wav$/.test(filename))
    .sort();
  if (actual.length !== expected.length || expected.some((filename, index) => actual[index] !== filename)) {
    throw new Error(`Diskte ${expected.length} WAV gerekli; bulunan: ${actual.length}.`);
  }

  for (const filename of expected) {
    const audioPath = path.join(dataDir, filename);
    if (!fs.existsSync(audioPath) || fs.statSync(audioPath).size === 0) {
      throw new Error(`WAV dosyası eksik veya boş: ${filename}`);
    }

    const { stdout } = await execFileAsync(ffprobePath, [
      "-v", "error",
      "-show_entries", "stream=codec_type,codec_name",
      "-show_entries", "format=format_name,duration",
      "-of", "json",
      audioPath
    ]);
    const probe = JSON.parse(stdout);
    const audioStream = probe.streams?.find(
      (stream) => stream.codec_type === "audio" && stream.codec_name
    );
    const duration = Number(probe.format?.duration);
    if (!audioStream || !Number.isFinite(duration) || duration <= 0) {
      throw new Error(`WAV codec/süre doğrulaması başarısız: ${filename}`);
    }
    if (!/wav/i.test(String(probe.format?.format_name ?? ""))) {
      throw new Error(`WAV biçim/codec/süre doğrulaması başarısız: Dosya WAV biçiminde değil: ${filename}`);
    }
  }

  return { newsCount: daily.news.length, segmentCount: expected.length, wavCount: expected.length };
}
