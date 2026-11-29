import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promoteStagedPublication } from "./publish-staged.mjs";

const filenames = [
  "daily.json",
  "daily.mp4",
  "daily-poster.jpg",
  ...Array.from({ length: 10 }, (_, i) => `seg-${String(i).padStart(2, "0")}.wav`)
];

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ulak-publish-"));
  const stage = path.join(root, "stage");
  const target = path.join(root, "public-data");
  fs.mkdirSync(stage);
  fs.mkdirSync(target);
  for (const name of filenames) {
    fs.writeFileSync(path.join(stage, name), `new:${name}`);
    fs.writeFileSync(path.join(target, name), `old:${name}`);
  }
  fs.writeFileSync(path.join(target, "seg-10.wav"), "stale");
  fs.writeFileSync(path.join(target, "unrelated.json"), "keep");
  return { root, stage, target };
}

test("doğrulanmış staging dosyalarını yerleştirir ve eski fazla WAV'ı temizler", () => {
  const { root, stage, target } = setup();
  try {
    const result = promoteStagedPublication(stage, target);
    assert.equal(result.promoted.length, 13);
    for (const name of filenames) {
      assert.equal(fs.readFileSync(path.join(target, name), "utf8"), `new:${name}`);
    }
    assert.equal(fs.existsSync(path.join(target, "seg-10.wav")), false);
    assert.equal(fs.readFileSync(path.join(target, "unrelated.json"), "utf8"), "keep");
    assert.equal(fs.existsSync(stage), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("eksik staging dosyasında eski yayın dosyalarını değiştirmez", () => {
  const { root, stage, target } = setup();
  try {
    fs.rmSync(path.join(stage, "seg-09.wav"));
    assert.throws(() => promoteStagedPublication(stage, target), /eksik veya boş/i);
    for (const name of filenames) {
      assert.equal(fs.readFileSync(path.join(target, name), "utf8"), `old:${name}`);
    }
    assert.equal(fs.readFileSync(path.join(target, "seg-10.wav"), "utf8"), "stale");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
