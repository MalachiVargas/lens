import { createClient } from "@supabase/supabase-js";

export type Node = { id: string; name: string; house: string | null; aliases: string[]; died_season: number | null; died_episode: number | null; death_manner: string | null; canon: string };
export type Edge = { src: string; dst: string; type: string; qualifier: string | null; evidence: string | null; source: string };
export type Pattern = { id: string; name: string; definition: string; commits: string[]; near_miss: string[] };
export type Passage = { id: number; node_id: string; title: string; section: string; canon: string; url: string; body: string };

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

let cache: { nodes: Node[]; edges: Edge[]; patterns: Pattern[] } | null = null;
export async function loadLens() {
  if (cache) return cache;
  const [n, e, p] = await Promise.all([
    sb.from("nodes").select("*"),
    sb.from("edges").select("src,dst,type,qualifier,evidence,source"),
    sb.from("patterns").select("*"),
  ]);
  cache = { nodes: n.data as Node[], edges: e.data as Edge[], patterns: p.data as Pattern[] };
  return cache;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Map words in the question to graph nodes: full names, aliases, unique first names. */
export function matchEntities(q: string, nodes: Node[]) {
  const firstCount = new Map<string, number>();
  for (const n of nodes) { const f = n.name.split(" ")[0].toLowerCase(); firstCount.set(f, (firstCount.get(f) ?? 0) + 1); }
  const hits: { node: Node; at: number; len: number }[] = [];
  for (const n of nodes) {
    const first = n.name.split(" ")[0];
    const terms = [n.name, ...(n.aliases ?? [])];
    if (first.length > 3 && firstCount.get(first.toLowerCase()) === 1) terms.push(first);
    for (const t of terms) {
      if (t.length < 3) continue;
      const m = new RegExp(`\\b${esc(t)}\\b`, "i").exec(q);
      if (m) { hits.push({ node: n, at: m.index, len: t.length }); break; }
    }
  }
  // Prefer longer matches, drop nodes whose match is inside a longer one (e.g. "Robb" inside "Robb Stark" is fine, dupes removed).
  hits.sort((a, b) => b.len - a.len);
  const out: typeof hits = [];
  for (const h of hits) if (!out.some(o => h.at >= o.at && h.at < o.at + o.len)) out.push(h);
  return out.sort((a, b) => a.at - b.at).map(h => h.node);
}

/** Breadth-first shortest path over the undirected graph (the networkx graph, served from Supabase). */
export function shortestPath(a: string, b: string, edges: Edge[]) {
  const adj = new Map<string, { to: string; e: Edge }[]>();
  const add = (x: string, y: string, e: Edge) => { if (!adj.has(x)) adj.set(x, []); adj.get(x)!.push({ to: y, e }); };
  for (const e of edges) { add(e.src, e.dst, e); add(e.dst, e.src, e); }
  const prev = new Map<string, { from: string; e: Edge }>(); const seen = new Set([a]); const queue = [a];
  while (queue.length) {
    const x = queue.shift()!;
    if (x === b) break;
    for (const { to, e } of adj.get(x) ?? []) if (!seen.has(to)) { seen.add(to); prev.set(to, { from: x, e }); queue.push(to); }
  }
  if (!seen.has(b)) return null;
  const steps: Edge[] = []; let cur = b;
  while (cur !== a) { const p = prev.get(cur)!; steps.unshift(p.e); cur = p.from; }
  return steps;
}

export async function searchPassages(q: string, names: string[]) {
  const stop = new Set("what why how who did does the and was were with from that this have been since into about their there they them when where which would could should is are of to in on for a an it his her".split(" "));
  const words = [...names, ...q.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(w => w.length > 3 && !stop.has(w))];
  const query = [...new Set(words)].map(w => (w.includes(" ") ? `"${w}"` : w)).join(" or ");
  const { data } = await sb.rpc("search_passages", { q: query, n: 5 });
  return (data ?? []) as Passage[];
}
