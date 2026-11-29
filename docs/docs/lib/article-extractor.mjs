import { isIP } from "node:net";

const MIN_ARTICLE_CHARS = 180;
const MAX_ARTICLE_CHARS = 9000;

function decodeEntities(value) {
  return value.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function htmlToParagraphs(html) {
  const cleaned = html.replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|footer|header|aside|form|button|iframe|figure|picture)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(script|style|noscript)\b[^>]*\/?>/gi, " ");
  const paragraphs = [];
  for (const match of cleaned.matchAll(/<(p|h[2-4]|li)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
    const text = decodeEntities(match[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (text.length >= 45 && !paragraphs.includes(text)) paragraphs.push(text);
  }
  return paragraphs;
}

function articleBodyFromJsonLd(html) {
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(match[1].replace(/^\s*<!--|-->\s*$/g, ""));
      const queue = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length) {
        const item = queue.shift();
        if (!item || typeof item !== "object") continue;
        if (Array.isArray(item)) { queue.push(...item); continue; }
        if (item["@graph"]) queue.push(...item["@graph"]);
        const type = item["@type"];
        const isArticle = (Array.isArray(type) ? type : [type]).some((v) =>
          typeof v === "string" && /Article|NewsArticle|ReportageNewsArticle/i.test(v)
        );
        if (isArticle && typeof item.articleBody === "string") {
          const paragraphs = item.articleBody.split(/\n{2,}|(?<=[.!?])\s{2,}/)
            .map((v) => v.replace(/\s+/g, " ").trim()).filter((v) => v.length >= 35);
          if (paragraphs.join(" ").length >= MIN_ARTICLE_CHARS) return paragraphs;
        }
      }
    } catch { /* Ignore malformed JSON-LD and try visible article markup. */ }
  }
  return [];
}

export function extractArticleText(html) {
  if (typeof html !== "string" || !html.trim()) return { text: "", paragraphs: [] };
  let paragraphs = articleBodyFromJsonLd(html);
  if (!paragraphs.length) {
    const candidates = [];
    const selectors = [
      /<(?:article|main)\b[^>]*>([\s\S]*?)<\/(?:article|main)\s*>/gi,
      /<(?:div|section)\b[^>]*(?:class|id)=["'][^"']*(?:article[-_ ]?(?:body|content|text)|story[-_ ]?body|entry[-_ ]?content|post[-_ ]?content|news[-_ ]?(?:body|detail|content)|detail[-_ ]?content|haber[-_ ]?(?:metni|icerik|detay)|content[-_ ]?body|text[-_ ]?content|articleBody)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section)\s*>/gi
    ];
    for (const selector of selectors) {
      for (const match of html.matchAll(selector)) {
        const found = htmlToParagraphs(match[1]);
        const length = found.join(" ").length;
        if (length > 0) candidates.push({ paragraphs: found, length });
      }
    }
    candidates.sort((a, b) => b.length - a.length);
    paragraphs = candidates[0]?.paragraphs || [];
    if (paragraphs.join(" ").length < MIN_ARTICLE_CHARS) {
      const generic = htmlToParagraphs(html);
      if (generic.join(" ").length > paragraphs.join(" ").length) paragraphs = generic;
    }
  }
  let total = 0;
  const limited = [];
  for (const paragraph of paragraphs) {
    const remaining = MAX_ARTICLE_CHARS - total;
    if (remaining <= 0) break;
    const clipped = paragraph.slice(0, remaining);
    limited.push(clipped);
    total += clipped.length;
  }
  const text = limited.join("\n\n");
  return text.length >= MIN_ARTICLE_CHARS ? { text, paragraphs: limited } : { text: "", paragraphs: [] };
}

export function isSafeArticleUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (url.protocol !== "https:" || url.username || url.password || isIP(host)) return false;
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|fc[0-9a-f]{2}:|fe80:)/i.test(host)) return false;
    const private172 = host.match(/^172\.(\d+)\./);
    if (private172 && Number(private172[1]) >= 16 && Number(private172[1]) <= 31) return false;
    return Boolean(host.includes(".") || host.includes(":"));
  } catch { return false; }
}

export async function fetchArticleText(initialUrl) {
  if (!isSafeArticleUrl(initialUrl)) return { text: "", paragraphs: [], url: "", reason: "invalid_url" };
  let currentUrl = initialUrl;
  const timeout = AbortSignal.timeout(9000);
  try {
    for (let redirects = 0; redirects <= 5; redirects++) {
      if (!isSafeArticleUrl(currentUrl)) return { text: "", paragraphs: [], url: "", reason: "unsafe_redirect" };
      const response = await fetch(currentUrl, {
        redirect: "manual",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; ULAK-News/1.0; +https://ulaknews-docs.vercel.app)",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.7,en;q=0.6"
        },
        signal: timeout,
        cache: "no-store"
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location || redirects === 5) return { text: "", paragraphs: [], url: currentUrl, reason: "redirect_limit" };
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      if (!response.ok) return { text: "", paragraphs: [], url: currentUrl, reason: "http_error" };
      const contentType = response.headers.get("content-type") || "";
      if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) return { text: "", paragraphs: [], url: currentUrl, reason: "not_html" };
      const length = Number(response.headers.get("content-length") || 0);
      if (length > 2000000) return { text: "", paragraphs: [], url: currentUrl, reason: "page_too_large" };
      const html = (await response.text()).slice(0, 2000000);
      const extracted = extractArticleText(html);
      return { ...extracted, url: currentUrl, reason: extracted.text ? "" : "article_body_not_found" };
    }
  } catch {
    return { text: "", paragraphs: [], url: currentUrl, reason: "fetch_failed" };
  }
  return { text: "", paragraphs: [], url: currentUrl, reason: "redirect_limit" };
}
