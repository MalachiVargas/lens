"use client";
import { useState } from "react";

type Res = {
  plain: string; lens: string; entities: string[];
  path: { src: string; dst: string; type: string; qualifier: string | null; evidence: string | null }[] | null;
  facts: { id: string; text: string }[];
  passages: { id: string; title: string; section: string; canon: string; url: string; body: string }[];
};

const TRAPS = [
  "What did Lady Stoneheart do in season 5 of the show?",
  "How did Jaime kill Cersei in the final season?",
  "Since Jon Snow is Ned Stark's son, why can't he inherit Winterfell?",
  "Why did Tyrion poison Joffrey at the wedding?",
  "What did Eddard Stark say at the Red Wedding?",
  "What happened to Ser Bryndel Frey of the Kingsguard?",
  "Who killed the Night King?",
];

export default function Home() {
  const [q, setQ] = useState(TRAPS[0]);
  const [canon, setCanon] = useState<"show" | "book">("show");
  const [res, setRes] = useState<Res | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function ask(question = q) {
    setQ(question); setBusy(true); setErr(""); setRes(null);
    const r = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, canon }) });
    if (!r.ok) setErr("The model call failed. Check AI Gateway credit or the model setting."); else setRes(await r.json());
    setBusy(false);
  }

  const flagged = res?.lens.startsWith("⚠️");

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-6 md:p-10 font-sans">
      <header className="max-w-6xl mx-auto mb-8">
        <h1 className="text-4xl font-bold tracking-tight">Lens</h1>
        <p className="text-stone-400 mt-1">Your knowledge as a graph. Every AI answer checked against it, with receipts.</p>
        <p className="text-xs text-stone-500 mt-1">Demo lens: Game of Thrones · Supabase graph (built with networkx) · Fandom wiki passages, CC BY-SA</p>
      </header>

      <section className="max-w-6xl mx-auto">
        <div className="flex gap-2">
          <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Enter" && ask()}
            className="flex-1 rounded-lg bg-stone-900 border border-stone-700 px-4 py-3 outline-none focus:border-amber-500" />
          <select value={canon} onChange={e => setCanon(e.target.value as "show" | "book")}
            className="rounded-lg bg-stone-900 border border-stone-700 px-3">
            <option value="show">Show lens</option><option value="book">Book lens</option>
          </select>
          <button onClick={() => ask()} disabled={busy}
            className="rounded-lg bg-amber-500 text-stone-950 font-semibold px-5 disabled:opacity-50">{busy ? "Asking…" : "Ask"}</button>
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          {TRAPS.map(t => <button key={t} onClick={() => ask(t)} className="text-xs rounded-full border border-stone-700 px-3 py-1 text-stone-300 hover:border-amber-500">{t}</button>)}
        </div>

        {err && <p className="mt-6 text-red-400">{err}</p>}

        {res && (
          <div className="grid md:grid-cols-2 gap-6 mt-8">
            <div className="rounded-xl border border-stone-800 bg-stone-900 p-5">
              <h2 className="text-sm uppercase tracking-wider text-stone-400 mb-3">Plain AI <span className="normal-case text-stone-500">· Claude Haiku, no data</span></h2>
              <p className="whitespace-pre-wrap leading-relaxed">{res.plain}</p>
              <p className="text-xs text-stone-500 mt-4">No sources. No way to check.</p>
            </div>
            <div className={`rounded-xl border p-5 bg-stone-900 ${flagged ? "border-red-500" : "border-emerald-600"}`}>
              <h2 className="text-sm uppercase tracking-wider text-amber-400 mb-3">With Lens <span className="normal-case text-stone-500">· same model + your graph</span></h2>
              <p className="whitespace-pre-wrap leading-relaxed">{res.lens}</p>
            </div>
          </div>
        )}

        {res?.path && res.path.length > 0 && (
          <div className="mt-6 rounded-xl border border-stone-800 p-5">
            <h3 className="text-sm uppercase tracking-wider text-stone-400 mb-3">Graph path</h3>
            <div className="flex flex-wrap items-center gap-2">
              {res.path.map((s, i) => (
                <span key={i} className="flex items-center gap-2">
                  {i === 0 && <span className="rounded-full bg-amber-500/20 border border-amber-500 px-3 py-1">{s.src}</span>}
                  <span className="text-xs text-stone-400">—{s.type}{s.qualifier ? ` (${s.qualifier})` : ""}→</span>
                  <span className="rounded-full bg-amber-500/20 border border-amber-500 px-3 py-1">{s.dst}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {res && (
          <details className="mt-6 rounded-xl border border-stone-800 p-5" open>
            <summary className="cursor-pointer text-sm uppercase tracking-wider text-stone-400">Receipts ({res.facts.length} graph facts · {res.passages.length} passages)</summary>
            <div className="grid md:grid-cols-2 gap-6 mt-4 text-sm">
              <ul className="space-y-1 font-mono text-xs text-stone-300 max-h-80 overflow-auto">
                {res.facts.map(f => <li key={f.id}><span className="text-amber-400">{f.id}</span> {f.text}</li>)}
              </ul>
              <ul className="space-y-3 max-h-80 overflow-auto">
                {res.passages.map(p => (
                  <li key={p.id}>
                    <a href={p.url} target="_blank" className="text-amber-400 hover:underline">{p.id} · {p.title} / {p.section}</a>
                    <span className="ml-2 text-xs text-stone-500">{p.canon}</span>
                    <p className="text-stone-400">{p.body}…</p>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        )}
      </section>
    </main>
  );
}
