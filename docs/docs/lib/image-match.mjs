/**
 * Haber görseli eşleştirme, lisans doğrulama ve URL denetimi (saf fonksiyonlar).
 * rss-reader.ts bu modülü kullanır; ağ veya rss-parser bağımlılığı yoktur, bu yüzden Gemini'siz test edilir.
 */

/** Tam ekran yayın görseli için asgari skor: doğrulanmış özel isim (>=100) veya >=4 konu kelimesi (>=34). */
export const MIN_BROADCAST_SCORE = 34;

const PAGE_EXTENSIONS = /\.(?:html?|php\d?|aspx?|jsp|cgi)$/i;

export function normalizeText(value) {
  return String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that",
  "this", "into", "about", "over", "under",
  "news", "article", "photo", "image",
  "ve", "ile", "icin", "olan", "olarak", "bir",
  "bu", "da", "de", "son", "yeni", "daha",
  "hakkinda", "aciklama", "haber", "haberleri",
  "gundem", "ankara", "turkiye"
]);

export function getWords(value) {
  return normalizeText(value)
    .split(" ")
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
}

export function containsPhrase(haystack, phrase) {
  const normalizedHaystack = ` ${normalizeText(haystack)} `;
  const normalizedPhrase = normalizeText(phrase);
  if (!normalizedPhrase || normalizedPhrase.length < 3) return false;
  return normalizedHaystack.includes(` ${normalizedPhrase} `);
}

/**
 * @param {{ title?: string }} page
 * @param {string} description
 * @param {string[]} imageQueryWords
 * @param {string[]} verifiedEntities
 */
export function scoreImage(page, description, imageQueryWords, verifiedEntities) {
  const searchableText = `${page.title} ${description}`;
  const searchableWords = new Set(getWords(searchableText));
  const matchedEntities = verifiedEntities.filter((entity) => containsPhrase(searchableText, entity));
  const matchedQueryWords = [...new Set(imageQueryWords)].filter((word) => searchableWords.has(word));

  if (matchedEntities.length > 0) {
    return {
      score: 100 + matchedEntities.length * 5 + matchedQueryWords.length,
      reason: "Haberde geçen özel isim eşleşti"
    };
  }
  if (matchedQueryWords.length >= 2) {
    return { score: 30 + matchedQueryWords.length, reason: "Haber konusu kelimeleri eşleşti" };
  }
  const strongMatches = matchedQueryWords.filter((word) => word.length >= 4);
  if (strongMatches.length >= 1) {
    return { score: 8 + strongMatches.length, reason: "Haber başlığı veya konusu kelimesi eşleşti" };
  }
  return { score: 0, reason: "Yetersiz konu eşleşmesi" };
}

/** Yayın görseli olarak kabul edilebilecek kadar güçlü eşleşme mi? */
export function isConfidentImageMatch(match) {
  return Boolean(match) && typeof match.score === "number" && match.score >= MIN_BROADCAST_SCORE;
}

/**
 * Commons lisansını doğrular. Belirsiz lisans için "Public domain" varsayımı YAPILMAZ.
 * @param {{ license?: string, licenseUrl?: string, copyrighted?: string, artist?: string }} input
 * @returns {{ ok: boolean, license: string, reason: string }}
 */
export function verifyCommonsLicense({ license = "", licenseUrl = "", copyrighted = "", artist = "" }) {
  const name = String(license).trim();
  const lower = name.toLowerCase();
  if (!name) return { ok: false, license: "", reason: "Lisans adı yok" };

  if (/cc0|public domain/.test(lower)) return { ok: true, license: name, reason: "Kamu malı / CC0" };

  const ccBy = /^cc by (1|2|3|4)\.0$/.exec(lower);
  if (ccBy) {
    const urlOk = /^https:\/\/creativecommons\.org\/licenses\/by\/[1-4]\.0\/?/i.test(String(licenseUrl).trim());
    if (!urlOk) return { ok: false, license: name, reason: "CC BY için lisans bağlantısı doğrulanamadı" };
    const credit = String(artist).trim();
    if (!credit || credit === "Belirtilmemiş") {
      return { ok: false, license: name, reason: "CC BY için atıf bilgisi yok" };
    }
    return { ok: true, license: name, reason: "CC BY, bağlantı ve atıf doğrulandı" };
  }

  if (String(copyrighted).trim().toLowerCase() === "false") {
    // Açık Commons verisi: telif hakkı yok. Etiket, kayıtlı veride yeniden doğrulanabilsin diye açıkça yazılır.
    return {
      ok: true,
      license: `Public domain (${name})`,
      reason: "Commons telif hakkı yok (Copyrighted=False) olarak işaretli"
    };
  }
  return { ok: false, license: name, reason: "İzin verilen lisanslar arasında değil" };
}

/**
 * Ana sayfa veya HTML sayfası adresini görsel olarak kabul etmez.
 * (Gerçek içerik türü sunucu tarafında /api/news-image proxy'sinde ayrıca doğrulanır.)
 * @param {string} href
 */
export function isPlausibleImageUrl(href) {
  try {
    const url = new URL(href);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    if (url.pathname === "" || url.pathname === "/") return false;
    if (PAGE_EXTENSIONS.test(url.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

const isStr = (value) => typeof value === "string" && value.trim().length > 0;

/**
 * Yayın verisindeki tam ekran görsel alanları için değişmez kural kontrolü (yayın kapısı kullanır).
 * Tam ekran görsel yoksa (boş) hata yoktur: stüdyo sunumu devam eder.
 * @param {Record<string, unknown>} item
 * @returns {string[]} hata listesi
 */
export function validateBroadcastFields(item) {
  if (!isStr(item?.broadcastImageUrl)) return [];
  const errors = [];
  let url = null;
  try { url = new URL(String(item.broadcastImageUrl)); } catch { /* aşağıda raporlanır */ }
  if (!url || url.protocol !== "https:" || url.hostname !== "upload.wikimedia.org") {
    errors.push("broadcastImageUrl upload.wikimedia.org adresi değil");
  } else if (!isPlausibleImageUrl(url.toString())) {
    errors.push("broadcastImageUrl görsel adresi gibi görünmüyor");
  }
  if (!/^https:\/\/commons\.wikimedia\.org\/wiki\/File/i.test(String(item.broadcastImagePageUrl ?? ""))) {
    errors.push("broadcastImagePageUrl Commons dosya sayfası değil");
  }
  const license = verifyCommonsLicense({
    license: String(item.broadcastImageLicense ?? ""),
    licenseUrl: String(item.broadcastImageLicenseUrl ?? ""),
    copyrighted: "",
    artist: String(item.broadcastImageArtist ?? item.broadcastImageCredit ?? "")
  });
  if (!license.ok) {
    // "Copyrighted=False" yalnızca üretim anında bilinir; kayıtlı veride lisans adı kamu malı/CC değilse kabul etme.
    errors.push(`broadcastImageLicense doğrulanamadı: ${license.reason}`);
  }
  const score = item.broadcastImageMatchScore;
  if (typeof score !== "number" || score < MIN_BROADCAST_SCORE) {
    errors.push("broadcastImageMatchScore yok veya asgari eşleşme skorunun altında");
  }
  return errors;
}
