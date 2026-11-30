import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  MIN_BROADCAST_SCORE, getWords, isConfidentImageMatch, isPlausibleImageUrl,
  scoreImage, validateBroadcastFields, verifyCommonsLicense
} from "../lib/image-match.mjs";

// findCommonsImage ile aynı sözcük bileşimi: Gemini/arama sorgusu + başlık + özet.
const wordsFor = (query, news) => [...new Set([...getWords(query), ...getWords(news.title), ...getWords(news.summary)])];

test("ana sayfa ve HTML sayfa adresleri görsel olarak reddedilir", () => {
  for (const url of ["https://www.etimesgut.bel.tr/", "https://www.etimesgut.bel.tr", "https://a.com/?x=1", "https://a.com/haber/1.html", "https://a.com/p.php", "ftp://a.com/x.jpg", "bozuk"]) {
    assert.equal(isPlausibleImageUrl(url), false, url);
  }
  for (const url of ["https://upload.wikimedia.org/wikipedia/commons/4/40/A.jpg", "https://cdn.site.com/img/12345", "http://a.com/x/y.png?w=800"]) {
    assert.equal(isPlausibleImageUrl(url), true, url);
  }
});

test("lisans: belirsiz/boş lisans için Public domain varsayımı YAPILMAZ", () => {
  for (const input of [{}, { license: "" }, { license: "  " }, { license: "", copyrighted: "False" }]) {
    const r = verifyCommonsLicense(input);
    assert.equal(r.ok, false);
    assert.equal(r.license, "");
  }
  assert.equal(verifyCommonsLicense({ license: "Bilinmeyen lisans" }).ok, false);
  assert.equal(verifyCommonsLicense({ license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", artist: "X" }).ok, false);
});

test("lisans: kamu malı / CC0 / açık Commons telifsiz işareti kabul; etiket gerçek veriden gelir", () => {
  assert.deepEqual(verifyCommonsLicense({ license: "Public domain" }), { ok: true, license: "Public domain", reason: "Kamu malı / CC0" });
  assert.equal(verifyCommonsLicense({ license: "CC0" }).ok, true);
  const pd = verifyCommonsLicense({ license: "PD-USGov-NASA", copyrighted: "False" });
  assert.equal(pd.ok, true);
  assert.equal(pd.license, "Public domain (PD-USGov-NASA)");
});

test("lisans: CC BY için lisans bağlantısı ve atıf zorunlu", () => {
  const ok = { license: "CC BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0/", artist: "Ayşe Yılmaz" };
  assert.equal(verifyCommonsLicense(ok).ok, true);
  assert.equal(verifyCommonsLicense({ ...ok, licenseUrl: "" }).ok, false);
  assert.equal(verifyCommonsLicense({ ...ok, licenseUrl: "https://evil.example/licenses/by/4.0/" }).ok, false);
  assert.equal(verifyCommonsLicense({ ...ok, artist: "" }).ok, false);
  assert.equal(verifyCommonsLicense({ ...ok, artist: "Belirtilmemiş" }).ok, false);
});

// --- Regresyon: 25 Kasım 2026 bülteninde tam ekrana giren yanlış görseller ---
// Haber başlık/özetleri gerçek daily.json'dan; Commons sayfa başlığı gerçek, açıklama/arama sorgusu yeniden kurgulandır
// (özgün sorgu ve açıklama kayıtlı değildi). Amaç: tek tük ortak kelime yeterli olmasın.
test("regresyon: NASA APOD haberine 'Deep Space 1' görseli güçlü eşleşme sayılmaz", () => {
  const news = {
    title: "APOD: 2026 November 25 – SPHEREx Seeing Through Dust",
    summary: "APOD Science APOD APOD: 2026 November 25 –… Today’s APOD Archive Submissions Index Search Calendar RSS Education About Discuss APOD Astronomy Picture of the Day Discover the cosmos! Each day a different image or photograph of our fascinating universe is featured, along with a brief explanation written by a professional astronomer. To view this […]"
  };
  const page = { title: "File:Deep Space 1 spacecraft.jpg" };
  const description = "Deep Space 1 spacecraft in space. NASA spacecraft launched in 1998 to test new technologies. Great Images in NASA";
  const match = scoreImage(page, description, wordsFor("space telescope dust universe", news), ["SPHEREx"]);
  assert.equal(isConfidentImageMatch(match), false, JSON.stringify(match));
  assert.ok(match.score < MIN_BROADCAST_SCORE);
});

test("regresyon: Sincan parsel haberine 1661 tarihli ABD tapu görseli güçlü eşleşme sayılmaz", () => {
  const news = {
    title: "Sincan Belediyesi’nden başkent Ankara’da satılık 6 parsel! - Emlak Kulisi",
    summary: "Sincan Belediyesi’nden başkent Ankara’da satılık 6 parsel! Emlak Kulisi"
  };
  const page = { title: "File:Deed 1661 signed at Rehoboth Massachusetts Indian land sale.png" };
  const description = "Indian land sale deed signed at Rehoboth, Suffolk Deeds, Vol. 7";
  const match = scoreImage(page, description, wordsFor("land sale deed property", news), ["Sincan Belediyesi", "Sincan"]);
  assert.equal(isConfidentImageMatch(match), false, JSON.stringify(match));
  // Eski kural (>=2 kelime yeterli) bu görseli kabul ederdi:
  assert.ok(match.score >= 30, `eski kural kabul ederdi, skor=${match.score}`);
});

test("doğrulanmış özel isim eşleşmesi güçlü eşleşmedir", () => {
  const news = { title: "SPHEREx teleskobu galaksi tozunu görüntüledi", summary: "NASA SPHEREx" };
  const match = scoreImage({ title: "File:SPHEREx telescope in cleanroom.jpg" }, "SPHEREx observatory", wordsFor("spherex telescope", news), ["SPHEREx"]);
  assert.equal(isConfidentImageMatch(match), true);
  assert.ok(match.score >= 100);
});

test("4 veya daha fazla farklı konu kelimesi eşleşmesi kabul edilir; 3 kabul edilmez", () => {
  const four = scoreImage({ title: "File:Flood damage river bridge.jpg" }, "", ["flood", "damage", "river", "bridge"], []);
  const three = scoreImage({ title: "File:Flood damage river.jpg" }, "", ["flood", "damage", "river"], []);
  assert.equal(isConfidentImageMatch(four), true);
  assert.equal(isConfidentImageMatch(three), false);
  assert.equal(isConfidentImageMatch(null), false);
});

test("yayın verisi değişmezleri: gerçek 25 Kasım kayıtlarındaki skorsuz tam ekran görseller reddedilir", () => {
  const daily = JSON.parse(fs.readFileSync(new URL("../public/data/daily.json", import.meta.url), "utf8"));
  const withBroadcast = daily.news.filter((n) => n.broadcastImageUrl);
  assert.ok(withBroadcast.length >= 2, "örnek veri beklenenden az görsel içeriyor");
  for (const item of withBroadcast) {
    assert.ok(validateBroadcastFields(item).some((e) => e.includes("broadcastImageMatchScore")), item.title);
  }
  for (const item of daily.news.filter((n) => !n.broadcastImageUrl)) {
    assert.deepEqual(validateBroadcastFields(item), [], item.title);
  }
});

test("yayın verisi değişmezleri: geçerli ve geçersiz tam ekran görsel alanları", () => {
  const good = {
    broadcastImageUrl: "https://upload.wikimedia.org/wikipedia/commons/4/40/A.jpg",
    broadcastImagePageUrl: "https://commons.wikimedia.org/wiki/File%3AA.jpg",
    broadcastImageLicense: "Public domain", broadcastImageMatchScore: 104
  };
  assert.deepEqual(validateBroadcastFields(good), []);
  assert.ok(validateBroadcastFields({ ...good, broadcastImageUrl: "https://evil.example/a.jpg" }).length > 0);
  assert.ok(validateBroadcastFields({ ...good, broadcastImagePageUrl: "https://example.com/" }).length > 0);
  assert.ok(validateBroadcastFields({ ...good, broadcastImageLicense: "" }).length > 0);
  assert.ok(validateBroadcastFields({ ...good, broadcastImageMatchScore: 33 }).length > 0);
  assert.deepEqual(validateBroadcastFields({ broadcastImageUrl: "" }), []);
});
