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

function validPayload(news = [{ title: "Birinci haber başlığı" }, { title: "İkinci haber başlığı" }]) {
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

test("iki haberli geçerli sunucu yanıtı kabul edilir", () => {
  assert.equal(accepts(validPayload()), true);
});

test("sıfır haberli geçerli sunucu yanıtı kabul edilir", () => {
  assert.equal(accepts(validPayload([])), true);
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
