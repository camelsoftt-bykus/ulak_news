// Boru hattı sözleşme korumaları. Next.js route dosyaları (TypeScript) Node 20'de içe aktarılamadığından
// ve playwright gerektiren render-video burada çalıştırılamadığından, bu testler kaynak metni üzerinden
// kritik değişmezleri doğrular (broadcast-visuals.test.mjs ile aynı yaklaşım). Davranış testleri ilgili
// .mjs modüllerinde (bulletin-contract, image-match, news-date, publish-gate, publish-stage) yer alır.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = (relative) => fs.readFileSync(new URL(relative, import.meta.url), "utf8");
const render = read("./render-video.mjs");
const presenter = read("../app/api/presenter/route.ts");
const tts = read("../app/api/tts/route.ts");
const internalPresenter = read("../app/api/internal/presenter/route.ts");
const internalTts = read("../app/api/internal/tts/route.ts");
const internalAuth = read("../lib/internal-api-auth.mjs");
const reader = read("../lib/rss-reader.ts");
const workflow = read("../../../.github/workflows/daily-news.yml");

test("render-video: sözleşmeyi uygular, 10'dan fazla haberi kabul eden eski kontrol yok, tek parça WAV yedeği kapalı", () => {
  assert.match(render, /assertBulletinContract\(daily\)/);
  assert.doesNotMatch(render, /news\.length > 10/);
  assert.match(render, /tek parça daily\.wav yedeği kullanılmaz/);
  assert.match(render, /process\.env\.ULAK_STAGE_DIR/);
  // Önceki düzeltme korunur: eksik görsel videoyu durdurmaz.
  assert.match(render, /console\.warn\(/);
  assert.match(render, /Eksik görsellerde ULAK stüdyo sunumu devam edecek/);
});

test("presenter: 8 haber sözleşmesi, Gemini çağrısından ÖNCE yetersiz haber hatası", () => {
  assert.match(presenter, /\.slice\(0, REQUIRED_NEWS\)/);
  assert.doesNotMatch(presenter, /\.slice\(0, 10\)/);
  assert.doesNotMatch(presenter, /0 ile 10 arasında|\(0-10\)/);
  const gate = presenter.indexOf("insufficientNewsPayload(news.length)");
  const firstGemini = presenter.indexOf("generativelanguage.googleapis.com");
  assert.ok(gate > 0 && firstGemini > 0 && gate < firstGemini, "yetersiz haber kontrolü Gemini çağrısından önce olmalı");
  assert.match(presenter, /status: 503/);
  // Önceki düzeltme korunur: story-index doğrulaması kullanılır.
  assert.match(presenter, /validateStoryIndexes\(result\.stories, news\.length\)/);
  assert.match(presenter, /INVALID_STORY_INDEXES/);
});

test("presenter: Gemini içeriği günlüğe yazılmaz ve herkese açık yanıta sızdırılmaz", () => {
  assert.doesNotMatch(presenter, /detail:/);
  assert.doesNotMatch(presenter, /generatedText\.slice/);
  assert.doesNotMatch(presenter, /console\.error\([^)]*generatedText\s*\)/);
  assert.doesNotMatch(presenter, /lastGeminiError\.slice/);
  assert.doesNotMatch(presenter, /promptFeedback/);
  assert.match(presenter, /summarizeGeminiError\(/);
  for (const code of ["GEMINI_INVALID_JSON", "GEMINI_EMPTY_RESPONSE", "PRESENTER_INTERNAL_ERROR"]) {
    assert.match(presenter, new RegExp(code));
  }
});

test("tts: ham Gemini yanıtı ve sağlayıcı mesajı günlüğe/yanıta yazılmaz", () => {
  assert.doesNotMatch(tts, /JSON\.stringify\(result\)\.slice/);
  assert.doesNotMatch(tts, /message:\s*error\.providerMessage/);
  assert.doesNotMatch(tts, /error instanceof Error \? error\.message/);
});

test("internal Gemini/TTS endpoints: token zorunlu; public browser endpoints remain separate", () => {
  assert.match(internalPresenter, /authorizeInternalRequest\(request\)/);
  assert.match(internalTts, /authorizeInternalRequest\(request\)/);
  assert.match(internalAuth, /timingSafeEqual/);
  assert.match(internalAuth, /x-ulak-internal-token/);
  assert.match(workflow, /secrets\.ULAK_INTERNAL_API_TOKEN/);
  assert.match(workflow, /\/api\/internal\/presenter/);
  assert.match(workflow, /\/api\/internal\/tts/);
  assert.match(workflow, /x-ulak-internal-token/);
  assert.doesNotMatch(workflow, /https:\/\/ulaknews-docs\.vercel\.app\/api\/(presenter|tts)/);
});

test("rss-reader: tarihsiz haber elenir; lisans varsayımı yok; yalnızca güçlü görsel eşleşmesi kabul", () => {
  assert.match(reader, /isFreshNews\(item\.publishedAt, now\)/);
  assert.doesNotMatch(reader, /!item\.publishedAt\) return true/); // tarihsiz haber artık "taze" sayılmaz
  assert.doesNotMatch(reader, /error: error instanceof Error \? error\.message/); // /api/news yanıtına ham hata metni konmaz
  assert.match(reader, /error: "Kaynak alınamadı"/);
  assert.doesNotMatch(reader, /license \|\| "Public domain"/);
  assert.match(reader, /verifyCommonsLicense\(/);
  assert.match(reader, /isConfidentImageMatch\(match\)/);
  assert.match(reader, /isPlausibleImageUrl\(url\.toString\(\)\)/);
  assert.match(reader, /const MAX_DAILY_NEWS = 8;/);
});

test("workflow: staging → kapı → yerleştirme → yayın sırası; eski dosyalar başta silinmez; ham yanıt loglanmaz", () => {
  assert.doesNotMatch(workflow, /rm -f docs\/docs\/public\/data\/seg-/);
  assert.doesNotMatch(workflow, /cat \/tmp\/presenter\.json/);
  assert.match(workflow, /ULAK_STAGE_DIR=/);
  assert.match(workflow, /stage="\$ULAK_STAGING_DIR"\s+http_code=/);
  const gate = workflow.indexOf("node scripts/publish-gate.mjs");
  const place = workflow.indexOf("node scripts/publish-stage.mjs");
  const add = workflow.indexOf("git add -A --");
  const renderStep = workflow.indexOf("node scripts/render-video.mjs");
  assert.ok(renderStep > 0 && renderStep < gate && gate < place && place < add, "adım sırası bozuk");
  assert.match(workflow, /'docs\/docs\/public\/data\/seg-\*\.wav'/);
  // Değişmeyenler: cron ve push tetikleyicisi yok.
  assert.match(workflow, /cron: "0 5,17 \* \* \*"/);
  assert.doesNotMatch(workflow, /^\s*push:/m);
  // Presenter 8 haber / 10 segment filtresini kullanır; seslendirme staging'e yazar.
  assert.match(workflow, /validate-presenter-response\.jq/);
  assert.match(workflow, /final_wav="\$stage\/seg-\$index\.wav"/);
});

test("presenter response validator: root type must be object before field access", () => {
  const validator = read("./validate-presenter-response.jq");
  assert.match(validator, /^type == "object" and/m);
  assert.match(workflow, /top_level_type=\$\(jq -r 'type' \/tmp\/presenter\.json\)/);
  assert.match(workflow, /gelen tür: \$top_level_type/);
});
