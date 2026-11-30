import { timingSafeEqual } from "node:crypto";

const HEADER_NAME = "x-ulak-internal-token";

export function authorizeInternalRequest(request) {
  const expected = process.env.ULAK_INTERNAL_API_TOKEN;

  if (!expected) {
    return Response.json(
      { error: "Internal API is not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const supplied = request.headers.get(HEADER_NAME) || "";
  const expectedBytes = Buffer.from(expected, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");

  const matches =
    expectedBytes.length === suppliedBytes.length &&
    timingSafeEqual(expectedBytes, suppliedBytes);

  if (!matches) {
    return Response.json(
      { error: "Unauthorized." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  return null;
}
