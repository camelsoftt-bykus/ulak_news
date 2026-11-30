// 8 haber / 10 segment / 10 WAV sözleşmesi ve bozuk WAV senaryoları (mevcut verify-segments.test.mjs korunur).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { before } from "node:test";
import { SEGMENT_FILENAMES } from "../lib/bulletin-contract.mjs";
import { verifySegments } from "./verify-segments.mjs";
import { cloneDir, ff, makeDaily, makeWav, tempDir } from "./test-fixtures.mjs";

let base;
before(() => {
  base = tempDir("ulak-wavs-");
  SEGMENT_FILENAMES.forEach((name, i) => makeWav(path.join(base, name), 0.5, 440 + i * 10));
});

const dailyFor = (news = 8) => makeDaily({ news });
const args = (dir, daily = dailyFor()) => ({ daily, dataDir: dir });

test("8 haber + 10 geçerli WAV kabul edilir", async () => {
  const result = await verifySegments(args(base));
  assert.deepEqual(result, { newsCount: 8, segmentCount: 10, wavCount: 10 });
});

for (const [news, wavs] of [[7, 9], [9, 11], [0, 2]]) {
  test(`${news} haber / ${news + 2} segment reddedilir`, async () => {
    const daily = dailyFor(news);
    daily.audioSegments = SEGMENT_FILENAMES.slice(0, wavs);
    await assert.rejects(verifySegments(args(base, daily)), /tam 8 haber/);
  });
}

test("9 WAV (biri eksik) reddedilir", async () => {
  const dir = cloneDir(base);
  fs.unlinkSync(path.join(dir, "seg-05.wav"));
  await assert.rejects(verifySegments(args(dir)));
});

test("11 WAV (fazladan dosya) reddedilir", async () => {
  const dir = cloneDir(base);
  fs.copyFileSync(path.join(dir, "seg-00.wav"), path.join(dir, "seg-10.wav"));
  await assert.rejects(verifySegments(args(dir)));
});

test("0 baytlık WAV reddedilir", async () => {
  const dir = cloneDir(base);
  fs.writeFileSync(path.join(dir, "seg-03.wav"), "");
  await assert.rejects(verifySegments(args(dir)));
});

test("yarım kalmış (kesik) WAV reddedilir", async () => {
  const dir = cloneDir(base);
  const file = path.join(dir, "seg-04.wav");
  fs.writeFileSync(file, fs.readFileSync(file).subarray(0, 20));
  await assert.rejects(verifySegments(args(dir)));
});

test("WAV uzantılı ama metin/rastgele içerik reddedilir", async () => {
  const dir = cloneDir(base);
  fs.writeFileSync(path.join(dir, "seg-02.wav"), "bu bir ses dosyası değil".repeat(200));
  await assert.rejects(verifySegments(args(dir)));
});

test("WAV adıyla kaydedilmiş MP3 reddedilir (biçim kontrolü)", async () => {
  const dir = cloneDir(base);
  const mp3 = path.join(dir, "x.mp3");
  ff("-f", "lavfi", "-i", "sine=frequency=440:duration=0.5", "-c:a", "libmp3lame", mp3);
  fs.renameSync(mp3, path.join(dir, "seg-06.wav"));
  await assert.rejects(verifySegments(args(dir)), /WAV biçiminde değil/);
});

test("ses akışı olmayan (yalnızca görüntü) dosya reddedilir", async () => {
  const dir = cloneDir(base);
  const png = path.join(dir, "x.png");
  ff("-f", "lavfi", "-i", "testsrc=size=64x64", "-frames:v", "1", png);
  fs.renameSync(png, path.join(dir, "seg-07.wav"));
  await assert.rejects(verifySegments(args(dir)));
});

test("audioSegments adları seg-00…seg-09 dışındaysa reddedilir", async () => {
  const daily = dailyFor();
  daily.audioSegments = daily.audioSegments.map((n, i) => (i === 3 ? "baska.wav" : n));
  await assert.rejects(verifySegments(args(base, daily)));
});
