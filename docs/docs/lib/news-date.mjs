/**
 * Haber tarihi ayrıştırma ve güncellik kuralları.
 * Tarihi olmayan veya okunamayan haber güncel havuza alınmaz.
 * Saat dilimi belirtilmeyen tarihler Türkiye saati (Europe/Istanbul, UTC+3) kabul edilir.
 */
export const MAX_NEWS_AGE_MS = 72 * 60 * 60 * 1000;
export const MAX_FUTURE_SKEW_MS = 60 * 60 * 1000;

const ZONELESS = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/;
const TURKISH = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/;

function fromParts(year, month, day, hour = 0, minute = 0, second = 0) {
  const ms = Date.UTC(year, month - 1, day, hour - 3, minute, second);
  const check = new Date(ms + 3 * 60 * 60 * 1000);
  const valid =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day &&
    hour < 24 && minute < 60 && second < 60;
  return valid ? ms : null;
}

/**
 * @param {unknown} raw
 * @returns {number | null} UTC milisaniye veya null
 */
export function parsePublishedAt(raw) {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value) return null;

  const turkish = TURKISH.exec(value);
  if (turkish) {
    return fromParts(
      Number(turkish[3]), Number(turkish[2]), Number(turkish[1]),
      Number(turkish[4] ?? 0), Number(turkish[5] ?? 0)
    );
  }

  const zoneless = ZONELESS.exec(value);
  if (zoneless) {
    return fromParts(
      Number(zoneless[1]), Number(zoneless[2]), Number(zoneless[3]),
      Number(zoneless[4] ?? 0), Number(zoneless[5] ?? 0), Number(zoneless[6] ?? 0)
    );
  }

  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).getUTCFullYear() >= 2000 ? parsed : null;
}

/**
 * @param {unknown} raw
 * @param {number} nowMs
 * @param {{ maxAgeMs?: number, futureSkewMs?: number }} [options]
 * @returns {{ fresh: boolean, reason: "ok" | "missing_or_invalid" | "future" | "stale", publishedMs: number | null }}
 */
export function isFreshNews(raw, nowMs, options = {}) {
  const { maxAgeMs = MAX_NEWS_AGE_MS, futureSkewMs = MAX_FUTURE_SKEW_MS } = options;
  const publishedMs = parsePublishedAt(raw);
  if (publishedMs === null) return { fresh: false, reason: "missing_or_invalid", publishedMs };
  const age = nowMs - publishedMs;
  if (age < -futureSkewMs) return { fresh: false, reason: "future", publishedMs };
  if (age > maxAgeMs) return { fresh: false, reason: "stale", publishedMs };
  return { fresh: true, reason: "ok", publishedMs };
}

function meta(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+(?:name|property|itemprop)=["']${escaped}["'][^>]+content=["']([^"']*)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property|itemprop)=["']${escaped}["']`, "i")
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return match[1].trim();
  }
  return "";
}

/**
 * Sayfa HTML'inden yayın tarihini (ISO) çıkarmaya çalışır; bulamazsa null.
 * Yalnızca "yayın/oluşturma" tarihlerine bakar; "güncelleme" tarihini yayın tarihi saymaz.
 * @param {string} html
 * @returns {string | null}
 */
export function extractPublishedAtFromHtml(html) {
  if (typeof html !== "string" || !html) return null;
  const candidates = [
    meta(html, "article:published_time"),
    meta(html, "datePublished"),
    meta(html, "date"),
    meta(html, "DC.date.issued"),
    ...Array.from(html.matchAll(/"datePublished"\s*:\s*"([^"]+)"/gi)).map((match) => match[1]),
    html.match(/<time\b[^>]*datetime=["']([^"']+)["']/i)?.[1] ?? "",
    html.match(/<time\b[^>]*>\s*([^<]{6,40}?)\s*<\/time>/i)?.[1] ?? ""
  ];
  for (const candidate of candidates) {
    const ms = parsePublishedAt(candidate);
    if (ms !== null) return new Date(ms).toISOString();
  }
  return null;
}
