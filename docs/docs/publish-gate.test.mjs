import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { before } from "node:test";
import { SEGMENT_FILENAMES } from "../lib/bulletin-contract.mjs";
import { MANIFEST_NAME, runPublishGate, writeGateManifest } from "./publish-gate.mjs";
import {
  buildStage, cloneDir, istanbulDate, makeMp4, makePoster, makeSilentWav, readDaily, writeDaily
} from "./test-fixtures.mjs";

let base;
before(() => { base = buildStage(); });

const gate = (dir, extra = {}) => runPublishGate({ stageDir: dir, nowMs: base.nowMs, ...extra });
const has = (result, part) => result.errors.some((e) => e.includes(part));
const stage = () => cloneDir(base.dir);

test("tüm koşullar sağlanınca kapı geçer ve özet üretir", async () => {
  const result = await gate(base.dir);
  assert.equal(result.ok, true, result.errors.join("\n"));
  assert.equal(result.summary.wavCount, 10);
  assert.ok(Math.abs(result.summary.audioSeconds - 15) < 0.1);
  assert.ok(Math.abs(result.summary.videoSeconds - result.summary.audioSeconds) <= 1);
});

test("7 ve 9 haber reddedilir", async () => {
  for (const count of [7, 9]) {
    const dir = stage();
    const daily = readDaily(dir);
    daily.news = count < 8 ? daily.news.slice(0, count) : [...daily.news, { ...daily.news[0] }];
    daily.speechSegments = [daily.speechSegments[0],
      ...daily.news.map((_, i) => ({ type: "story", index: i + 1, text: `m${i}` })),
      daily.speechSegments.at(-1)];
    writeDaily(dir, daily);
    const result = await gate(dir);
    assert.equal(result.ok, false);
    assert.ok(has(result, "tam 8 haber"));
  }
});

test("9 WAV ve 11 WAV reddedilir", async () => {
  const nine = stage(); fs.unlinkSync(path.join(nine, "seg-09.wav"));
  const eleven = stage(); fs.copyFileSync(path.join(eleven, "seg-00.wav"), path.join(eleven, "seg-10.wav"));
  for (const dir of [nine, eleven]) {
    const result = await gate(dir);
    assert.equal(result.ok, false);
    assert.ok(has(result, "WAV doğrulaması"));
  }
});

test("bozuk veya sessiz WAV reddedilir", async () => {
  const bad = stage(); fs.writeFileSync(path.join(bad, "seg-03.wav"), "bozuk".repeat(100));
  assert.ok(has(await gate(bad), "WAV doğrulaması"));
  const silent = stage(); makeSilentWav(path.join(silent, "seg-03.wav"), 1.5);
  assert.ok(has(await gate(silent), "sessiz"));
});

test("MP4: yok, boş, ses akışı yok, düşük çözünürlük, siyah", async () => {
  const missing = stage(); fs.unlinkSync(path.join(missing, "daily.mp4"));
  assert.ok(has(await gate(missing), "daily.mp4 yok veya boş"));

  const empty = stage(); fs.writeFileSync(path.join(empty, "daily.mp4"), "");
  assert.ok(has(await gate(empty), "daily.mp4 yok veya boş"));

  const noAudio = stage(); makeMp4(path.join(noAudio, "daily.mp4"), { seconds: 15, audio: false });
  assert.ok(has(await gate(noAudio), "ses akışı yok"));

  const small = stage(); makeMp4(path.join(small, "daily.mp4"), { seconds: 15, width: 320, height: 240 });
  assert.ok(has(await gate(small), "çözünürlüğü"));

  const black = stage(); makeMp4(path.join(black, "daily.mp4"), { seconds: 15, black: true });
  assert.ok(has(await gate(black), "siyah"));
});

test("MP4 süresi ses toplamından ±1 sn'den fazla farklıysa reddedilir; tolerans içinde geçer", async () => {
  const long = stage(); makeMp4(path.join(long, "daily.mp4"), { seconds: 18 });
  const longResult = await gate(long);
  assert.equal(longResult.ok, false);
  assert.ok(has(longResult, "tolerans ±1s"));

  const short = stage(); makeMp4(path.join(short, "daily.mp4"), { seconds: 12 });
  assert.ok(has(await gate(short), "tolerans ±1s"));

  const near = stage(); makeMp4(path.join(near, "daily.mp4"), { seconds: 15.6 });
  assert.equal((await gate(near)).ok, true);

  // Tolerans ayarlanabilir; varsayılan sözleşme değeri 1 sn.
  assert.equal((await gate(long, { avToleranceSeconds: 4 })).ok, true);
});

test("poster: yok, JPEG değil, çok küçük reddedilir", async () => {
  const missing = stage(); fs.unlinkSync(path.join(missing, "daily-poster.jpg"));
  assert.ok(has(await gate(missing), "daily-poster.jpg yok"));

  const png = stage();
  fs.writeFileSync(path.join(png, "daily-poster.jpg"), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(8000)]));
  assert.ok(has(await gate(png), "geçerli bir JPEG değil"));

  const tiny = stage(); fs.writeFileSync(path.join(tiny, "daily-poster.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  assert.ok(has(await gate(tiny), "Poster çok küçük"));
});

