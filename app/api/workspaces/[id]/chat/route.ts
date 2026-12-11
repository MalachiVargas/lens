import { embed, generateText } from "ai";
import { admin, CHAT_MODEL, EMBED_MODEL, normKey } from "@/lib/server";
import type { Mapping } from "@/lib/mapping";

export const maxDuration = 120;

type Fact = { src: string; dst: string; type: string; qualifier: string | null; evidence: string | null; inferred: boolean; rule: string | null };

const nodeCache = new Map<string, { t: number; nodes: { key: string; name: string; aliases: string[] }[] }>();
async function nodeNames(ws: string) {
  const c = nodeCache.get(ws);
  if (c && Date.now() - c.t < 60_000) return c.nodes;
  const { data } = await admin().from("g_nodes").select("key,name,aliases").eq("workspace_id", ws).limit(5000);
  const nodes = data ?? [];
  nodeCache.set(ws, { t: Date.now(), nodes });
  return nodes;
}

function matchKeys(q: string, nodes: { key: string; name: string; aliases: string[] }[]) {
  const nq = " " + normKey(q) + " ";
  const firsts = new Map<string, number>();
  for (const n of nodes) { const f = normKey(n.name).split(" ")[0]; firsts.set(f, (firsts.get(f) ?? 0) + 1); }
  const hits: { key: string; len: number }[] = [];
  for (const n of nodes) {
    const first = normKey(n.name).split(" ")[0];
    const uniqueFirst = first.length > 3 && (firsts.get(first) ?? 0) <= 3 ? [first] : []; // "Daenerys" -> Daenerys Targaryen (and a few same-name candidates)
    for (const t of [n.name, ...(n.aliases ?? []), ...uniqueFirst]) {
      const k = normKey(t);
      if (k.length >= 3 && nq.includes(" " + k + " ")) { hits.push({ key: n.key, len: k.length }); break; }
    }
  }
  return hits.sort((a, b) => b.len - a.len).map(h => h.key).slice(0, 6);
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { question, graph = true } = await req.json();
  const db = admin();
  const { data: ws } = await db.from("workspaces").select("name,description,mapping,rules_text").eq("id", id).single();

  // Layer 1 (always): vector RAG over the user's documents.
  const { embedding } = await embed({ model: EMBED_MODEL, value: question });
  const { data: hits } = await db.rpc("match_chunks", { ws: id, query_embedding: embedding as unknown as string, k: 6 });
  const chunks = (hits ?? []) as { id: number; content: string; title: string; source: string; similarity: number }[];
  const passages = chunks.map((c, i) => ({ id: `P${i + 1}`, title: c.title, source: c.source, body: c.content }));
  const passageBlock = passages.map(p => `${p.id}. [${p.title}] ${p.body}`).join("\n\n");

  if (!graph) {
    const { text } = await generateText({
      model: CHAT_MODEL, maxOutputTokens: 3000, prompt: question,
      instructions: `Answer the question about "${ws?.name}" using the retrieved passages. Cite passages as [P#]. Be concise (2-5 sentences).\n\nPASSAGES:\n${passageBlock}`,
    });
    return Response.json({ mode: "rag", answer: text, passages, facts: [], paths: [], flags: [], graph: null });
  }

  // Layer 2: the networkx graph built from the confirmed mapping.
  const keys = matchKeys(question, await nodeNames(id));
  const ctxRes = await fetch(new URL("/api/py/context", req.url), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ workspace_id: id, keys, chunk_ids: chunks.map(c => c.id) }),
  });
  const ctx = ctxRes.ok ? await ctxRes.json() : { seeds: [], facts: [], paths: [], flags: [], graph: null };
  const facts: Fact[] = ctx.facts ?? [];
  const fmt = (f: Fact) => `${f.src} -[${f.type}${f.qualifier ? ` (${f.qualifier})` : ""}]-> ${f.dst}${f.inferred ? `  (inferred by rule ${f.rule})` : ""}  [receipt: "${(f.evidence ?? "").slice(0, 160)}"]`;
  const m = ws?.mapping as Mapping | null;
  const checkRules = (m?.rules ?? []).map(r => `- ${r.id} (${r.kind}): ${r.you_said} -> ${r.lens_will}`).join("\n");

  const { text } = await generateText({
    model: CHAT_MODEL, maxOutputTokens: 3000, prompt: question,
    instructions: `You answer questions about "${ws?.name}" using a knowledge graph built from the user's own data, plus retrieved passages.

ENTITIES MATCHED: ${(ctx.seeds ?? []).join(", ") || "(none)"}

GRAPH FACTS (F#):
${facts.map((f, i) => `F${i + 1}. ${fmt(f)}`).join("\n") || "(none)"}

${(ctx.paths ?? []).map((p: { from: string; to: string; steps: Fact[] }) => `PATH ${p.from} -> ${p.to}: ${p.steps.map(s => `${s.src} -${s.type}-> ${s.dst}`).join(" ; ")}`).join("\n")}

RULE FLAGS FROM THE GRAPH: ${(ctx.flags ?? []).map((f: { rule: string; name: string; detail: string }) => `${f.rule}: ${f.name} (${f.detail})`).join("; ") || "(none)"}

THE EXPERT'S RULES:
${checkRules || "(none)"}

PASSAGES (P#):
${passageBlock}

HOW TO ANSWER:
1. First line: "⚠️ FALSE PREMISE: <one sentence>" if the graph or passages contradict an assumption in the question, otherwise "✅ Premise OK".
2. Then answer in 2-5 sentences. Cite every claim with [F#] or [P#]. Prefer graph facts; inferred facts are valid and should be named as inferred.
3. Apply the expert's rules. If the data does not contain the answer, say so. Never invent.`,
  });

  return Response.json({
    mode: "graph", answer: text, passages,
    facts: facts.map((f, i) => ({ id: `F${i + 1}`, ...f })), paths: ctx.paths ?? [], flags: ctx.flags ?? [], graph: ctx.graph ?? null, seeds: ctx.seeds ?? [],
  });
}
