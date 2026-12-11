import { generateText, Output } from "ai";
import { z } from "zod";
import { admin, CHAT_MODEL, normKey } from "@/lib/server";
import type { Mapping } from "@/lib/mapping";

export const maxDuration = 300;

const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/** Extract entities + relations from the next batch of chunks, using ONLY the confirmed mapping's types.
 *  Every relation must quote its chunk verbatim, or it is dropped (the receipt rule). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { batch = 16 } = await req.json().catch(() => ({}));
  const db = admin();
  const { data: ws } = await db.from("workspaces").select("mapping,mapping_confirmed").eq("id", id).single();
  if (!ws?.mapping_confirmed) return Response.json({ error: "confirm the mapping first" }, { status: 400 });
  const m = ws.mapping as Mapping;
  const { data: chunks } = await db.from("chunks").select("id,content").eq("workspace_id", id).eq("extracted", false).order("ord").order("id").limit(batch); // openings of every document first
  if (!chunks?.length) return Response.json({ processed: 0, remaining: 0 });

  const etypes = m.entity_types.map(e => e.name) as [string, ...string[]];
  const rtypes = m.relation_types.map(r => r.name) as [string, ...string[]];
  const schema = z.object({
    entities: z.array(z.object({ name: z.string(), type: z.enum(etypes), aliases: z.array(z.string()) })),
    relations: z.array(z.object({
      source: z.string(), type: z.enum(rtypes), target: z.string(),
      qualifier: z.string().nullable(), evidence: z.string().describe("exact verbatim quote from the text that states this relation"),
    })),
  });
  const guide = `ENTITY TYPES:\n${m.entity_types.map(e => `- ${e.name}: ${e.description}`).join("\n")}\nRELATION TYPES:\n${m.relation_types.map(r => `- ${r.from} -${r.name}-> ${r.to}: ${r.description}${r.qualifiers.length ? ` (qualifier one of: ${r.qualifiers.join(", ")})` : ""}`).join("\n")}`;

  let nodesAdded = 0, edgesAdded = 0, rejected = 0;
  const results = await Promise.all(chunks.map(c => generateText({
    model: CHAT_MODEL,
    output: Output.object({ schema }),
    instructions: `Extract a knowledge graph from the text using ONLY these types. Use full canonical names for entities. Only extract relations the text explicitly states. The evidence must be copied word for word from the text. If nothing fits, return empty lists.\n\n${guide}`,
    prompt: c.content,
  }).then(r => ({ c, out: r.output })).catch(() => ({ c, out: null }))));

  for (const { c, out } of results) {
    if (!out) continue;
    const text = norm(c.content);
    const names = new Map<string, { name: string; type: string; aliases: string[] }>();
    for (const e of out.entities) if (e.name.trim()) names.set(normKey(e.name), { name: e.name.trim(), type: e.type, aliases: e.aliases });
    const edges = [];
    for (const r of out.relations) {
      const ev = norm(r.evidence).replace(/^"|"$/g, "");
      if (ev.length < 8 || !text.includes(ev.slice(0, 120))) { rejected++; continue; } // no receipt, no edge
      const s = normKey(r.source), t = normKey(r.target);
      if (!s || !t || s === t) { rejected++; continue; }
      const rt = m.relation_types.find(x => x.name === r.type)!;
      if (!names.has(s)) names.set(s, { name: r.source.trim(), type: rt.from, aliases: [] });
      if (!names.has(t)) names.set(t, { name: r.target.trim(), type: rt.to, aliases: [] });
      edges.push({ workspace_id: id, src: s, dst: t, type: r.type, qualifier: r.qualifier, evidence: r.evidence.slice(0, 400), chunk_id: c.id });
    }
    if (names.size) {
      const ins = await db.from("g_nodes").upsert([...names].map(([key, v]) => ({ workspace_id: id, key, name: v.name, type: v.type, aliases: v.aliases })),
        { onConflict: "workspace_id,key", ignoreDuplicates: true }).select("id");
      nodesAdded += ins.data?.length ?? 0;
    }
    if (edges.length) { await db.from("g_edges").insert(edges); edgesAdded += edges.length; }
  }
  await db.from("chunks").update({ extracted: true }).in("id", chunks.map(c => c.id));
  const { count } = await db.from("chunks").select("id", { count: "exact", head: true }).eq("workspace_id", id).eq("extracted", false);
  return Response.json({ processed: chunks.length, remaining: count ?? 0, nodesAdded, edgesAdded, rejected });
}
