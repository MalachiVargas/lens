import "server-only";
import { createClient } from "@supabase/supabase-js";
import { embedMany } from "ai";

export const admin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

export const CHAT_MODEL = process.env.LENS_MODEL ?? "anthropic/claude-haiku-5.5";
export const MAP_MODEL = process.env.LENS_MAP_MODEL ?? "anthropic/claude-sonnet-5.5";
export const EMBED_MODEL = "openai/text-embedding-3-small";

/** Split text into ~1200-char chunks on paragraph boundaries, with a little overlap. */
export function chunkText(text: string, size = 1200, overlap = 150): string[] {
  const paras = text.replace(/\r/g, "").split(/\n\s*\n/).map(p => p.replace(/[ \t]+/g, " ").trim()).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const p of paras) {
    if (p.length > size) {
      if (cur) { out.push(cur); cur = ""; }
      for (let i = 0; i < p.length; i += size - overlap) out.push(p.slice(i, i + size));
      continue;
    }
    if ((cur + "\n\n" + p).length > size && cur) { out.push(cur); cur = cur.slice(-overlap) + "\n\n" + p; }
    else cur = cur ? cur + "\n\n" + p : p;
  }
  if (cur.trim()) out.push(cur);
  return out.filter(c => c.trim().length > 40);
}

/** Store one document: chunk, embed (batched), insert into pgvector. */
export async function storeDocument(ws: string, source: string, title: string, text: string) {
  const db = admin();
  const chunks = chunkText(text);
  if (!chunks.length) return { chunks: 0 };
  const { data: doc, error } = await db.from("documents").insert({ workspace_id: ws, source, title, chars: text.length }).select("id").single();
  if (error) throw error;
  for (let i = 0; i < chunks.length; i += 96) {
    const batch = chunks.slice(i, i + 96);
    const { embeddings } = await embedMany({ model: EMBED_MODEL, values: batch });
    const rows = batch.map((content, j) => ({ workspace_id: ws, document_id: doc.id, ord: i + j, content, embedding: embeddings[j] as unknown as string }));
    const ins = await db.from("chunks").insert(rows);
    if (ins.error) throw ins.error;
  }
  return { chunks: chunks.length };
}

/** Pull readable text out of an HTML page (prefers the main article container). */
export function htmlToText(html: string) {
  const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").trim();
  let body = html.replace(/<(script|style|noscript|svg|nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, " ");
  const candidates = [/<div[^>]+class="[^"]*mw-parser-output[^"]*"[^>]*>([\s\S]*)/i, /<article[^>]*>([\s\S]*?)<\/article>/i, /<main[^>]*>([\s\S]*?)<\/main>/i];
  for (const re of candidates) { const m = re.exec(body); if (m && m[1].length > 500) { body = m[1]; break; } }
  body = body
    .replace(/<\/(p|div|h[1-6]|li|tr|section|br)>/gi, "\n\n").replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#\d+;/g, " ")
    .replace(/\[\d+\]/g, "").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*(\n\s*)+/g, "\n\n");
  return { title: title.replace(/\s*\|.*$/, "") || "Untitled", text: body.trim() };
}

export function normKey(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const UA = { "user-agent": "LensImporter/0.1 (hackathon demo)" };

/** MediaWiki sites (Fandom, Wikipedia, ...) block page scraping but offer an API. Detect /wiki/Title URLs. */
function wikiInfo(url: string) {
  const u = new URL(url);
  const m = /^\/wiki\/(.+)$/.exec(u.pathname);
  if (!m) return null;
  const api = u.hostname.endsWith("wikipedia.org") || u.hostname.endsWith("wikimedia.org") ? `${u.origin}/w/api.php` : `${u.origin}/api.php`;
  return { api, title: decodeURIComponent(m[1]) };
}

/** Fetch a page as readable text, using the MediaWiki API when the site is a wiki. */
export async function fetchPage(url: string): Promise<{ title: string; text: string }> {
  const w = wikiInfo(url);
  if (w) {
    const r = await fetch(`${w.api}?action=parse&page=${encodeURIComponent(w.title)}&prop=text&format=json&redirects=1&disableeditsection=1`, { headers: UA });
    if (r.ok) {
      const j = await r.json();
      if (j.parse?.text) {
        const html = (j.parse.text["*"] as string)
          .replace(/<table[\s\S]*?<\/table>/gi, (t) => (t.length > 20000 ? " " : t)) // drop huge navboxes
          .replace(/<aside/gi, "<div").replace(/<\/aside>/gi, "</div>")                 // keep infoboxes (key facts)
          .replace(/<h3 class="pi-data-label[^"]*"[^>]*>([\s\S]*?)<\/h3>/gi, "\n$1: ");
        return { title: j.parse.title, text: htmlToText(`<div class="mw-parser-output">${html}</div>`).text };
      }
    }
  }
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`fetch ${r.status}`);
  return htmlToText(await r.text());
}

/** Links to crawl from a start page: wiki article links via the API, else same-section links in the HTML. */
export async function discoverLinks(url: string, max: number): Promise<string[]> {
  const start = new URL(url);
  const w = wikiInfo(url);
  if (w) {
    const r = await fetch(`${w.api}?action=parse&page=${encodeURIComponent(w.title)}&prop=links&format=json&redirects=1`, { headers: UA });
    if (r.ok) {
      const j = await r.json();
      const links = ((j.parse?.links ?? []) as { ns: number; exists?: string; "*": string }[])
        .filter(l => l.ns === 0 && "exists" in l).map(l => `${start.origin}/wiki/${encodeURIComponent(l["*"].replace(/ /g, "_"))}`);
      return [url, ...links.filter(l => l !== url)].slice(0, max);
    }
  }
  const r = await fetch(start, { headers: UA });
  if (!r.ok) throw new Error(`fetch ${r.status}`);
  const html = await r.text();
  const prefix = start.pathname.split("/").slice(0, 2).join("/") + "/";
  const out = new Set<string>([start.origin + start.pathname]);
  for (const m of html.matchAll(/href="([^"#]+)"/g)) {
    try {
      const u = new URL(m[1].replace(/&amp;/g, "&"), start);
      if (u.origin !== start.origin || !u.pathname.startsWith(prefix) || u.search) continue;
      if (/\.(png|jpe?g|gif|svg|css|js|pdf|zip)$/i.test(u.pathname)) continue;
      out.add(u.origin + u.pathname);
      if (out.size >= max) break;
    } catch { /* bad link */ }
  }
  return [...out];
}
