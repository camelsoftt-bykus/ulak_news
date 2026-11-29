import fs from "node:fs";
import path from "node:path";

const FILES = [
  "daily.json",
  "daily.mp4",
  "daily-poster.jpg",
  ...Array.from({ length: 10 }, (_, i) => `seg-${String(i).padStart(2, "0")}.wav`)
];

function exists(file) {
  try { fs.accessSync(file); return true; } catch { return false; }
}

/**
 * Promote a fully validated staging directory into public/data.
 * Each file rename is atomic on the same filesystem. Existing files are backed
 * up first and restored if any promotion step fails. The workflow must commit
 * and push only after this function completes successfully.
 */
export function promoteStagedPublication(stagingDir, targetDir) {
  const stage = path.resolve(stagingDir);
  const target = path.resolve(targetDir);
  if (!exists(stage) || !fs.statSync(stage).isDirectory()) {
    throw new Error("Staging klasörü bulunamadı.");
  }
  if (!exists(target) || !fs.statSync(target).isDirectory()) {
    throw new Error("Hedef yayın klasörü bulunamadı.");
  }

  const backup = path.join(target, `.ulak-publish-backup-${process.pid}-${Date.now()}`);
  fs.mkdirSync(backup, { recursive: false });
  const backedUp = [];
  const promoted = [];
  const staleSegments = fs.readdirSync(target).filter((name) => /^seg-\\d+\\.wav$/.test(name) && !FILES.includes(name));

  try {
    for (const name of FILES) {
      const source = path.join(stage, name);
      if (!exists(source) || !fs.statSync(source).isFile() || fs.statSync(source).size === 0) {
        throw new Error(`Staging çıktısı eksik veya boş: ${name}`);
      }
    }

    for (const name of staleSegments) {
      fs.renameSync(path.join(target, name), path.join(backup, name));
      backedUp.push(name);
    }

    for (const name of FILES) {
      const destination = path.join(target, name);
      if (exists(destination)) {
        fs.renameSync(destination, path.join(backup, name));
        backedUp.push(name);
      }
      fs.renameSync(path.join(stage, name), destination);
      promoted.push(name);
    }

    fs.rmSync(backup, { recursive: true, force: true });
    fs.rmSync(stage, { recursive: true, force: true });
    return { promoted };
  } catch (error) {
    for (const name of promoted.reverse()) {
      fs.rmSync(path.join(target, name), { force: true });
    }
    for (const name of backedUp.reverse()) {
      const oldFile = path.join(backup, name);
      if (exists(oldFile)) fs.renameSync(oldFile, path.join(target, name));
    }
    fs.rmSync(backup, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const [stagingDir, targetDir] = process.argv.slice(2);
  if (!stagingDir || !targetDir) {
    console.error("Kullanım: node scripts/publish-staged.mjs <staging-klasörü> <hedef-klasör>");
    process.exit(2);
  }
  try {
    const result = promoteStagedPublication(stagingDir, targetDir);
    console.log("YERLEŞTİRME TAMAMLANDI:", result.promoted.join(", "));
  } catch (error) {
    console.error("YERLEŞTİRME BAŞARISIZ; eski dosyalar geri yüklendi:", error.message);
    process.exit(1);
  }
}
