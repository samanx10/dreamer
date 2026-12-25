import { API_BASE_URL } from "@/lib/config";

/** Tells the CLI where this site's API is, so nobody has to type its URL. */
export const dynamic = "force-static";

export function GET() {
  return Response.json({ apiUrl: API_BASE_URL });
}
