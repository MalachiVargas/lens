import { discoverLinks } from "@/lib/server";

/** Find pages to import from one start URL (wiki-aware). */
export async function POST(req: Request) {
  const { url, max = 30 } = await req.json();
  try { return Response.json({ urls: await discoverLinks(url, max) }); }
  catch (e) { return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 }); }
}
