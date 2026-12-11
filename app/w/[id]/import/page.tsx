"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Btn, Card, GhostBtn, Steps } from "@/components/ui";

type Job = { label: string; status: "queued" | "working" | "done" | "error"; chunks?: number; error?: string; run: () => Promise<Response> };
type WS = { name: string; description: string; documents: { id: number; title: string; source: string; chars: number }[]; counts: { chunks: number } };

const OK_EXT = /\.(pdf|md|markdown|txt|csv|json|html?|xml|rst|tex|log)$/i;

// Walk dropped folders (Chrome/Safari/Firefox all support webkitGetAsEntry).
async function walk(entry: FileSystemEntry, path = ""): Promise<{ file: File; path: string }[]> {
  if (entry.isFile) return new Promise(res => (entry as FileSystemFileEntry).file(f => res([{ file: f, path: path + f.name }]), () => res([])));
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>(res => reader.readEntries(res, () => res([])));
    if (!batch.length) break;
    all.push(...batch);
  }
  return (await Promise.all(all.map(e => walk(e, path + entry.name + "/")))).flat();
}

export default function ImportPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [ws, setWs] = useState<WS | null>(null);
  const jobsRef = useRef<Job[]>([]);
  const [, setTick] = useState(0);
  const jobs = jobsRef.current;
  const rerender = () => setTick(t => t + 1);
  const [urls, setUrls] = useState("");
  const [crawl, setCrawl] = useState("");
  const [crawlMax, setCrawlMax] = useState(40);
  const [paste, setPaste] = useState("");
  const [drag, setDrag] = useState(false);
  const running = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => fetch(`/api/workspaces/${id}`).then(r => r.json()).then(setWs), [id]);
  useEffect(() => { refresh(); }, [refresh]);

  const enqueue = (js: Omit<Job, "status">[]) => {
    jobsRef.current = [...jobsRef.current, ...js.map(j => ({ ...j, status: "queued" as const }))];
    rerender();
    pump();
  };

  // Worker pool: 4 imports at a time, queue lives in a ref so workers see new jobs immediately.
  const pump = () => {
    if (running.current) return;
    running.current = true;
    const worker = async () => {
      for (;;) {
        const job = jobsRef.current.find(j => j.status === "queued");
        if (!job) return;
        job.status = "working"; rerender();
        try {
          const r = await job.run();
          const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
          job.status = r.ok ? "done" : "error"; job.chunks = j.chunks; job.error = j.error;
        } catch (e) { job.status = "error"; job.error = String(e); }
        rerender();
      }
    };
    Promise.all([worker(), worker(), worker(), worker()]).then(() => { running.current = false; refresh(); rerender(); });
  };

  const addFiles = (files: { file: File; path: string }[]) => {
    const ok = files.filter(f => OK_EXT.test(f.file.name) && f.file.size < 4_400_000);
    enqueue(ok.map(({ file, path }) => ({
      label: path,
      run: () => { const fd = new FormData(); fd.append("file", file); fd.append("path", path); return fetch(`/api/workspaces/${id}/ingest`, { method: "POST", body: fd }); },
    })));
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault(); setDrag(false);
    const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry()).filter(Boolean) as FileSystemEntry[];
    addFiles((await Promise.all(entries.map(en => walk(en)))).flat());
  };

  const addUrls = (list: string[]) => enqueue(list.map(u => ({
    label: u, run: () => fetch(`/api/workspaces/${id}/ingest`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: u }) }),
  })));

  async function startCrawl() {
    const r = await fetch(`/api/workspaces/${id}/crawl`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: crawl.trim(), max: crawlMax }) });
    const j = await r.json();
    if (j.urls) addUrls(j.urls);
  }

  const done = jobs.filter(j => j.status === "done").length;
  const total = jobs.length;
  const busy = jobs.some(j => j.status === "queued" || j.status === "working");

  return (
    <>
      <Steps id={id} name={ws?.name} />
      <main className="max-w-6xl mx-auto px-6 py-8">
        <h1 className="text-3xl font-bold">Import your knowledge</h1>
        <p className="text-stone-400 mt-1">Bring as much as you have. Every document is split into passages and embedded into pgvector for search.</p>

        <div className="grid lg:grid-cols-2 gap-5 mt-6">
          <div
            onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
            className={`rounded-xl border-2 border-dashed p-8 grid place-items-center text-center transition ${drag ? "border-amber-400 bg-amber-500/10" : "border-stone-700 bg-stone-900/40"}`}>
            <div>
              <div className="text-4xl">📂</div>
              <div className="font-semibold mt-2">Drop files or whole folders here</div>
              <div className="text-sm text-stone-400 mt-1">PDF · Markdown · TXT · CSV · JSON · HTML. Hundreds at once is fine.</div>
              <div className="flex gap-2 justify-center mt-4">
                <GhostBtn onClick={() => fileInput.current?.click()}>Choose files</GhostBtn>
                <GhostBtn onClick={() => dirInput.current?.click()}>Choose a folder</GhostBtn>
              </div>
              <input ref={fileInput} type="file" multiple hidden onChange={e => addFiles([...(e.target.files ?? [])].map(f => ({ file: f, path: f.name })))} />
              <input ref={dirInput} type="file" multiple hidden {...{ webkitdirectory: "" }} onChange={e => addFiles([...(e.target.files ?? [])].map(f => ({ file: f, path: f.webkitRelativePath || f.name })))} />
            </div>
          </div>

          <div className="space-y-5">
            <Card>
              <div className="font-semibold">🕸️ Crawl a website</div>
              <p className="text-sm text-stone-400">Give one page. Lens follows its links on the same site and imports them all.</p>
              <div className="flex gap-2 mt-3">
                <input value={crawl} onChange={e => setCrawl(e.target.value)} placeholder="https://gameofthrones.fandom.com/wiki/Jon_Snow"
                  className="flex-1 rounded-lg bg-stone-950 border border-stone-700 px-3 py-2 text-sm outline-none focus:border-amber-500" />
                <select value={crawlMax} onChange={e => setCrawlMax(+e.target.value)} className="rounded-lg bg-stone-950 border border-stone-700 px-2 text-sm">
                  {[10, 25, 40, 75, 150].map(n => <option key={n} value={n}>{n} pages</option>)}
                </select>
                <Btn onClick={startCrawl} disabled={!crawl.trim()}>Crawl</Btn>
              </div>
            </Card>
            <Card>
              <div className="font-semibold">🔗 Paste links</div>
              <textarea value={urls} onChange={e => setUrls(e.target.value)} rows={3} placeholder="One URL per line"
                className="w-full mt-2 rounded-lg bg-stone-950 border border-stone-700 px-3 py-2 text-sm outline-none focus:border-amber-500" />
              <GhostBtn className="mt-2" disabled={!urls.trim()} onClick={() => { addUrls(urls.split(/\s+/).filter(u => /^https?:\/\//.test(u))); setUrls(""); }}>Import links</GhostBtn>
            </Card>
            <Card>
              <div className="font-semibold">📝 Paste text</div>
              <textarea value={paste} onChange={e => setPaste(e.target.value)} rows={3} placeholder="Notes, transcripts, anything"
                className="w-full mt-2 rounded-lg bg-stone-950 border border-stone-700 px-3 py-2 text-sm outline-none focus:border-amber-500" />
              <GhostBtn className="mt-2" disabled={!paste.trim()} onClick={() => {
                const text = paste; setPaste("");
                enqueue([{ label: "Pasted text", run: () => fetch(`/api/workspaces/${id}/ingest`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: text.slice(0, 50), text }) }) }]);
              }}>Import text</GhostBtn>
            </Card>
          </div>
        </div>

        {total > 0 && (
          <Card className="mt-6">
            <div className="flex justify-between text-sm">
              <span>{busy ? "Importing…" : "Import finished"} {done}/{total}</span>
              <span className="text-stone-400">{jobs.reduce((s, j) => s + (j.chunks ?? 0), 0)} passages embedded</span>
            </div>
            <div className="h-2 bg-stone-800 rounded mt-2 overflow-hidden"><div className="h-full bg-amber-500 transition-all" style={{ width: `${(100 * done) / total}%` }} /></div>
            <ul className="mt-3 max-h-48 overflow-auto text-xs font-mono space-y-0.5">
              {jobs.slice().reverse().map((j, i) => (
                <li key={i} className="flex gap-2"><span>{{ queued: "·", working: "⏳", done: "✅", error: "❌" }[j.status]}</span><span className="truncate">{j.label}</span>
                  {j.chunks != null && <span className="text-stone-500">{j.chunks} passages</span>}{j.error && <span className="text-red-400 truncate">{j.error}</span>}</li>
              ))}
            </ul>
          </Card>
        )}

        <div className="flex items-center justify-between mt-8">
          <div className="text-stone-400 text-sm">
            In this domain: <b className="text-stone-100">{ws?.documents.length ?? 0}</b> documents · <b className="text-stone-100">{ws?.counts.chunks ?? 0}</b> searchable passages
          </div>
          <Btn disabled={!ws?.counts.chunks || busy} onClick={() => router.push(`/w/${id}/graph`)}>Next: write the rules →</Btn>
        </div>
        {!!ws?.documents.length && (
          <details className="mt-4 text-sm text-stone-400"><summary className="cursor-pointer">Documents</summary>
            <ul className="mt-2 space-y-0.5 max-h-64 overflow-auto">{ws.documents.map(d => <li key={d.id} className="truncate">{d.title} <span className="text-stone-600">· {Math.round(d.chars / 1000)}k chars</span></li>)}</ul>
          </details>
        )}
      </main>
    </>
  );
}
