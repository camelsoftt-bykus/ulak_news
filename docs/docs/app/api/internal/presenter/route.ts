import { authorizeInternalRequest } from "@/lib/internal-api-auth.mjs";
import { GET as getPresenter } from "../../presenter/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const denied = authorizeInternalRequest(request);
  if (denied) return denied;

  return getPresenter(request);
}
