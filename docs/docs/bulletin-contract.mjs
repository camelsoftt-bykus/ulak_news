/**
 * ULAK bülten sözleşmesi (proje sahibi onayı, 2026-11-24):
 * tam 8 haber + intro + closing = 10 speechSegments = 10 WAV.
 * Presenter, jq doğrulaması, verify-segments, render-video ve yayın kapısı bu sabitleri kullanır.
 */
export const REQUIRED_NEWS = 8;
export const REQUIRED_SEGMENTS = REQUIRED_NEWS + 2;
export const SEGMENT_FILENAMES = Array.from(
  { length: REQUIRED_SEGMENTS },
  (_, index) => `seg-${String(index).padStart(2, "0")}.wav`
);

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Bülten yapısı sözleşmeye uymuyorsa Türkçe açıklamalı Error fırlatır.
 * @param {unknown} daily
 */
export function assertBulletinContract(daily) {
  if (!isObject(daily)) throw new Error("Bülten verisi bir nesne olmalı.");
  if (!Array.isArray(daily.news) || daily.news.length !== REQUIRED_NEWS) {
    const received = Array.isArray(daily.news) ? daily.news.length : "yok";
    throw new Error(`Bülten tam ${REQUIRED_NEWS} haber içermeli (gelen: ${received}).`);
  }
  if (!Array.isArray(daily.speechSegments) || daily.speechSegments.length !== REQUIRED_SEGMENTS) {
    const received = Array.isArray(daily.speechSegments) ? daily.speechSegments.length : "yok";
    throw new Error(
      `Bülten tam ${REQUIRED_SEGMENTS} speechSegments içermeli: ${REQUIRED_NEWS} haber + açılış + kapanış (gelen: ${received}).`
    );
  }
  const types = daily.speechSegments.map((segment) => (isObject(segment) ? segment.type : undefined));
  if (
    types[0] !== "intro" ||
    types.slice(1, -1).some((type) => type !== "story") ||
    types[types.length - 1] !== "closing"
  ) {
    throw new Error("Ses bölümleri intro + 8 story + closing sıralamasında değil.");
  }
}

/**
 * Presenter 8 haber toplayamadığında döndürülen güvenli hata gövdesi (iç ayrıntı yok).
 * @param {number} availableNews
 */
export function insufficientNewsPayload(availableNews) {
  return {
    error: "Yeterli sayıda doğrulanmış haber bulunamadı; eksik bülten yayınlanmadı.",
    code: "INSUFFICIENT_NEWS",
    requiredNews: REQUIRED_NEWS,
    availableNews
  };
}

/**
 * Gemini hata gövdesinden günlüğe yazılabilecek kısa ve güvenli bir özet çıkarır.
 * Ham gövdeyi asla döndürmez.
 * @param {string} text
 */
export function summarizeGeminiError(text) {
  try {
    const parsed = JSON.parse(text);
    const error = isObject(parsed) && isObject(parsed.error) ? parsed.error : {};
    const status = typeof error.status === "string" ? error.status.slice(0, 40) : "UNKNOWN";
    const message = typeof error.message === "string"
      ? error.message.replace(/[\r\n]+/g, " ").slice(0, 160)
      : "";
    return `${status}${message ? `: ${message}` : ""}`;
  } catch {
    return `yanıt JSON değil (${typeof text === "string" ? text.length : 0} karakter)`;
  }
}
