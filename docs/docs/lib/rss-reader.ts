import { fetchArticleText } from "./article-extractor.mjs";
import Parser from "rss-parser";
import { newsSources } from "./news-sources";

const parser = new Parser({
  customFields: {
    item: [
      ["media:content", "mediaContent", { keepArray: true }],
      ["media:thumbnail", "mediaThumbnail", { keepArray: true }],
      ["enclosure", "enclosure"]
    ]
  }
});

const MAX_DAILY_NEWS = 8;

export type CollectedNews = {
  sourceId: string;
  sourceName: string;
  title: string;
  link: string;
  summary: string;
  publishedAt: string | null;
  sourcePriority: number;
  imageUrl?: string;
  imagePageUrl?: string;
  imageTitle?: string;
  imageLicense?: string;
  imageLicenseUrl?: string;
  imageArtist?: string;
  imageCredit?: string;
};

export type SourceStatus = {
  sourceId: string;
  sourceName: string;
  count: number;
  error?: string;
};

export type ImageSearchInput = {
  imageQuery: string;
  imageEntities: string[];
};

type CommonsImage = {
  imageUrl: string;
  imagePageUrl: string;
  imageTitle: string;
  imageLicense: string;
  imageLicenseUrl: string;
  imageArtist: string;
  imageCredit: string;
};

type CommonsPage = {
  title: string;
  imageinfo?: {
    thumburl?: string;
    url?: string;
    mime?: string;
    extmetadata?: Record<string, { value?: string }>;
  }[];
};

let lastSourceStatus: SourceStatus[] = [];

export function getNewsSourceStatus(): SourceStatus[] {
  return lastSourceStatus;
}

function cleanText(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code) =>
      String.fromCodePoint(Number(code))
    )
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCodePoint(parseInt(code, 16))
    )
    .replace(/\s+/g, " ")
    .trim();
}

function isRoutineAnnouncement(title: string): boolean {
  const patterns = [
    /başvuru(ları|ların| süresi| tarihi)?/i,
    /çağrısı yayınlandı/i,
    /destek programı/i,
    /etkinlik takvimi/i,
    /bilim söyleşileri/i,
    /son başvuru tarihi/i,
    /başvuru süresi uzatıldı/i,
    /bilimfest/i,
    /proje başvuruları/i
  ];

  return patterns.some((pattern) => pattern.test(title));
}

function isValidNews(item: CollectedNews): boolean {
  let articleUrl: URL;

  try {
    articleUrl = new URL(item.link);
  } catch {
    return false;
  }

  return (
    item.title.trim().length > 10 &&
    articleUrl.protocol === "https:" &&
    Boolean(articleUrl.hostname) &&
    !item.title.toLowerCase().includes("untitled") &&
    !isRoutineAnnouncement(item.title)
  );
}

async function fetchPage(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; ULAK-News/1.0)",
      Accept: "text/html,application/xhtml+xml"
    },
    signal: AbortSignal.timeout(12000),
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(`Sayfa isteği başarısız: ${response.status}`);
  }

  return response.text();
}