test("tarih tutarlılığı: eski generatedAt, gelecek, yayımlanmışla aynı/eski, yanlış editionDate", async () => {
  const old = stage(); const dOld = readDaily(old);
  dOld.generatedAt = new Date(base.nowMs - 5 * 3600 * 1000).toISOString();
  dOld.editionDate = istanbulDate(Date.parse(dOld.generatedAt)); writeDaily(old, dOld);
  assert.ok(has(await gate(old), "bu üretime ait değil"));

  const future = stage(); const dFuture = readDaily(future);
  dFuture.generatedAt = new Date(base.nowMs + 3600 * 1000).toISOString(); writeDaily(future, dFuture);
  assert.ok(has(await gate(future), "gelecekte"));

  const previous = { generatedAt: readDaily(base.dir).generatedAt };
  assert.ok(has(await gate(stage(), { previousDaily: previous }), "yeni değil"));
  const older = { generatedAt: new Date(base.nowMs - 12 * 3600 * 1000).toISOString() };
  assert.equal((await gate(stage(), { previousDaily: older })).ok, true);
  // Bozuk (gelecekteki) yayımlanmış tarih kalıcı kilitlenme yaratmaz:
  const corrupt = { generatedAt: new Date(base.nowMs + 48 * 3600 * 1000).toISOString() };
  assert.equal((await gate(stage(), { previousDaily: corrupt })).ok, true);

  const wrongDate = stage(); const dWrong = readDaily(wrongDate);
  dWrong.editionDate = "2020-01-01"; writeDaily(wrongDate, dWrong);
  assert.ok(has(await gate(wrongDate), "editionDate"));
});

test("audioSegments listesi ve edition alanı doğrulanır", async () => {
  const dir = stage(); const daily = readDaily(dir);
  delete daily.audioSegments; daily.edition = "noon"; writeDaily(dir, daily);
  const result = await gate(dir);
  assert.ok(has(result, "audioSegments"));
  assert.ok(has(result, "edition"));
});

test("tam ekran görsel değişmezleri: ana sayfa, lisanssız ve skorsuz görsel bülteni durdurur; görselsiz haber geçer", async () => {
  const dir = stage(); const daily = readDaily(dir);
  daily.news[0].broadcastImageUrl = "https://www.etimesgut.bel.tr/";
  daily.news[1].broadcastImageUrl = "https://upload.wikimedia.org/wikipedia/commons/4/40/Deep_Space_1_spacecraft.jpg";
  daily.news[1].broadcastImagePageUrl = "https://commons.wikimedia.org/wiki/File%3ADeep_Space_1_spacecraft.jpg";
  daily.news[1].broadcastImageLicense = "";
  daily.news[2].broadcastImageUrl = "https://upload.wikimedia.org/wikipedia/commons/4/40/Deep_Space_1_spacecraft.jpg";
  daily.news[2].broadcastImagePageUrl = "https://commons.wikimedia.org/wiki/File%3ADeep_Space_1_spacecraft.jpg";
  daily.news[2].broadcastImageLicense = "Public domain"; // skor yok
  writeDaily(dir, daily);
  const result = await gate(dir);
  assert.equal(result.ok, false);
  assert.ok(has(result, "news[0]")); assert.ok(has(result, "news[1]")); assert.ok(has(result, "news[2]"));
  assert.ok(has(result, "broadcastImageMatchScore"));
  // Görseli olmayan haberler (news[3..7]) hata üretmez:
  assert.ok(!result.errors.some((e) => /news\[[3-7]\]/.test(e)));
});

test("güvenilir görsel (lisans + Commons sayfası + yeterli skor) kabul edilir", async () => {
  const dir = stage(); const daily = readDaily(dir);
  Object.assign(daily.news[0], {
    broadcastImageUrl: "https://upload.wikimedia.org/wikipedia/commons/4/40/Example.jpg",
    broadcastImagePageUrl: "https://commons.wikimedia.org/wiki/File%3AExample.jpg",
    broadcastImageLicense: "Public domain", broadcastImageMatchScore: 105
  });
  writeDaily(dir, daily);
  assert.equal((await gate(dir)).ok, true);
});

test("boş konuşma metni, geçersiz link ve başlıksız haber reddedilir", async () => {
  const dir = stage(); const daily = readDaily(dir);
  daily.speechSegments[3].text = " "; daily.news[2].link = "javascript:alert(1)"; daily.news[4].title = "";
  writeDaily(dir, daily);
  const result = await gate(dir);
  assert.ok(has(result, "speechSegments[3].text")); assert.ok(has(result, "news[2].link")); assert.ok(has(result, "news[4].title"));
});

test("bozuk veya eksik daily.json reddedilir", async () => {
  const bad = stage(); fs.writeFileSync(path.join(bad, "daily.json"), "{ bozuk");
  assert.ok(has(await gate(bad), "daily.json okunamadı"));
  const none = stage(); fs.unlinkSync(path.join(none, "daily.json"));
  assert.ok(has(await gate(none), "daily.json okunamadı"));
});

test("kapı başarılıysa manifest 13 dosyanın özetini içerir", async () => {
  const dir = stage();
  assert.equal((await gate(dir)).ok, true);
  const manifest = writeGateManifest(dir);
  assert.equal(Object.keys(manifest.files).length, 3 + SEGMENT_FILENAMES.length);
  assert.ok(fs.existsSync(path.join(dir, MANIFEST_NAME)));
  assert.match(manifest.files["daily.json"], /^[0-9a-f]{64}$/);
  makePoster(path.join(dir, "daily-poster.jpg")); // sonradan yeniden üretim aynı içeriği vermeyebilir; özet farkını publish testi sınar
});
