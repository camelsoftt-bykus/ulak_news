// Yayın kapısı: staging dizinindeki yeni bülten, ses, video ve poster yayımlanmadan önce tek yerde doğrulanır.
// Başarısızsa çıkış kodu 1 olur ve yayın adımı çalışmaz; mevcut yayın dosyalarına dokunulmaz.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { promisify } from "node:util";
import { execFile, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertBulletinContract, SEGMENT_FILENAMES } from "../lib/bulletin-contract.mjs";
import { validateBroadcastFields } from "../lib/image-match.mjs";
import { verifySegments } from "./verify-segments.mjs";

const execFileAsync = promisify(execFile);

export const MANIFEST_NAME = ".gate-ok.json";
export const PUBLISH_FILES = ["daily.json", "daily.mp4", "daily-poster.jpg", ...SEGMENT_FILENAMES];
export const MIN_WIDTH = 640;
export const MIN_HEIGHT = 360;

async function probe(file) {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "error", "-print_format", "json", "-show_format", "-show_streams", file
  ]);
  return JSON.parse(stdout);
}

function ffmpegStderr(args) {
  return spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...args], { encoding: "utf8" }).stderr ?? "";
}

function maxVolumeDb(file) {
  const match = /max_volume:\s*(-inf|-?[\d.]+) dB/.exec(
    ffmpegStderr(["-i", file, "-vn", "-af", "volumedetect", "-f", "null", "-"])
  );
  if (!match) return null;
  return match[1] === "-inf" ? -Infinity : parseFloat(match[1]);
}

function blackSeconds(file) {
  const out = ffmpegStderr(["-i", file, "-an", "-vf", "blackdetect=d=1:pix_th=0.10", "-f", "null", "-"]);
  let total = 0;
  for (const match of out.matchAll(/black_duration:([\d.]+)/g)) total += parseFloat(match[1]);
  return total;
}

const istanbulDate = (ms) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date(ms));

export function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

/**
 * @param {{
 *   stageDir: string,
 *   previousDaily?: { generatedAt?: unknown } | null,
 *   nowMs?: number,
 *   avToleranceSeconds?: number,
 *   minWavSeconds?: number,
 *   minPosterBytes?: number,
 *   maxBlackRatio?: number,
 *   maxAgeMinutes?: number
 * }} options
 */
