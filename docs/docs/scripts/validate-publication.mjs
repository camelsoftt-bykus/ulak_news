import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { normalizeArticleUrl } from "../lib/news-freshness.mjs";

const execFileAsync = promisify(execFile);
const EXPECTED_NEWS = 8;
const EXPECTED_SEGMENTS = EXPECTED_NEWS + 2;
const EXPECTED_FILES = [
  "daily.json",
  "daily.mp4",
  "daily-poster.jpg",
  ...Array.from({ length: EXPECTED_SEGMENTS }, (_, i) => `seg-${String(i).padStart(2, "0")}.wav`)
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function probe(file, args = [], ffprobePath = "ffprobe") {
  const { stdout } = await execFileAsync(ffprobePath, [
    "-v", "error", ...args, "-of", "json", file
  ]);
  return JSON.parse(stdout);
}

export async function validatePublication(stagingDir, { ffprobePath = "ffprobe" } = {}) {
  const dir = path.resolve(stagingDir);
  assert(fs.existsSync(dir) && fs.statSync(dir).isDirectory(), "Staging klasörü bulunamadı.");

  const dailyPath = path.join(dir, "daily.json");
  assert(fs.existsSync(dailyPath), "Staging daily.json eksik.");
  const daily = JSON.parse(fs.readFileSync(dailyPath, "utf8"));

  assert(Array.isArray(daily.news) && daily.news.length === EXPECTED_NEWS,
    `Yayın için tam ${EXPECTED_NEWS} haber gerekli; bulunan: ${daily.news?.length ?? "geçersiz"}.`);
  assert(typeof daily.script === "string" && daily.script.trim().length > 0, "Bülten sunum metni eksik.");
  assert(Array.isArray(daily.speechSegments) && daily.speechSegments.length === EXPECTED_SEGMENTS,
    `Tam ${EXPECTED_SEGMENTS} konuşma bölümü gerekli.`);
  assert(daily.speechSegments[0]?.type === "intro", "İlk ses bölümü intro olmalı.");
  assert(daily.speechSegments.slice(1, -1).every((item) => item?.type === "story"),
    "Ara ses bölümlerinin tamamı story olmalı.");
  assert(daily.speechSegments.at(-1)?.type === "closing", "Son ses bölümü closing olmalı.");
  assert(daily.speechSegments.every((item) => typeof item.text === "string" && item.text.trim()),
    "Boş veya geçersiz konuşma metni bulundu.");
  assert(daily.news.every((item) =>
    typeof item?.title === "string" && item.title.trim() &&
    typeof item?.link === "string" && /^https:\/\//i.test(item.link)
  ), "Her haberin başlığı ve HTTPS kaynak bağlantısı bulunmalı.");
  const canonicalLinks = daily.news.map((item) => normalizeArticleUrl(item.link));
  assert(canonicalLinks.every(Boolean) && new Set(canonicalLinks).size === EXPECTED_NEWS,
    "Haber kaynak bağlantıları benzersiz ve geçerli HTTPS URL'leri olmalı.");
  const normalizedTitles = daily.news.map((item) => item.title
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, " ")
    .trim());
  assert(new Set(normalizedTitles).size === EXPECTED_NEWS,
    "Yayın bülteninde yinelenen haber başlığı bulunamaz.");
  assert(Array.isArray(daily.audioSegments) && daily.audioSegments.length === EXPECTED_SEGMENTS,
    "audioSegments tam 10 dosya içermeli.");

  const expectedWavs = Array.from({ length: EXPECTED_SEGMENTS },
    (_, i) => `seg-${String(i).padStart(2, "0")}.wav`);
  assert(expectedWavs.every((name, i) => daily.audioSegments[i] === name),
    "audioSegments sırası seg-00.wav ... seg-09.wav olmalı.");

  const actualWavs = fs.readdirSync(dir).filter((name) => /^seg-\d+\.wav$/.test(name)).sort();
  assert(actualWavs.length === EXPECTED_SEGMENTS &&
    expectedWavs.every((name, i) => actualWavs[i] === name),
  `Staging alanında tam 10 WAV bulunmalı; bulunan: ${actualWavs.length}.`);

  let totalAudioSeconds = 0;
  for (const filename of expectedWavs) {
    const file = path.join(dir, filename);
    assert(fs.existsSync(file) && fs.statSync(file).size > 44, `WAV eksik veya boş: ${filename}`);
    const data = await probe(file, [
      "-show_entries", "stream=codec_type,codec_name",
      "-show_entries", "format=format_name,duration"
    ], ffprobePath);
    assert(data.streams?.some((s) => s.codec_type === "audio" && s.codec_name),
      `WAV ses akışı doğrulanamadı: ${filename}`);
    const formatNames = String(data.format?.format_name || "").split(",");
    assert(formatNames.includes("wav"), `Dosya WAV kapsayıcısında değil: ${filename}`);
    const duration = Number(data.format?.duration);
    assert(Number.isFinite(duration) && duration > 0, `WAV süresi geçersiz: ${filename}`);
    totalAudioSeconds += duration;
  }

  const mp4Path = path.join(dir, "daily.mp4");
  assert(fs.existsSync(mp4Path) && fs.statSync(mp4Path).size > 0, "MP4 eksik veya boş.");
  const video = await probe(mp4Path, [
    "-show_entries", "stream=codec_type,codec_name,width,height,duration",
    " -show_entries", "format=format_name,duration"
  ], ffprobePath);
  const videoFormats = String(video.format?.format_name || "").split(",");
  assert(videoFormats.includes("mp4"), "Video MP4 kapsayıcısında değil.");
  const videoStream = video.streams?.find((s) => s.codec_type === "video" && s.codec_name);
  const audioStream = video.streams?.find((s) => s.codec_type === "audio" && s.codec_name);
  assert(videoStream && audioStream, "MP4 hem ses hem görüntü akışı içermeli.");
  assert(Number(videoStream.width) >= 640 && Number(videoStream.height) >= 360,
    "MP4 çözünürlüğü en az 640x360 olmalı.");
  const videoSeconds = Number(video.format?.duration);
  assert(Number.isFinite(videoSeconds) && videoSeconds > 0, "MP4 süresi geçersiz.");
  assert(Math.abs(videoSeconds - totalAudioSeconds) <= 2.5,
    `Video/ses süreleri uyuşmuyor (video ${videoSeconds.toFixed(2)} sn, WAV toplamı ${totalAudioSeconds.toFixed(2)} sn).`);

  const posterPath = path.join(dir, "daily-poster.jpg");
  assert(fs.existsSync(posterPath), "Video kapak görseli eksik.");
  const poster = fs.readFileSync(posterPath);
  assert(poster.length > 4 && poster[0] === 0xff && poster[1] === 0xd8 &&
    poster[poster.length - 2] === 0xff && poster[poster.length - 1] === 0xd9,
  "Kapak görseli geçerli JPEG imzası taşımıyor.");

  assert(typeof daily.generatedAt === "string" && Number.isFinite(Date.parse(daily.generatedAt)),
    "generatedAt geçerli bir tarih olmalı.");

  for (const filename of EXPECTED_FILES) {
    const file = path.join(dir, filename);
    assert(fs.existsSync(file) && fs.statSync(file).size > 0, `Yayın dosyası eksik: ${filename}`);
  }

  return {
    newsCount: daily.news.length,
    segmentCount: daily.speechSegments.length,
    wavCount: expectedWavs.length,
    audioSeconds: Number(totalAudioSeconds.toFixed(2)),
    videoSeconds: Number(videoSeconds.toFixed(2)),
    files: EXPECTED_FILES
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const stagingDir = process.argv[2];
  if (!stagingDir) {
    console.error("Kullanım: node scripts/validate-publication.mjs <staging-klasörü>");
    process.exit(2);
  }
  validatePublication(stagingDir, { ffprobePath: process.env.FFPROBE_PATH || "ffprobe" })
    .then((result) => console.log("YAYIN KAPISI GEÇİLDİ:", JSON.stringify(result)))
    .catch((error) => {
      console.error("YAYIN KAPISI REDDETTİ:", error.message);
      process.exit(1);
    });
}
