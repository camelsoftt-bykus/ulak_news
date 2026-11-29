import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const filterPath = fileURLToPath(new URL("./validate-presenter-response.jq", import.meta.url));

function accepts(payload) {
  const result = spawnSync("jq", ["-e", "-f", filterPath], {
    input: JSON.stringify(payload),
    encoding: "utf8"
  });
  if (result.error) throw result.error;
  return result.status === 0;
}

function validPayload(news = Array.from({ length: 8 }, (_, index) => ({ title: `Haber ${index + 1} başlığı`, link: `https://example.com/haber-${index + 1}` }))) {
  return {
    script: "Giriş. Haberler. Kapanış.",
    news,
    speechSegments: [
      { type: "intro", text: "Giriş." },
      ...news.map((_, index) => ({ type: "story", text: `Haber ${index + 1}.` })),
      { type: "closing", text: "Kapanış." }
    ]
  };
}

test("sekiz haberli geçerli sunucu yanıtı kabul edilir", () => {
  assert.equal(accepts(validPayload()), true);
});

test("sıfır haberli yanıt reddedilir", () => {
  assert.equal(accepts(validPayload([])), false);
});

test("yedi veya dokuz haberli yanıt reddedilir", () => {
  assert.equal(accepts(validPayload(Array.from({ length: 7 }, (_, i) => ({ title: `Haber ${i + 1}`, link: `https://example.com/haber-${i + 1}` })))), false);
  assert.equal(accepts(validPayload(Array.from({ length: 9 }, (_, i) => ({ title: `Haber ${i + 1}`, link: `https://example.com/haber-${i + 1}` })))), false);
});

test("haber ve ses bölümü sayısı uyuşmazsa reddedilir", () => {
  const payload = validPayload();
  payload.speechSegments.pop();
  assert.equal(accepts(payload), false);
});

test("açılış, haber ve kapanış sırası bozuksa reddedilir", () => {
  const payload = validPayload();
  payload.speechSegments[1].type = "closing";
  assert.equal(accepts(payload), false);
});

test("başlıksız haber reddedilir", () => {
  const payload = validPayload();
  payload.news[0].title = "";
  assert.equal(accepts(payload), false);
});

test("hata nesnesi ve kök dizisi reddedilir", () => {
  assert.equal(accepts({ error: "upstream", ...validPayload() }), false);
  assert.equal(accepts([validPayload()]), false);
});

test("boş konuşma metni reddedilir", () => {
  const payload = validPayload();
  payload.speechSegments[1].text = "";
  assert.equal(accepts(payload), false);
});

test("yinelenen haber bağlantısı veya başlığı reddedilir", () => {
  const duplicateLink = validPayload();
  duplicateLink.news[1].link = duplicateLink.news[0].link;
  assert.equal(accepts(duplicateLink), false);

  const duplicateTitle = validPayload();
  duplicateTitle.news[1].title = duplicateTitle.news[0].title;
  assert.equal(accepts(duplicateTitle), false);
});
