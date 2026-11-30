import assert from "node:assert/strict";
import test from "node:test";
import { authorizeInternalRequest } from "../lib/internal-api-auth.mjs";

const originalToken = process.env.ULAK_INTERNAL_API_TOKEN;

test.after(() => {
  if (originalToken === undefined) delete process.env.ULAK_INTERNAL_API_TOKEN;
  else process.env.ULAK_INTERNAL_API_TOKEN = originalToken;
});

test("internal API rejects requests when its server token is not configured", () => {
  delete process.env.ULAK_INTERNAL_API_TOKEN;
  const response = authorizeInternalRequest(new Request("https://example.test/api/internal"));
  assert.equal(response.status, 503);
});

test("internal API rejects a missing token", () => {
  process.env.ULAK_INTERNAL_API_TOKEN = "a".repeat(64);
  const response = authorizeInternalRequest(new Request("https://example.test/api/internal"));
  assert.equal(response.status, 401);
});

test("internal API rejects an incorrect token", () => {
  process.env.ULAK_INTERNAL_API_TOKEN = "a".repeat(64);
  const response = authorizeInternalRequest(new Request("https://example.test/api/internal", {
    headers: { "x-ulak-internal-token": "b".repeat(64) }
  }));
  assert.equal(response.status, 401);
});

test("internal API accepts the matching server token", () => {
  process.env.ULAK_INTERNAL_API_TOKEN = "a".repeat(64);
  const response = authorizeInternalRequest(new Request("https://example.test/api/internal", {
    headers: { "x-ulak-internal-token": "a".repeat(64) }
  }));
  assert.equal(response, null);
});
