import { admin } from "@/lib/server";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = admin();
  const [ws, docs, chunks, unextracted, nodes, edges] = await Promise.all([
    db.from("workspaces").select("*").eq("id", id).single(),
    db.from("documents").select("id,title,source,chars,created_at").eq("workspace_id", id).order("id", { ascending: false }).limit(200),
    db.from("chunks").select("id", { count: "exact", head: true }).eq("workspace_id", id),
    db.from("chunks").select("id", { count: "exact", head: true }).eq("workspace_id", id).eq("extracted", false),
    db.from("g_nodes").select("id", { count: "exact", head: true }).eq("workspace_id", id),
    db.from("g_edges").select("id", { count: "exact", head: true }).eq("workspace_id", id),
  ]);
  if (ws.error) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({
    ...ws.data, documents: docs.data ?? [],
    counts: { chunks: chunks.count ?? 0, unextracted: unextracted.count ?? 0, nodes: nodes.count ?? 0, edges: edges.count ?? 0 },
  });
}
