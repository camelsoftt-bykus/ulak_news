import assert from "node:assert/strict";
import test from "node:test";
import { MAX_NEWS_AGE_MS, extractPublishedAtFromHtml, isFreshNews, parsePublishedAt } from "../lib/news-date.mjs";

const NOW = Date.parse("2026-11-29T08:00:00Z");
const HOUR = 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString();

test("eksik veya geçersiz tarih güncel havuza alınmaz", () => {
  for (const bad of [null, undefined, "", "   ", "dün", "32.13.2026", "2026-02-30", 12345, {}, "0000-00-00"]) {
    const r = isFreshNews(bad, NOW);
    assert.equal(r.fresh, false, String(bad));
    assert.equal(r.reason, "missing_or_invalid");
  }
});

test("72 saat sınırı: 71 saat taze, 73 saat eski", () => {
  assert.equal(isFreshNews(iso(NOW - 71 * HOUR), NOW).fresh, true);
  assert.equal(isFreshNews(iso(NOW - 73 * HOUR), NOW).reason, "stale");
  assert.equal(MAX_NEWS_AGE_MS, 72 * HOUR);
});

test("gelecekteki tarih: 30 dk tolerans, 2 saat reddedilir", () => {
  assert.equal(isFreshNews(iso(NOW + 0.5 * HOUR), NOW).fresh, true);
  assert.equal(isFreshNews(iso(NOW + 2 * HOUR), NOW).reason, "future");
});

test("RSS/ISO biçimleri ve saat dilimi", () => {
  assert.equal(parsePublishedAt("2026-11-25T06:30:52.000Z"), Date.parse("2026-11-25T06:30:52Z"));
  assert.equal(parsePublishedAt("Wed, 25 Nov 2026 06:30:52 GMT"), Date.parse("2026-11-25T06:30:52Z"));
  assert.equal(parsePublishedAt("2026-11-25T09:30:52+03:00"), Date.parse("2026-11-25T06:30:52Z"));
});

test("saat dilimi belirtilmeyen tarih Türkiye saati (UTC+3) kabul edilir, sunucu saatine bağlı değildir", () => {
  const expected = Date.parse("2026-11-25T07:30:00Z");
  assert.equal(parsePublishedAt("2026-11-25T10:30:00"), expected);
  assert.equal(parsePublishedAt("2026-11-25 10:30"), expected);
  assert.equal(parsePublishedAt("25.11.2026 10:30"), expected);
  assert.equal(parsePublishedAt("25.11.2026"), Date.parse("2026-11-24T21:00:00Z"));
  assert.equal(parsePublishedAt("2026-11-25"), Date.parse("2026-11-24T21:00:00Z"));
});

test("HTML'den tarih çıkarma: meta, JSON-LD, <time> ve Türkçe biçim; güncelleme tarihi yayın sayılmaz", () => {
  assert.equal(extractPublishedAtFromHtml('<meta property="article:published_time" content="2026-11-25T10:30:00+03:00">'), "2026-11-25T07:30:00.000Z");
  assert.equal(extractPublishedAtFromHtml('<meta content="2026-11-25T07:00:00Z" itemprop="datePublished">'), "2026-11-25T07:00:00.000Z");
  assert.equal(extractPublishedAtFromHtml('<script type="application/ld+json">{"@type":"NewsArticle","datePublished":"2026-11-25T08:00:00Z"}</script>'), "2026-11-25T08:00:00.000Z");
  assert.equal(extractPublishedAtFromHtml('<time datetime="2026-11-25T09:00:00Z">dün</time>'), "2026-11-25T09:00:00.000Z");
  assert.equal(extractPublishedAtFromHtml('<span><time class="d">25.11.2026 10:30</time></span>'), "2026-11-25T07:30:00.000Z");
  assert.equal(extractPublishedAtFromHtml('<meta property="article:modified_time" content="2026-11-25T10:30:00+03:00">'), null);
  assert.equal(extractPublishedAtFromHtml("<html><body>tarih yok</body></html>"), null);
  assert.equal(extractPublishedAtFromHtml(""), null);
});