function getMetaContent(html: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const patterns = [
    new RegExp(
      `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']*)["']`,
      "i"
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${escaped}["']`,
      "i"
    )
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return cleanText(match[1]);
  }

  return "";
}

function normalizeImageUrl(raw: string, baseUrl: string): string {
  if (!raw) return "";

  const cleaned = raw
    .replace(/&amp;/g, "&")
    .replace(/&#038;/g, "&")
    .trim();

  if (
    !cleaned ||
    cleaned.startsWith("data:") ||
    cleaned.startsWith("blob:")
  ) {
    return "";
  }

  try {
    const url = new URL(cleaned, baseUrl);

    if (!["https:", "http:"].includes(url.protocol)) return "";
    if (url.hostname === "localhost") return "";
    if (!url.hostname.includes(".")) return "";

    return url.toString();
  } catch {
    return "";
  }
}

function getArticleImage(html: string, articleUrl: string): string {
  const candidates = [
    getMetaContent(html, "og:image"),
    getMetaContent(html, "og:image:url"),
    getMetaContent(html, "twitter:image"),
    getMetaContent(html, "twitter:image:src"),
    getMetaContent(html, "thumbnail")
  ];

  for (const candidate of candidates) {
    const imageUrl = normalizeImageUrl(candidate, articleUrl);
    if (imageUrl) return imageUrl;
  }

  const imageMatch = html.match(
    /<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i
  );

  if (imageMatch?.[1]) {
    return normalizeImageUrl(imageMatch[1], articleUrl);
  }

  return "";
}

function getArticlePathPattern(sourceId: string): RegExp | null {
  const patterns: Record<string, RegExp> = {
    sincan: /^\/haberler\/[^/]+\/?$/,
    etimesgut: /^\/haber\/[^/]+\/?$/,
    ankara: /^\/haberler\/[^/]+\/?$/
  };

  return patterns[sourceId] ?? null;
}

async function collectPageNews(
  source: (typeof newsSources)[number]
): Promise<CollectedNews[]> {
  if (!source.pageUrl) return [];

  const html = await fetchPage(source.pageUrl);
  const baseUrl = new URL(source.pageUrl);
  const allowedPath = getArticlePathPattern(source.id);

  if (!allowedPath) return [];

  const links = Array.from(
    html.matchAll(
      /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi
    )
  );

  const candidates = new Map<string, string>();

  for (const match of links) {
    const rawLink = match[1];
    const linkTitle = cleanText(match[2]);

    try {
      const articleUrl = new URL(rawLink, baseUrl);

      if (articleUrl.hostname !== baseUrl.hostname) continue;
      if (!allowedPath.test(articleUrl.pathname)) continue;
      if (linkTitle.length < 10 || linkTitle.length > 200) continue;

      candidates.set(articleUrl.toString(), linkTitle);
    } catch {
      continue;
    }
  }

  const selected = Array.from(candidates.entries()).slice(0, 12);

  const articles = await Promise.allSettled(
    selected.map(async ([link, linkTitle]) => {
      const articleHtml = await fetchPage(link);

      const title =
        getMetaContent(articleHtml, "og:title") ||
        getMetaContent(articleHtml, "twitter:title") ||
        linkTitle;

      const summary =
        getMetaContent(articleHtml, "og:description") ||
        getMetaContent(articleHtml, "description") ||
        getMetaContent(articleHtml, "twitter:description");

      const jsonLdDates = Array.from(
        articleHtml.matchAll(/"datePublished"\s*:\s*"([^"]+)"/gi)
      ).map((match) => match[1]);
      const timeDate =
        articleHtml.match(/<time\b[^>]*datetime=["']([^"']+)["']/i)?.[1] || "";
      const publishedAt =
        getMetaContent(articleHtml, "article:published_time") ||
        getMetaContent(articleHtml, "date") ||
        timeDate ||
        jsonLdDates[0] ||
        null;

      const imageUrl = getArticleImage(articleHtml, link);

      return {
        sourceId: source.id,
        sourceName: source.name,
        title,
        link,
        summary,
        publishedAt,
        sourcePriority: source.priority,
        ...(imageUrl ? { imageUrl } : {})
      } satisfies CollectedNews;
    })
  );

  return articles.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : []
  );
}

type RssRecord = Record<string, unknown>;

function asRssRecord(value: unknown): RssRecord | null {
  return value !== null && typeof value === "object"
    ? value as RssRecord
    : null;
}

function getRssString(record: RssRecord | null, key: string): string {
  const value = record?.[key];
  return typeof value === "string" ? value : "";
}

function getRssImage(item: RssRecord, articleUrl: string): string {
  const candidates: string[] = [];
  const enclosure = asRssRecord(item.enclosure);
  const image = asRssRecord(item.image);
  const itunes = asRssRecord(item.itunes);

  const enclosureUrl = getRssString(enclosure, "url");
  const imageUrl = getRssString(image, "url");
  const itunesImage = getRssString(itunes, "image");
  if (enclosureUrl) candidates.push(enclosureUrl);
  if (imageUrl) candidates.push(imageUrl);
  if (itunesImage) candidates.push(itunesImage);

  const mediaFields = [item.mediaContent, item.mediaThumbnail]
    .flatMap((value) => Array.isArray(value) ? value : value ? [value] : []);

  for (const value of mediaFields) {
    const media = asRssRecord(value);
    const attributes = asRssRecord(media?.$);
    const attributeUrl = getRssString(attributes, "url");
    const directUrl = getRssString(media, "url");
    if (attributeUrl) candidates.push(attributeUrl);
    if (directUrl) candidates.push(directUrl);
  }

  const content = getRssString(item, "content") ||
    getRssString(item, "content:encoded");
  const contentImage = content.match(
    /<img\b[^>]*src=["']([^"']+)["']/i
  );

  if (contentImage?.[1]) candidates.push(contentImage[1]);

  for (const candidate of candidates) {
    const normalizedUrl = normalizeImageUrl(candidate, articleUrl);
    if (normalizedUrl) return normalizedUrl;
  }

  return "";
}

