import { authorizeInternalRequest } from "@/lib/internal-api-auth.mjs";
import { POST as postTts } from "../../tts/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: Request) {
  const denied = authorizeInternalRequest(request);
  if (denied) return denied;

  return postTts(request);
}
