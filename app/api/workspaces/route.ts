import { admin } from "@/lib/server";

export async function GET() {
  const db = admin();
  const { data } = await db.from("workspaces").select("id,name,description,mapping_confirmed,graph_stats,created_at").order("created_at", { ascending: false });
  return Response.json(data ?? []);
}

export async function POST(req: Request) {
  const { name, description = "" } = await req.json();
  if (!name?.trim()) return Response.json({ error: "name required" }, { status: 400 });
  const { data, error } = await admin().from("workspaces").insert({ name: name.trim(), description }).select("id").single();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}