async function collectRssSource(
  source: (typeof newsSources)[number]
): Promise<CollectedNews[]> {
  if (!source.rssUrl) return [];

  const response = await fetch(source.rssUrl, {
    headers: {
      "User-Agent": "ULAK-News/1.0",
      Accept: "application/rss+xml, application/xml, text/xml"
    },
    signal: AbortSignal.timeout(12000),
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(`${source.name}: RSS hatası (${response.status})`);
  }

  const xml = await response.text();
  const feed = await parser.parseString(xml);

  return feed.items.slice(0, 20).map((rawItem) => {
    const item = rawItem as unknown as RssRecord;
    // Bağlantısı olmayan RSS kaydını kaynak ana sayfasına yönlendirme:
    // aksi hâlde farklı haberler aynı ana sayfa bağlantısıyla sahte kayıt oluşturabilir.
    const link = getRssString(item, "link").trim();
    const imageUrl = link ? getRssImage(item, link) : "";
    const title = getRssString(item, "title");
    const summary =
      getRssString(item, "contentSnippet") ||
      getRssString(item, "content") ||
      getRssString(item, "summary");
    const publishedAt =
      getRssString(item, "isoDate") ||
      getRssString(item, "pubDate") ||
      null;

    return {
      sourceId: source.id,
      sourceName: source.name,
      title: cleanText(title),
      link,
      summary: cleanText(summary),
      publishedAt,
      sourcePriority: source.priority,
      ...(imageUrl ? { imageUrl } : {})
    };
  });
}

// WIKIMEDIA COMMONS GÖRSEL ARAMA

function normalizeText(value: string): string {
  return value
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getWords(value: string): string[] {
  const stopWords = new Set([
    "the", "and", "for", "with", "from", "that",
    "this", "into", "about", "over", "under",
    "news", "article", "photo", "image",
    "ve", "ile", "icin", "olan", "olarak", "bir",
    "bu", "da", "de", "son", "yeni", "daha",
    "hakkinda", "aciklama", "haber", "haberleri",
    "gundem", "ankara", "turkiye"
  ]);

  return normalizeText(value)
    .split(" ")
    .filter((word) => word.length >= 3 && !stopWords.has(word));
}

function getMetadata(
  metadata: Record<string, { value?: string }> | undefined,
  key: string
): string {
  return cleanText(metadata?.[key]?.value || "");
}

function isAllowedLicense(name: string, copyrighted: string): boolean {
  const license = name.toLowerCase();

  if (copyrighted.toLowerCase() === "false") return true;

  return (
    /cc0|public domain|public domain mark/.test(license) ||
    /cc by 4\.0/.test(license) ||
    /cc by 3\.0/.test(license) ||
    /cc by 2\.0/.test(license) ||
    /cc by 1\.0/.test(license)
  );
}

function containsPhrase(haystack: string, phrase: string): boolean {
  const normalizedHaystack = ` ${normalizeText(haystack)} `;
  const normalizedPhrase = normalizeText(phrase);

  if (!normalizedPhrase || normalizedPhrase.length < 3) return false;

  return normalizedHaystack.includes(` ${normalizedPhrase} `);
}

function getVerifiedEntities(
  news: CollectedNews,
  entities: string[]
): string[] {
  const sourceText = `${news.title} ${news.summary}`;

  return entities
    .filter((entity) => typeof entity === "string")
    .map((entity) => entity.trim())
    .filter((entity) => {
      if (entity.length < 3 || entity.length > 80) return false;
      return containsPhrase(sourceText, entity);
    })
    .slice(0, 3);
}

function buildSearchQueries(
  imageQuery: string,
  verifiedEntities: string[],
  articleTitle: string,
  articleSummary: string
): string[] {
  const queries: string[] = [];

  const cleanQuery = imageQuery
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

  if (cleanQuery) queries.push(cleanQuery);

  const cleanTitle = articleTitle
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

  if (
    cleanTitle &&
    !queries.some((query) => normalizeText(query) === normalizeText(cleanTitle))
  ) {
    queries.push(cleanTitle);
  }

  for (const entity of verifiedEntities) {
    if (queries.length >= 3) break;

    if (
      !queries.some((query) =>
        normalizeText(query).includes(normalizeText(entity))
      )
    ) {
      queries.push(entity);
    }
  }

  if (queries.length < 3) {
    const summaryQuery = [...new Set(getWords(articleSummary))].slice(0, 5).join(" ");
    if (
      summaryQuery &&
      !queries.some((query) => normalizeText(query) === normalizeText(summaryQuery))
    ) {
      queries.push(summaryQuery);
    }
  }

  return queries;
}

function scoreImage(
  page: CommonsPage,
  description: string,
  imageQueryWords: string[],
  verifiedEntities: string[]
): { score: number; reason: string } {
  const searchableText = `${page.title} ${description}`;
  const searchableWords = new Set(getWords(searchableText));

  const matchedEntities = verifiedEntities.filter((entity) =>
    containsPhrase(searchableText, entity)
  );

  const uniqueQueryWords = [...new Set(imageQueryWords)];

  const matchedQueryWords = uniqueQueryWords.filter((word) =>
    searchableWords.has(word)
  );

  if (matchedEntities.length > 0) {
    return {
      score: 100 + matchedEntities.length * 5 + matchedQueryWords.length,
      reason: "Haberde geçen özel isim eşleşti"
    };
  }

  if (matchedQueryWords.length >= 2) {
    return {
      score: 30 + matchedQueryWords.length,
      reason: "Haber konusu kelimeleri eşleşti"
    };
  }

  const strongMatches = matchedQueryWords.filter((word) => word.length >= 4);
  if (strongMatches.length >= 1) {
    return {
      score: 8 + strongMatches.length,
      reason: "Haber başlığı veya konusu kelimesi eşleşti"
    };
  }

  return {
    score: 0,
    reason: "Yetersiz konu eşleşmesi"
  };
}

export async function findCommonsImage(
  news: CollectedNews,
  input: ImageSearchInput
): Promise<CommonsImage | null> {
  const verifiedEntities = getVerifiedEntities(
    news,
    input.imageEntities || []
  );

  const fallbackQuery = input.imageQuery || news.title;
  const imageQueryWords = [
    ...new Set([
      ...getWords(fallbackQuery),
      ...getWords(news.title),
      ...getWords(news.summary)
    ])
  ];

  const queries = buildSearchQueries(
    fallbackQuery,
    verifiedEntities,
    news.title,
    news.summary
  );

  if (queries.length === 0) return null;

  let bestImage: CommonsImage | null = null;
  let bestScore = 0;

  for (const query of queries) {
    try {
      const searchUrl = new URL(
        "https://commons.wikimedia.org/w/api.php"
      );

      searchUrl.search = new URLSearchParams({
        action: "query",
        format: "json",
        generator: "search",
        gsrsearch: query,
        gsrnamespace: "6",
        gsrlimit: "8",
        prop: "imageinfo",
        iiprop: "url|mime|extmetadata",
        iiurlwidth: "1400",
        iiextmetadatalanguage: "en"
      }).toString();

      const response = await fetch(searchUrl, {
        headers: {
          "User-Agent": "ULAK-News/1.0 (news image attribution)"
        },
        signal: AbortSignal.timeout(10000),
        cache: "no-store"
      });

      if (!response.ok) continue;

      const data = await response.json();

      const pages = Object.values(
        data.query?.pages || {}
      ) as CommonsPage[];

      for (const page of pages) {
        const info = page.imageinfo?.[0];
        if (!info) continue;

        const imageUrl = info.thumburl || info.url || "";

        if (!imageUrl.startsWith("https://upload.wikimedia.org/")) {
          continue;
        }

        if (
          !["image/jpeg", "image/png", "image/webp"].includes(
            info.mime || ""
          )
        ) {
          continue;
        }

        const metadata = info.extmetadata;
        const license = getMetadata(metadata, "LicenseShortName");
        const copyrighted = getMetadata(metadata, "Copyrighted");

        if (!isAllowedLicense(license, copyrighted)) continue;

        const description = getMetadata(
          metadata,
          "ImageDescription"
        ).slice(0, 1600);

        const match = scoreImage(
          page,
          description,
          imageQueryWords,
          verifiedEntities
        );

        if (match.score <= bestScore) continue;

        const fileName = page.title.replace(/^File:/, "");

        const attribution = getMetadata(metadata, "Attribution");

        const artist =
          attribution ||
          getMetadata(metadata, "Artist") ||
          getMetadata(metadata, "Credit") ||
          "Belirtilmemiş";

        const credit = getMetadata(metadata, "Credit");

        bestScore = match.score;

        bestImage = {
          imageUrl,
          imagePageUrl:
            "https://commons.wikimedia.org/wiki/" +
            encodeURIComponent(page.title.replace(/ /g, "_")),
          imageTitle: fileName,
          imageLicense: license || "Public domain",
          imageLicenseUrl: getMetadata(metadata, "LicenseUrl"),
          imageArtist: artist,
          imageCredit: credit
        };
      }
    } catch (error) {
      console.error(`[ULAK görsel] Arama hatası: ${query}`, error);
    }
  }

  return bestImage;
}

/*
 * Haber seçimi:
 * Önce Sincan ve Etimesgut haberlerini ayrı ayrı öne al.
 * Ardından Ankara, Türkiye, dünya ve bilim haberleriyle dengele.
 */
function balanceSources(items: CollectedNews[]): CollectedNews[] {
  const regions = ["ankara", "turkey", "world", "science"] as const;
  const selected: CollectedNews[] = [];
  const usedLinks = new Set<string>();

  const getDate = (item: CollectedNews): number => {
    if (!item.publishedAt) return 0;
    const date = new Date(item.publishedAt).getTime();
    return Number.isFinite(date) ? date : 0;
  };

  const newestFirst = (a: CollectedNews, b: CollectedNews) =>
    getDate(b) - getDate(a);

  const addCandidate = (candidate: CollectedNews | undefined) => {
    if (!candidate || selected.length >= MAX_DAILY_NEWS) return;
    if (usedLinks.has(candidate.link)) return;
    selected.push(candidate);
    usedLinks.add(candidate.link);
  };

  // Resmî Sincan ve Etimesgut kaynaklarına birer öncelikli yer ayır.
  for (const sourceId of ["sincan", "etimesgut"]) {
    const candidate = items
      .filter((item) => item.sourceId === sourceId)
      .sort(newestFirst)[0];
    addCandidate(candidate);
  }

  // Resmî kaynaklardan biri haber vermezse yerel RSS aramasından tamamla.
  const localFallback = items
    .filter((item) => item.sourceId === "google-sincan" && !usedLinks.has(item.link))
    .sort(newestFirst);
  while (selected.length < 2 && localFallback.length > 0) {
    addCandidate(localFallback.shift());
  }

  for (const region of regions) {
    if (selected.length >= MAX_DAILY_NEWS) break;

    const sourceIds = newsSources
      .filter((source) => source.enabled && source.region === region)
      .map((source) => source.id);

    const candidate = items
      .filter((item) => sourceIds.includes(item.sourceId) && !usedLinks.has(item.link))
      .sort(newestFirst)[0];

    addCandidate(candidate);
  }

  const remaining = items
    .filter((item) => !usedLinks.has(item.link))
    .sort((a, b) => {
      if (a.sourcePriority !== b.sourcePriority) {
        return a.sourcePriority - b.sourcePriority;
      }
      return newestFirst(a, b);
    });

  for (const item of remaining) {
    if (selected.length >= MAX_DAILY_NEWS) break;
    addCandidate(item);
  }

  return selected;
}

export async function collectRssNews(): Promise<CollectedNews[]> {
  const sources = newsSources.filter((source) => source.enabled);

  const results = await Promise.all(
    sources.map(async (source) => {
      try {
        const items = source.rssUrl
          ? await collectRssSource(source)
          : await collectPageNews(source);

        return {
          items,
          status: {
            sourceId: source.id,
            sourceName: source.name,
            count: items.length
          } satisfies SourceStatus
        };
      } catch (error) {
        return {
          items: [],
          status: {
            sourceId: source.id,
            sourceName: source.name,
            count: 0,
            error: error instanceof Error ? error.message : "Bilinmeyen hata"
          } satisfies SourceStatus
        };
      }
    })
  );

  lastSourceStatus = results.map((result) => result.status);

  const collected = results.flatMap((result) => result.items);
  const now = Date.now();
  const maxAgeMs = 72 * 60 * 60 * 1000;
  const freshNews = collected.filter((item) => {
    if (!item.publishedAt) {
      console.info("[ULAK haber] Yayın tarihi yok; haber tarih etiketi olmadan dahil edildi:", item.title);
      return true;
    }
    const published = new Date(item.publishedAt).getTime();
    if (!Number.isFinite(published)) {
      console.warn("[ULAK haber] Yayın tarihi okunamadığı için atlandı:", item.title);
      return false;
    }
    const age = now - published;
    if (age < -60 * 60 * 1000 || age > maxAgeMs) {
      console.info("[ULAK haber] Güncellik filtresi nedeniyle atlandı:", item.title, item.publishedAt);
      return false;
    }
    return true;
  });
  const uniqueNews = new Map<string, CollectedNews>();

  for (const item of freshNews) {
    if (!isValidNews(item)) continue;
    const key = item.link.replace(/\/$/, "").toLowerCase();
    if (!uniqueNews.has(key)) uniqueNews.set(key, item);
  }

  return balanceSources(Array.from(uniqueNews.values()));
}
