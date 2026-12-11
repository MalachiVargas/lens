import { generateText, Output } from "ai";
import { admin, MAP_MODEL } from "@/lib/server";
import { MappingSchema } from "@/lib/mapping";

export const maxDuration = 300;

async function sample(id: string, n = 10) {
  const db = admin();
  const { count } = await db.from("chunks").select("id", { count: "exact", head: true }).eq("workspace_id", id);
  const total = count ?? 0;
  const picks = Array.from({ length: Math.min(n, total) }, (_, i) => Math.floor((i * total) / Math.min(n, total)));
  const rows = await Promise.all(picks.map(o => db.from("chunks").select("content").eq("workspace_id", id).order("id").range(o, o)));
  return rows.map(r => r.data?.[0]?.content ?? "").filter(Boolean);
}

/** POST { rules_text } -> AI mapping (unconfirmed).  POST { suggest: true } -> suggested plain-English rules. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json();
  const db = admin();
  const { data: ws } = await db.from("workspaces").select("name,description").eq("id", id).single();
  const samples = await sample(id);
  const sampleText = samples.map((s, i) => `--- sample ${i + 1} ---\n${s.slice(0, 900)}`).join("\n");

  if (body.suggest) {
    const { text } = await generateText({
      model: MAP_MODEL,
      instructions: "You help a domain expert describe the rules of their domain in plain English, so a knowledge graph can be built. Write 6-8 short bullet rules (one per line, starting with '- '), in simple words a non-technical person would write. Cover: what kinds of things exist, how they relate (including relations that have kinds, e.g. biological vs legal), one rule that lets us infer a new connection from two others, one 'at most N' rule, and 2 rules about common mistakes people make in this domain. No preamble.",
      prompt: `Domain: ${ws?.name}\n${ws?.description}\n\nSamples of the user's data:\n${sampleText}`,
    });
    return Response.json({ rules_text: text.trim() });
  }

  const { output } = await generateText({
    model: MAP_MODEL,
    output: Output.object({ schema: MappingSchema }),
    instructions: `Turn a domain expert's plain-English rules into a graph mapping that networkx can apply.
- Entity and relation types must be things that actually appear in the data samples.
- Every rule the user wrote becomes one rule card. Use kind "infer" when two existing relations chain into a new one (A -first-> B -second-> C gives A -produces-> C). Use "limit" for "at most / only one" rules. Everything else is "check".
- For infer, walk the chain from the subject of the new relation: A -first-> B -second-> C means "A produces C". Check it with a real example from the data before answering (e.g. aunt: Daenerys -SIBLING_OF-> Rhaegar -PARENT_OF-> Jon, so Daenerys AUNT_OR_UNCLE_OF Jon).
- Relations referenced by infer/limit must exist in relation_types (the produced relation does not need to).
- Keep names short. lens_will must be one plain sentence a non-technical investor understands.`,
    prompt: `Domain: ${ws?.name}\n${ws?.description}\n\nUser's rules:\n${body.rules_text}\n\nData samples:\n${sampleText}`,
  });
  await db.from("workspaces").update({ rules_text: body.rules_text, mapping: output, mapping_confirmed: false }).eq("id", id);
  return Response.json(output);
}

/** PUT { mapping } -> user confirmed (possibly edited) mapping. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { mapping } = await req.json();
  const parsed = MappingSchema.safeParse(mapping);
  if (!parsed.success) return Response.json({ error: parsed.error.message }, { status: 400 });
  await admin().from("workspaces").update({ mapping: parsed.data, mapping_confirmed: true }).eq("id", id);
  return Response.json({ ok: true });
}
