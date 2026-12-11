import { admin } from "@/lib/server";

/** Nodes + links for the graph picture (capped so the browser stays fast). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = admin();
  const [n, e] = await Promise.all([
    db.from("g_nodes").select("key,name,type").eq("workspace_id", id).limit(1500),
    db.from("g_edges").select("src,dst,type,inferred").eq("workspace_id", id).limit(3000),
  ]);
  const nodes = n.data ?? [];
  const keys = new Set(nodes.map(x => x.key));
  const links = (e.data ?? []).filter(x => keys.has(x.src) && keys.has(x.dst)).map(x => ({ source: x.src, target: x.dst, type: x.type, inferred: x.inferred }));
  const linked = new Set(links.flatMap(l => [l.source, l.target]));
  return Response.json({ nodes: nodes.filter(x => linked.has(x.key)).map(x => ({ id: x.key, name: x.name, type: x.type })), links });
}
