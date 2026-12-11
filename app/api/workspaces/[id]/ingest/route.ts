import { storeDocument, htmlToText, fetchPage } from "@/lib/server";

export const maxDuration = 300;

/**
 * One endpoint, three kinds of input:
 *  - multipart file (pdf, md, txt, csv, json, html)
 *  - JSON { url }       fetch a web page
 *  - JSON { title, text } pasted text
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const ct = req.headers.get("content-type") ?? "";
    if (ct.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file") as File | null;
      if (!file) return Response.json({ error: "no file" }, { status: 400 });
      const name = (form.get("path") as string) || file.name;
      let text = "";
      if (/\.pdf$/i.test(file.name)) {
        const { extractText, getDocumentProxy } = await import("unpdf");
        const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
        const r = await extractText(pdf, { mergePages: true });
        text = r.text as string;
      } else if (/\.html?$/i.test(file.name)) {
        text = htmlToText(await file.text()).text;
      } else if (/\.json$/i.test(file.name)) {
        const raw = await file.text();
        try {
          const j = JSON.parse(raw);
          const rows = Array.isArray(j) ? j : Object.values(j).find(Array.isArray) ?? [j];
          text = (rows as unknown[]).map(r => (typeof r === "string" ? r : JSON.stringify(r))).join("\n\n");
        } catch { text = raw; }
      } else if (/\.csv$/i.test(file.name)) {
        const lines = (await file.text()).split(/\r?\n/).filter(Boolean);
        const head = lines[0]?.split(",") ?? [];
        text = lines.slice(1).map(l => l.split(",").map((v, i) => `${head[i] ?? "col" + i}: ${v}`).join("; ")).join("\n\n");
      } else {
        text = await file.text();
      }
      const r = await storeDocument(id, name, name.replace(/^.*\//, ""), text);
      return Response.json({ title: name, ...r });
    }
    const body = await req.json();
    if (body.url) {
      const { title, text } = await fetchPage(body.url);
      const r = await storeDocument(id, body.url, title, text);
      return Response.json({ title, ...r });
    }
    if (body.text) {
      const r = await storeDocument(id, "pasted", body.title || "Pasted text", body.text);
      return Response.json({ title: body.title || "Pasted text", ...r });
    }
    return Response.json({ error: "nothing to import" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