export async function runPublishGate({
  stageDir,
  previousDaily = null,
  nowMs = Date.now(),
  avToleranceSeconds = 1,
  minWavSeconds = 0.3,
  minPosterBytes = 5 * 1024,
  maxBlackRatio = 0.5,
  maxAgeMinutes = 180
}) {
  const errors = [];
  const summary = {};
  const fail = (message) => errors.push(message);
  const done = () => ({ ok: errors.length === 0, errors, summary });

  // 1) daily.json ve sözleşme
  const dailyPath = path.join(stageDir, "daily.json");
  let daily;
  try {
    daily = JSON.parse(fs.readFileSync(dailyPath, "utf8"));
  } catch {
    fail("daily.json okunamadı veya geçerli JSON değil.");
    return done();
  }
  try {
    assertBulletinContract(daily);
  } catch (error) {
    fail(error.message);
    return done();
  }

  // 2) haber alanları ve tam ekran görsel değişmezleri
  daily.news.forEach((item, index) => {
    const label = `news[${index}]`;
    if (typeof item?.title !== "string" || !item.title.trim()) fail(`${label}.title boş`);
    let linkOk = false;
    try { linkOk = new URL(String(item?.link)).protocol === "https:"; } catch { /* raporlanır */ }
    if (!linkOk) fail(`${label}.link geçerli bir https adresi değil`);
    for (const message of validateBroadcastFields(item)) fail(`${label}: ${message}`);
  });
  daily.speechSegments.forEach((segment, index) => {
    if (typeof segment?.text !== "string" || !segment.text.trim()) fail(`speechSegments[${index}].text boş`);
  });

  // 3) zaman tutarlılığı
  const generatedMs = Date.parse(String(daily.generatedAt ?? ""));
  if (!Number.isFinite(generatedMs)) {
    fail("generatedAt geçerli bir tarih değil.");
  } else {
    if (generatedMs > nowMs + 5 * 60 * 1000) fail("generatedAt gelecekte.");
    if (nowMs - generatedMs > maxAgeMinutes * 60 * 1000) fail(`generatedAt ${maxAgeMinutes} dakikadan eski; bu üretime ait değil.`);
    const previousMs = Date.parse(String(previousDaily?.generatedAt ?? ""));
    if (Number.isFinite(previousMs) && previousMs <= nowMs + 60 * 60 * 1000 && generatedMs <= previousMs) {
      fail("generatedAt yayımlanmış bültenden yeni değil.");
    }
    if (daily.editionDate !== istanbulDate(generatedMs)) {
      fail(`editionDate (${daily.editionDate}) generatedAt'in İstanbul tarihiyle (${istanbulDate(generatedMs)}) tutarsız.`);
    }
  }
  if (daily.edition !== "morning" && daily.edition !== "evening") fail("edition morning veya evening olmalı.");
  if (JSON.stringify(daily.audioSegments) !== JSON.stringify(SEGMENT_FILENAMES)) {
    fail("audioSegments seg-00.wav … seg-09.wav olmalı.");
  }

  // 4) 10 WAV
  try {
    await verifySegments({ daily, dataDir: stageDir });
  } catch (error) {
    fail(`WAV doğrulaması: ${error.message}`);
    return done();
  }
  let audioSeconds = 0;
  for (const filename of SEGMENT_FILENAMES) {
    const file = path.join(stageDir, filename);
    const info = await probe(file);
    const duration = Number(info.format?.duration);
    if (!(duration >= minWavSeconds)) fail(`${filename}: süre çok kısa (${duration}s).`);
    audioSeconds += Number.isFinite(duration) ? duration : 0;
    const volume = maxVolumeDb(file);
    if (volume === null) fail(`${filename}: ses seviyesi ölçülemedi.`);
    else if (volume < -50) fail(`${filename}: sessiz (max ${volume} dB).`);
  }
  summary.audioSeconds = audioSeconds;
  summary.wavCount = SEGMENT_FILENAMES.length;

  // 5) MP4
  const mp4Path = path.join(stageDir, "daily.mp4");
  if (!fs.existsSync(mp4Path) || fs.statSync(mp4Path).size === 0) {
    fail("daily.mp4 yok veya boş.");
  } else {
    try {
      const info = await probe(mp4Path);
      const video = info.streams?.find((s) => s.codec_type === "video" && s.codec_name);
      const audio = info.streams?.find((s) => s.codec_type === "audio" && s.codec_name);
      if (!video) fail("MP4 video akışı yok.");
      if (!audio) fail("MP4 ses akışı yok.");
      if (video && !(video.width >= MIN_WIDTH && video.height >= MIN_HEIGHT)) {
        fail(`MP4 çözünürlüğü ${video.width}×${video.height}; en az ${MIN_WIDTH}×${MIN_HEIGHT} gerekli.`);
      }
      const videoSeconds = Number(info.format?.duration);
      summary.videoSeconds = videoSeconds;
      if (!(videoSeconds > 0)) {
        fail("MP4 süresi okunamadı.");
      } else {
        const diff = Math.abs(videoSeconds - audioSeconds);
        if (diff > avToleranceSeconds) {
          fail(`MP4 süresi (${videoSeconds.toFixed(2)}s) ses toplamından (${audioSeconds.toFixed(2)}s) ${diff.toFixed(2)}s farklı; tolerans ±${avToleranceSeconds}s.`);
        }
        if (video) {
          const ratio = blackSeconds(mp4Path) / videoSeconds;
          summary.blackRatio = ratio;
          if (ratio > maxBlackRatio) fail(`MP4 büyük ölçüde siyah (oran ${ratio.toFixed(2)}).`);
        }
      }
    } catch {
      fail("MP4 ffprobe ile okunamadı (bozuk veya yarım dosya).");
    }
  }

  // 6) poster
  const posterPath = path.join(stageDir, "daily-poster.jpg");
  if (!fs.existsSync(posterPath)) {
    fail("daily-poster.jpg yok.");
  } else {
    const size = fs.statSync(posterPath).size;
    if (size < minPosterBytes) fail(`Poster çok küçük (${size} bayt).`);
    const head = Buffer.alloc(3);
    const fd = fs.openSync(posterPath, "r");
    fs.readSync(fd, head, 0, 3, 0);
    fs.closeSync(fd);
    if (!(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
      fail("Poster geçerli bir JPEG değil.");
    } else {
      try {
        const info = await probe(posterPath);
        const stream = info.streams?.find((s) => s.codec_type === "video");
        if (!(stream?.width > 0 && stream?.height > 0)) fail("Poster boyutu okunamadı.");
      } catch {
        fail("Poster ffprobe ile okunamadı.");
      }
    }
  }
  return done();
}

/** Doğrulama geçtiyse yayınlanacak dosyaların özetini (sha256) staging dizinine yazar. */
export function writeGateManifest(stageDir) {
  const files = {};
  for (const name of PUBLISH_FILES) files[name] = sha256File(path.join(stageDir, name));
  const daily = JSON.parse(fs.readFileSync(path.join(stageDir, "daily.json"), "utf8"));
  const manifest = { version: 1, generatedAt: daily.generatedAt, files };
  fs.writeFileSync(path.join(stageDir, MANIFEST_NAME), JSON.stringify(manifest, null, 2));
  return manifest;
}

async function main() {
  const stageDir = process.env.ULAK_STAGE_DIR || process.argv[2];
  if (!stageDir) {
    console.error("::error::ULAK_STAGE_DIR tanımlı değil.");
    return 2;
  }
  let previousDaily = null;
  try {
    previousDaily = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public", "data", "daily.json"), "utf8"));
  } catch {
    console.log("Yayımlanmış daily.json okunamadı; tazelik karşılaştırması atlandı.");
  }
  const result = await runPublishGate({
    stageDir,
    previousDaily,
    avToleranceSeconds: Number(process.env.ULAK_AV_TOLERANCE_SECONDS) || 1
  });
  if (!result.ok) {
    result.errors.forEach((message) => console.error(`::error::${message}`));
    console.error("::error::Yayın kapısı başarısız; yeni çıktılar yayımlanmayacak, mevcut yayın korunuyor.");
    return 1;
  }
  writeGateManifest(stageDir);
  console.log(
    `Yayın kapısı geçti: 8 haber, 10 WAV (${result.summary.audioSeconds.toFixed(1)}s), ` +
    `MP4 ${result.summary.videoSeconds.toFixed(1)}s, poster geçerli.`
  );
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (error) => {
    console.error("::error::Yayın kapısı beklenmeyen hata verdi:", error.message);
    process.exit(1);
  });
}
