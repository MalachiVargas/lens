export const maxDuration = 300;

/** Run the networkx engine (api/index.py) for this workspace. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await fetch(new URL("/api/py/build", req.url), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace_id: id }),
  });
  const text = await res.text();
  try { return Response.json(JSON.parse(text), { status: res.status }); }
  catch { return Response.json({ error: text.slice(0, 500) }, { status: 502 }); }
}
