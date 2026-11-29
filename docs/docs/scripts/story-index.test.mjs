import assert from "node:assert/strict";
import test from "node:test";
import { validateStoryIndexes } from "../lib/story-index.mjs";

test("valid source indexes pass even when Gemini reorders records", () => {
  assert.equal(validateStoryIndexes([{ index: 2 }, { index: 1 }], 2), true);
});

test("zero stories are valid for an empty source list", () => {
  assert.equal(validateStoryIndexes([], 0), true);
});

test("missing, duplicate and out-of-range indexes are rejected", () => {
  assert.equal(validateStoryIndexes([{ index: 1 }, {}], 2), false);
  assert.equal(validateStoryIndexes([{ index: 1 }, { index: 1 }], 2), false);
  assert.equal(validateStoryIndexes([{ index: 1 }, { index: 3 }], 2), false);
});

test("string and fractional indexes are rejected", () => {
  assert.equal(validateStoryIndexes([{ index: "1" }], 1), false);
  assert.equal(validateStoryIndexes([{ index: 1.5 }], 1), false);
});

test("non-object records and mismatched counts are rejected", () => {
  assert.equal(validateStoryIndexes([null], 1), false);
  assert.equal(validateStoryIndexes(["story"], 1), false);
  assert.equal(validateStoryIndexes([{ index: 1 }], 2), false);
  assert.equal(validateStoryIndexes(null, 0), false);
});
