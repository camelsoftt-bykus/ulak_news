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

// Proje sözleşmesi: tam 8 haber + açılış + kapanış = 10 ses bölümü.
function newsList(count) {
  return Array.from({ length: count }, (_, index) => ({ title: `${index + 1}. haber başlığı` }));
}

function validPayload(news = newsList(8)) {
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

test("8 haberli ve 10 ses bölümlü sunucu yanıtı kabul edilir", () => {
  assert.equal(accepts(validPayload()), true);
});

test("8 dışındaki haber sayıları (0, 2, 7, 9, 10) reddedilir; sözleşme tam 8 haber ister", () => {
  for (const count of [0, 2, 7, 9, 10]) {
    assert.equal(accepts(validPayload(newsList(count))), false, `${count} haber kabul edilmemeli`);
  }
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


test("yalnızca boşluk içeren script, haber başlığı ve konuşma metni reddedilir", () => {
  const blankScript = validPayload();
  blankScript.script = " \\t\\n";
  assert.equal(accepts(blankScript), false, "boşluklardan oluşan script reddedilmeli");

  const blankTitle = validPayload();
  blankTitle.news[0].title = " \\t\\n";
  assert.equal(accepts(blankTitle), false, "boşluklardan oluşan başlık reddedilmeli");

  const blankText = validPayload();
  blankText.speechSegments[1].text = " \\t\\n";
  assert.equal(accepts(blankText), false, "boşluklardan oluşan konuşma metni reddedilmeli");
});
