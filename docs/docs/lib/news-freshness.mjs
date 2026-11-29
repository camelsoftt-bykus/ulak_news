const MAX_AGE_MS = 72 * 60 * 60 * 1000;
const FUTURE_TOLERANCE_MS = 60 * 60 * 1000;

export function isFreshNewsDate(publishedAt, now = Date.now()) {
  if (typeof publishedAt !== "string" || !publishedAt.trim()) return false;
  const published = Date.parse(publishedAt);
  if (!Number.isFinite(published)) return false;
  const age = now - published;
  return age >= -FUTURE_TOLERANCE_MS && age <= MAX_AGE_MS;
}

export function normalizeArticleUrl(value) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:") return "";
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|dclid|mc_cid|mc_eid|ocid|cmpid)$/i.test(key)) {
        url.searchParams.delete(key);
      }
    }
    url.hostname = url.hostname.toLowerCase();
    if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/, "");
    url.searchParams.sort();
    return url.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}
