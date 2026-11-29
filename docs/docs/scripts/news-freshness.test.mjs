import test from "node:test";
import assert from "node:assert/strict";
import { isFreshNewsDate, normalizeArticleUrl } from "../lib/news-freshness.mjs";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");

test("freshness rejects missing and invalid publication dates", () => {
  assert.equal(isFreshNewsDate(null, NOW), false);
  assert.equal(isFreshNewsDate("", NOW), false);
  assert.equal(isFreshNewsDate("not-a-date", NOW), false);
});

test("freshness accepts dates inside the 72-hour window", () => {
  assert.equal(isFreshNewsDate("2026-11-29T12:00:00.000Z", NOW), true);
  assert.equal(isFreshNewsDate("2026-11-27T12:00:00.000Z", NOW), true);
});

test("freshness rejects stale and implausibly future-dated articles", () => {
  assert.equal(isFreshNewsDate("2026-11-27T11:59:59.000Z", NOW), false);
  assert.equal(isFreshNewsDate("2026-11-30T13:00:01.000Z", NOW), false);
});

test("canonical article URLs ignore fragments and tracking parameters", () => {
  assert.equal(
    normalizeArticleUrl("https://Example.com/haber/123/?utm_source=rss&fbclid=abc#top"),
    "https://example.com/haber/123"
  );
  assert.equal(
    normalizeArticleUrl("https://example.com/haber/123?gclid=xyz"),
    "https://example.com/haber/123"
  );
});

test("canonical article URLs preserve meaningful query parameters and reject non-HTTPS", () => {
  assert.equal(
    normalizeArticleUrl("https://example.com/haber?id=42"),
    "https://example.com/haber?id=42"
  );
  assert.equal(normalizeArticleUrl("http://example.com/haber"), "");
});
