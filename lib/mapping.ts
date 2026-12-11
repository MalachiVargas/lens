import { z } from "zod";

/** The user-confirmed mapping: plain-English rules turned into a graph schema networkx can apply. */
export const MappingSchema = z.object({
  entity_types: z.array(z.object({
    name: z.string().describe("Singular PascalCase, e.g. Character, Drug, Service"),
    description: z.string(),
  })).describe("3-8 kinds of things in this domain"),
  relation_types: z.array(z.object({
    name: z.string().describe("UPPER_SNAKE_CASE verb, e.g. PARENT_OF, TREATS, DEPENDS_ON"),
    from: z.string().describe("entity type name"),
    to: z.string().describe("entity type name"),
    description: z.string(),
    qualifiers: z.array(z.string()).describe("optional allowed qualifier values, e.g. biological, legal. Empty if none"),
    symmetric: z.boolean().describe("true if A-REL->B implies B-REL->A (e.g. SIBLING_OF)"),
  })).describe("4-12 relationships"),
  rules: z.array(z.object({
    id: z.string().describe("short snake_case id"),
    you_said: z.string().describe("the user's sentence this rule comes from, quoted or paraphrased"),
    lens_will: z.string().describe("one plain-English sentence: what Lens will do with this rule"),
    kind: z.enum(["infer", "limit", "check"]).describe(
      "infer = derive new edges from a 2-step chain; limit = at most N edges of a type per entity; check = anything else, used to fact-check answers"),
    infer: z.object({
      first: z.string().describe("relation type of step 1 (A -first-> B). Direction matters: A is the subject of the NEW relation."),
      second: z.string().describe("relation type of step 2 (B -second-> C)"),
      produces: z.string().describe("new relation type A -produces-> C, UPPER_SNAKE_CASE. Example: aunt/uncle = first SIBLING_OF (aunt -> parent), second PARENT_OF (parent -> child), produces AUNT_OR_UNCLE_OF (aunt -> child). Example: grandparent = first PARENT_OF, second PARENT_OF."),
    }).nullable().describe("only for kind=infer"),
    limit: z.object({
      relation: z.string(),
      direction: z.enum(["incoming", "outgoing"]),
      qualifier: z.string().nullable(),
      max: z.number().int(),
    }).nullable().describe("only for kind=limit"),
  })),
});
export type Mapping = z.infer<typeof MappingSchema>;

/** Human-readable networkx translation of each rule, shown on the mapping page. */
export function networkxFor(r: Mapping["rules"][number]): string {
  if (r.kind === "infer" && r.infer)
    return `for a, b in edges("${r.infer.first}"):\n  for c in G.successors(b, "${r.infer.second}"):\n    G.add_edge(a, c, type="${r.infer.produces}", inferred=True)`;
  if (r.kind === "limit" && r.limit)
    return `for n in G.nodes:\n  k = count(${r.limit.direction}_edges(n, "${r.limit.relation}"${r.limit.qualifier ? `, qualifier="${r.limit.qualifier}"` : ""}))\n  if k > ${r.limit.max}: flag(n)`;
  return `# checked against the graph neighbourhood\n# of every answer before it is shown`;
}
