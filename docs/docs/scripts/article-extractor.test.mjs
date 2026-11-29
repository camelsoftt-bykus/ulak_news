import test from "node:test";
import assert from "node:assert/strict";
import { extractArticleText, isSafeArticleUrl } from "../lib/article-extractor.mjs";

test("article extractor reads visible multi-paragraph publisher content", () => {
  const p = (n) => "<p>" + ("Bu haberin doğrulanmış ayrıntısı ve gelişmeler hakkında açıklayıcı metin. ").repeat(3) + " Bölüm " + n + ".</p>";
  const html = "<html><body><nav>Menü</nav><article><h1>Başlık</h1>" + p(1) + p(2) + p(3) + "</article></body></html>";
  const result = extractArticleText(html);
  assert.ok(result.text.length >= 350);
  assert.equal(result.paragraphs.length, 3);
  assert.ok(!result.text.includes("Menü"));
});

test("article extractor rejects title and one-line RSS-like descriptions", () => {
  const html = "<html><head><meta name='description' content='Kısa açıklama'></head><body><h1>Haber başlığı</h1><p>Kısa açıklama.</p></body></html>";
  assert.deepEqual(extractArticleText(html), { text: "", paragraphs: [] });
});

test("JSON-LD NewsArticle articleBody is accepted", () => {
  const body = Array.from({ length: 5 }, (_, i) => "Bu haberin kaynak metnindeki ayrıntılı paragraf " + (i + 1) + ". " + "Olayın gelişimi ve açıklamalar bu paragrafta anlatılıyor. ".repeat(2)).join("\n\n");
  const html = "<script type='application/ld+json'>" + JSON.stringify({ "@type": "NewsArticle", articleBody: body }) + "</script>";
  assert.ok(extractArticleText(html).text.length >= 350);
});

test("article URL validation rejects non-HTTPS and private hosts", () => {
  assert.equal(isSafeArticleUrl("http://example.com/haber"), false);
  assert.equal(isSafeArticleUrl("https://127.0.0.1/haber"), false);
  assert.equal(isSafeArticleUrl("https://example.com/haber"), true);
});

test("article URL validation rejects literal IPv4 and IPv6 hosts", () => {
  assert.equal(isSafeArticleUrl("https://8.8.8.8/news"), false);
  assert.equal(isSafeArticleUrl("https://[::ffff:7f00:1]/news"), false);
});
