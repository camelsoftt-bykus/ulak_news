// Kapıdan geçen staging çıktılarını public/data içine güvenli yerleştirir.
// Dosya özetleri (sha256) kapı sonrası değişmemiş olmalı; herhangi bir adım başarısız olursa eski dosyalar geri yüklenir.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MANIFEST_NAME, PUBLISH_FILES, sha256File } from "./publish-gate.mjs";

// Yerleştirme sırası: ses ve video önce, sayfanın okuduğu daily.json en son.
const ORDER = [...PUBLISH_FILES.filter((name) => name !== "daily.json"), "daily.json"];

/**
 * @param {{ stageDir: string, publicDataDir: string, beforeReplace?: (name: string) => void }} options
 */
export function publishStage({ stageDir, publicDataDir, beforeReplace }) {
  const manifestPath = path.join(stageDir, MANIFEST_NAME);
  if (!fs.existsSync(manifestPath)) {
    throw new Error("Yayın kapısı onayı (.gate-ok.json) yok; yayımlama reddedildi.");
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  for (const name of PUBLISH_FILES) {
    const source = path.join(stageDir, name);
    if (!fs.existsSync(source) || manifest.files?.[name] !== sha256File(source)) {
      throw new Error(`${name} kapı onayından sonra değişmiş veya eksik; yayımlama reddedildi.`);
    }
  }

  fs.mkdirSync(publicDataDir, { recursive: true });
  const backupDir = path.join(stageDir, ".backup");
  fs.rmSync(backupDir, { recursive: true, force: true });
  fs.mkdirSync(backupDir, { recursive: true });

  const replaced = [];
  try {
    for (const name of ORDER) {
      const target = path.join(publicDataDir, name);
      const hadOld = fs.existsSync(target);
      if (hadOld) fs.copyFileSync(target, path.join(backupDir, name));
      beforeReplace?.(name);
      const temp = `${target}.ulak-new`;
      fs.copyFileSync(path.join(stageDir, name), temp);
      fs.renameSync(temp, target);
      replaced.push({ name, hadOld });
    }
  } catch (error) {
    // Geri al: eski dosyaları yerine koy, yeni eklenenleri sil.
    for (const { name, hadOld } of replaced.reverse()) {
      const target = path.join(publicDataDir, name);
      if (hadOld) fs.copyFileSync(path.join(backupDir, name), target);
      else fs.rmSync(target, { force: true });
    }
    for (const name of ORDER) fs.rmSync(path.join(publicDataDir, `${name}.ulak-new`), { force: true });
    throw new Error(`Yerleştirme başarısız, eski yayın geri yüklendi: ${error.message}`);
  }

  // Yalnızca başarıdan sonra: yeni setin parçası olmayan eski seg-*.wav dosyalarını kaldır.
  const keep = new Set(PUBLISH_FILES);
  const removed = [];
  for (const name of fs.readdirSync(publicDataDir)) {
    if (/^seg-\d+\.wav$/.test(name) && !keep.has(name)) {
      fs.rmSync(path.join(publicDataDir, name));
      removed.push(name);
    }
  }
  return { published: ORDER.length, removedStale: removed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const stageDir = process.env.ULAK_STAGE_DIR || process.argv[2];
    if (!stageDir) throw new Error("ULAK_STAGE_DIR tanımlı değil.");
    const result = publishStage({ stageDir, publicDataDir: path.join(process.cwd(), "public", "data") });
    console.log(`Yayın dosyaları yerleştirildi: ${result.published} dosya; kaldırılan eski WAV: ${result.removedStale.length}.`);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
