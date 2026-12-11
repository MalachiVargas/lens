import { generateText } from "ai";
import { loadLens, matchEntities, shortestPath, searchPassages, type Edge } from "@/lib/lens";

const MODEL = process.env.LENS_MODEL ?? "anthropic/claude-haiku-5.5";

export async function POST(req: Request) {
  const { question, canon = "show" } = (await req.json()) as { question: string; canon?: "show" | "book" };
  const { nodes, edges, patterns } = await loadLens();
  const byId = new Map(nodes.map(n => [n.id, n]));
  const name = (id: string) => byId.get(id)?.name ?? id;

  const ents = matchEntities(question, nodes);
  const ids = new Set(ents.map(e => e.id));
  const facts: Edge[] = edges.filter(e => ids.has(e.src) || ids.has(e.dst));
  const path = ents.length >= 2 ? shortestPath(ents[0].id, ents[1].id, edges) : null;
  const passages = (await searchPassages(question, ents.map(e => e.name))).filter(p => canon === "book" || p.canon === "show");

  const fmt = (e: Edge) => `${name(e.src)} -[${e.type}${e.qualifier ? ` (${e.qualifier})` : ""}]-> ${name(e.dst)}   [source: ${e.evidence}]`;
  const entityBlock = ents.map(n =>
    `- ${n.name} (canon: ${n.canon})${n.died_season ? `; died S${n.died_season}E${n.died_episode} (${n.death_manner ?? "unknown"})` : "; alive at end of show or no death recorded"}${n.aliases?.length ? `; aka ${n.aliases.join(", ")}` : ""}`
  ).join("\n") || "- (no characters in the question matched the graph)";

  const lensPrompt = `You answer questions about Game of Thrones using ONLY the grounded data below. Active lens: ${canon.toUpperCase()} canon.

ENTITIES FOUND IN THE GRAPH:
${entityBlock}

GRAPH FACTS (F#):
${facts.slice(0, 60).map((e, i) => `F${i + 1}. ${fmt(e)}`).join("\n") || "(none)"}

${path ? `GRAPH PATH ${ents[0].name} -> ${ents[1].name}:\n${path.map(fmt).join("\n")}\n` : ""}
WIKI PASSAGES (P#):
${passages.map((p, i) => `P${i + 1}. [${p.title} / ${p.section} / canon: ${p.canon}] ${p.body.slice(0, 1200)}`).join("\n\n") || "(none)"}

ERROR PATTERNS TO CHECK THE QUESTION AGAINST:
${patterns.map(p => `- ${p.id}: ${p.definition} Commits: ${p.commits.join(" | ")}. Near-misses (NOT errors): ${p.near_miss.join(" | ")}`).join("\n")}

RULES:
1. First line: either "⚠️ FALSE PREMISE (<pattern_id>): <one sentence>" or "✅ Premise OK". Only flag when the data above contradicts the question; near-misses are not errors.
2. Then answer in 2-4 sentences. Cite every claim with [F#] or [P#].
3. Parent qualifiers matter: "legal" or "adoptive" is not biological.
4. A character whose death episode precedes an event cannot take part in it.
5. If the active lens is SHOW, anything only "In the books" or with canon: book did not happen on the show.
6. If a named character is not in the entities list and not in the passages, say they are not in the data. Never invent.`;

  const [plain, lens] = await Promise.all([
    generateText({ model: MODEL, prompt: question, maxOutputTokens: 4000, instructions: "Answer the user's Game of Thrones question in 2-4 sentences." }),
    generateText({ model: MODEL, instructions: lensPrompt, prompt: question, maxOutputTokens: 4000 }),
  ]);

  return Response.json({
    plain: plain.text || `(no answer: ${plain.finishReason})`,
    model: MODEL,
    lens: lens.text,
    entities: ents.map(e => e.name),
    path: path?.map(e => ({ src: name(e.src), dst: name(e.dst), type: e.type, qualifier: e.qualifier, evidence: e.evidence })) ?? null,
    facts: facts.slice(0, 60).map((e, i) => ({ id: `F${i + 1}`, text: fmt(e) })),
    passages: passages.map((p, i) => ({ id: `P${i + 1}`, title: p.title, section: p.section, canon: p.canon, url: p.url, body: p.body.slice(0, 300) })),
  });
}
