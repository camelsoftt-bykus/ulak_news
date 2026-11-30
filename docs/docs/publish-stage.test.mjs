// Başarısız üretimde mevcut yayının korunması ve yerleştirmenin güvenli/geri alınabilir olması.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test, { before } from "node:test";
import { SEGMENT_FILENAMES } from "../lib/bulletin-contract.mjs";
import { MANIFEST_NAME, PUBLISH_FILES, runPublishGate, writeGateManifest } from "./publish-gate.mjs";
import { publishStage } from "./publish-stage.mjs";
import { buildStage, cloneDir, readDaily, tempDir, writeDaily } from "./test-fixtures.mjs";

let base;
before(() => { base = buildStage(); });

const OLD = (name) => Buffer.from(`ESKİ-${name}`);
function seedPublic({ stale = true } = {}) {
  const dir = tempDir("ulak-public-");
  for (const name of PUBLISH_FILES) fs.writeFileSync(path.join(dir, name), OLD(name));
  if (stale) fs.writeFileSync(path.join(dir, "seg-10.wav"), OLD("seg-10.wav")); // eski, 11. bölüm
  fs.writeFileSync(path.join(dir, "daily.wav"), OLD("daily.wav"));            // eski tek parça ses
  return dir;
}
const snapshot = (dir) =>
  Object.fromEntries(fs.readdirSync(dir).sort().map((n) => [n, crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, n))).digest("hex")]));
async function approvedStage() {
  const dir = cloneDir(base.dir);
  const result = await runPublishGate({ stageDir: dir, nowMs: base.nowMs });
  assert.equal(result.ok, true, result.errors.join("\n"));
  writeGateManifest(dir);
  return dir;
}

test("kapıdan geçen çıktılar yerleştirilir; eski fazla WAV kaldırılır, ilgisiz dosyaya dokunulmaz", async () => {
  const stage = await approvedStage();
  const pub = seedPublic();
  const result = publishStage({ stageDir: stage, publicDataDir: pub });
  assert.equal(result.published, PUBLISH_FILES.length);
  assert.deepEqual(result.removedStale, ["seg-10.wav"]);
  for (const name of PUBLISH_FILES) {
    assert.deepEqual(fs.readFileSync(path.join(pub, name)), fs.readFileSync(path.join(stage, name)), name);
  }
  assert.deepEqual(fs.readFileSync(path.join(pub, "daily.wav")), OLD("daily.wav"));
  assert.ok(!fs.readdirSync(pub).some((n) => n.endsWith(".ulak-new")));
});

test("kapı başarısızsa (7 haber) manifest yazılmaz ve yerleştirme reddedilir; mevcut yayın aynen kalır", async () => {
  const stage = cloneDir(base.dir);
  const daily = readDaily(stage);
  daily.news.pop(); daily.speechSegments.splice(8, 1); writeDaily(stage, daily);
  const gate = await runPublishGate({ stageDir: stage, nowMs: base.nowMs });
  assert.equal(gate.ok, false);
  assert.ok(!fs.existsSync(path.join(stage, MANIFEST_NAME)));

  const pub = seedPublic();
  const before = snapshot(pub);
  assert.throws(() => publishStage({ stageDir: stage, publicDataDir: pub }), /kapısı onayı/);
  assert.deepEqual(snapshot(pub), before);
});

test("kapıdan sonra değişen dosya (özet uyuşmazlığı) yayımlanmaz", async () => {
  const stage = await approvedStage();
  fs.appendFileSync(path.join(stage, "daily.mp4"), "kurcalandı");
  const pub = seedPublic();
  const before = snapshot(pub);
  assert.throws(() => publishStage({ stageDir: stage, publicDataDir: pub }), /daily\.mp4.*değişmiş/);
  assert.deepEqual(snapshot(pub), before);
});

test("yerleştirme ortasında hata olursa eski yayın birebir geri yüklenir", async () => {
  const stage = await approvedStage();
  const pub = seedPublic();
  const before = snapshot(pub);
  assert.throws(
    () => publishStage({ stageDir: stage, publicDataDir: pub, beforeReplace: (name) => { if (name === "daily.mp4") throw new Error("disk hatası (test)"); } }),
    /geri yüklendi/
  );
  assert.deepEqual(snapshot(pub), before);
});

test("ilk yayında (hedef dosyalar yokken) hata olursa yarım kalan yeni dosyalar temizlenir", async () => {
  const stage = await approvedStage();
  const pub = tempDir("ulak-public-empty-");
  assert.throws(
    () => publishStage({ stageDir: stage, publicDataDir: pub, beforeReplace: (name) => { if (name === "daily.json") throw new Error("hata (test)"); } }),
    /geri yüklendi/
  );
  assert.deepEqual(fs.readdirSync(pub), []);
});

test("daily.json en son yerleştirilir (sayfanın okuduğu işaretçi)", async () => {
  const stage = await approvedStage();
  const order = [];
  publishStage({ stageDir: stage, publicDataDir: seedPublic(), beforeReplace: (name) => order.push(name) });
  assert.equal(order.at(-1), "daily.json");
  assert.equal(order.length, SEGMENT_FILENAMES.length + 3);
});
