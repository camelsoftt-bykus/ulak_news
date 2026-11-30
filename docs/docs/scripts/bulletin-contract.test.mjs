import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  REQUIRED_NEWS, REQUIRED_SEGMENTS, SEGMENT_FILENAMES,
  assertBulletinContract, insufficientNewsPayload, summarizeGeminiError
} from "../lib/bulletin-contract.mjs";
import { makeDaily } from "./test-fixtures.mjs";

test("sözleşme sabitleri: 8 haber, 10 segment, 10 WAV adı", () => {
  assert.equal(REQUIRED_NEWS, 8);
  assert.equal(REQUIRED_SEGMENTS, 10);
  assert.deepEqual(SEGMENT_FILENAMES, Array.from({ length: 10 }, (_, i) => `seg-0${i}.wav`.replace("seg-010", "seg-10")));
});

test("8 haber kabul edilir", () => assert.doesNotThrow(() => assertBulletinContract(makeDaily({ news: 8 }))));

for (const count of [0, 1, 5, 7, 9, 10]) {
  test(`${count} haber reddedilir`, () => {
    assert.throws(() => assertBulletinContract(makeDaily({ news: count })), /tam 8 haber/);
  });
}

test("haber sayısı 8 ama segment sayısı 9 veya 11 ise reddedilir", () => {
  const short = makeDaily(); short.speechSegments.pop();
  const long = makeDaily(); long.speechSegments.push({ type: "story", index: 11, text: "fazla" });
  assert.throws(() => assertBulletinContract(short), /tam 10 speechSegments/);
  assert.throws(() => assertBulletinContract(long), /tam 10 speechSegments/);
});

test("intro / story / closing sırası bozuksa reddedilir", () => {
  const d1 = makeDaily(); d1.speechSegments[0].type = "story";
  const d2 = makeDaily(); d2.speechSegments.at(-1).type = "story";
  const d3 = makeDaily(); d3.speechSegments[4] = null;
  for (const d of [d1, d2, d3]) assert.throws(() => assertBulletinContract(d), /sıralamasında/);
});

test("nesne olmayan veya news/speechSegments eksik veriler reddedilir", () => {
  for (const bad of [null, [], "x", {}, { news: [] }, { news: "x", speechSegments: [] }]) {
    assert.throws(() => assertBulletinContract(bad));
  }
});

test("INSUFFICIENT_NEWS gövdesi güvenli: yalnızca kod ve sayılar", () => {
  const payload = insufficientNewsPayload(5);
  assert.deepEqual(Object.keys(payload).sort(), ["availableNews", "code", "error", "requiredNews"]);
  assert.equal(payload.code, "INSUFFICIENT_NEWS");
  assert.equal(payload.requiredNews, 8);
  assert.equal(payload.availableNews, 5);
});

test("Gemini hata özeti anahtar veya uzun gövde sızdırmaz", () => {
  const secret = "AIzaSyFAKE-SECRET-KEY-0123456789";
  const body = JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED", message: `Quota. key=${secret}`.padEnd(2000, "x") } });
  const summary = summarizeGeminiError(body);
  assert.ok(summary.startsWith("RESOURCE_EXHAUSTED"));
  assert.ok(summary.length <= 220, `özet çok uzun: ${summary.length}`);
  // Özet kısaltıldığı için uzun gövdenin devamı yok:
  assert.ok(!summary.includes("x".repeat(200)));
  assert.equal(summarizeGeminiError("<html>502 Bad Gateway</html>").includes("html"), false);
  assert.match(summarizeGeminiError("<html>502</html>"), /JSON değil/);
});

test("jq filtresi sözleşme sabitleriyle senkron (jq çalıştırmadan metin kontrolü)", () => {
  const jq = fs.readFileSync(new URL("./validate-presenter-response.jq", import.meta.url), "utf8");
  assert.match(jq, new RegExp(`length == ${REQUIRED_NEWS}\\)`));
  assert.match(jq, new RegExp(`\\(\\.speechSegments \\| length\\) == ${REQUIRED_SEGMENTS}`));
  assert.doesNotMatch(jq, /length <= 10/);
});
