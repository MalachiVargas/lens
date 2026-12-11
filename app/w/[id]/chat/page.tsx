"use client";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Steps, ForceGraph2D, colorFor } from "@/components/ui";

type Fact = { id: string; src: string; dst: string; type: string; qualifier: string | null; evidence: string | null; inferred: boolean; rule: string | null };
type Answer = {
  mode: "rag" | "graph"; answer: string; passages: { id: string; title: string; source: string; body: string }[];
  facts: Fact[]; paths: { from: string; to: string; steps: Fact[] }[]; flags: { rule: string; name: string; detail: string }[];
  graph: { nodes: { id: string; name: string; type: string; seed: boolean }[]; links: { source: string; target: string; type: string; inferred: boolean }[] } | null;
  seeds?: string[];
};
type Msg = { q: string; a?: Answer; graphOn: boolean; error?: string };

function MiniGraph({ g }: { g: NonNullable<Answer["graph"]> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(400);
  useEffect(() => { if (ref.current) setW(ref.current.clientWidth); }, []);
  const types = [...new Set(g.nodes.map(n => n.type))];
  return (
    <div ref={ref} className="rounded-lg border border-stone-800 bg-stone-950 overflow-hidden h-64">
      <ForceGraph2D graphData={structuredClone(g)} width={w} height={256} backgroundColor="#0c0a09" cooldownTicks={60}
        linkColor={(l: { inferred?: boolean }) => (l.inferred ? "#38bdf8" : "#57534e")} linkDirectionalArrowLength={3} linkDirectionalArrowRelPos={1}
        linkLabel={(l: { type?: string }) => l.type ?? ""}
        nodeCanvasObject={(n: { x?: number; y?: number; name?: string; type?: string; seed?: boolean }, ctx: CanvasRenderingContext2D) => {
          ctx.beginPath(); ctx.arc(n.x!, n.y!, n.seed ? 4 : 2.5, 0, 2 * Math.PI); ctx.fillStyle = colorFor(n.type ?? "", types); ctx.fill();
          ctx.font = `${n.seed ? "bold 4px" : "3px"} sans-serif`; ctx.fillStyle = n.seed ? "#fde68a" : "#a8a29e"; ctx.textAlign = "center";
          ctx.fillText(n.name ?? "", n.x!, n.y! + (n.seed ? 8 : 6));
        }} />
    </div>
  );
}

export default function ChatPage() {
  const { id } = useParams<{ id: string }>();
  const [ws, setWs] = useState<{ name: string; graph_stats: { nodes: number; edges: number; inferred: number } | null } | null>(null);
  const [graphOn, setGraphOn] = useState(true);
  const [q, setQ] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => { fetch(`/api/workspaces/${id}`).then(r => r.json()).then(setWs); }, [id]);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs]);

  async function ask(question: string, on = graphOn) {
    if (!question.trim()) return;
    setQ(""); setBusy(true);
    const i = msgs.length;
    setMsgs(m => [...m, { q: question, graphOn: on }]);
    try {
      const r = await fetch(`/api/workspaces/${id}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, graph: on }) });
      const a = await r.json();
      setMsgs(m => m.map((x, j) => (j === i ? (r.ok ? { ...x, a } : { ...x, error: a.error ?? "failed" }) : x)));
    } catch (e) { setMsgs(m => m.map((x, j) => (j === i ? { ...x, error: String(e) } : x))); }
    setBusy(false);
  }

  return (
    <>
      <Steps id={id} name={ws?.name} />
      <main className="max-w-4xl mx-auto px-6 py-8 pb-40">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Ask {ws?.name}</h1>
            {ws?.graph_stats && <p className="text-stone-500 text-sm">{ws.graph_stats.nodes} things · {ws.graph_stats.edges} connections · {ws.graph_stats.inferred} inferred</p>}
          </div>
          <button onClick={() => setGraphOn(g => !g)} className={`flex items-center gap-3 rounded-full border px-4 py-2 transition ${graphOn ? "border-amber-500 bg-amber-500/10" : "border-stone-700"}`}>
            <span className={`w-10 h-6 rounded-full relative transition ${graphOn ? "bg-amber-500" : "bg-stone-700"}`}>
              <span className={`absolute top-1 w-4 h-4 rounded-full bg-stone-950 transition-all ${graphOn ? "left-5" : "left-1"}`} />
            </span>
            <span className="text-sm font-semibold">{graphOn ? "Graph ON (networkx + RAG)" : "Graph OFF (plain RAG)"}</span>
          </button>
        </div>

        <div className="space-y-8 mt-8">
          {msgs.map((m, i) => (
            <div key={i}>
              <div className="flex justify-end"><div className="rounded-2xl rounded-br-sm bg-stone-800 px-4 py-2 max-w-[80%]">{m.q}</div></div>
              <div className={`mt-3 rounded-2xl rounded-bl-sm border p-4 ${m.graphOn ? (m.a?.answer.startsWith("⚠️") ? "border-red-500/70" : "border-amber-500/50") : "border-stone-700"}`}>
                <div className="text-xs uppercase tracking-wider mb-2 flex items-center gap-2">
                  <span className={m.graphOn ? "text-amber-400" : "text-stone-400"}>{m.graphOn ? "Lens · graph on" : "Plain RAG · graph off"}</span>
                  {m.a && <button onClick={() => ask(m.q, !m.graphOn)} disabled={busy} className="ml-auto normal-case tracking-normal text-stone-400 hover:text-amber-400">Ask again with graph {m.graphOn ? "off" : "on"} ↺</button>}
                </div>
                {!m.a && !m.error && <div className="text-stone-500 animate-pulse">Thinking…</div>}
                {m.error && <div className="text-red-400">{m.error}</div>}
                {m.a && (
                  <>
                    <p className="whitespace-pre-wrap leading-relaxed">{m.a.answer}</p>
                    {m.a.paths.length > 0 && (
                      <div className="mt-4 space-y-2">
                        {m.a.paths.slice(0, 3).map((p, k) => (
                          <div key={k} className="flex flex-wrap items-center gap-1.5 text-sm">
                            <span className="text-xs text-stone-500 mr-1">path</span>
                            {p.steps.map((s, j) => (
                              <span key={j} className="flex items-center gap-1.5">
                                {j === 0 && <span className="rounded-full border border-amber-500 bg-amber-500/15 px-2 py-0.5">{s.src}</span>}
                                <span className={`text-xs ${s.inferred ? "text-sky-400" : "text-stone-400"}`}>—{s.type}→</span>
                                <span className="rounded-full border border-amber-500 bg-amber-500/15 px-2 py-0.5">{s.dst}</span>
                              </span>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                    {m.a.graph && m.a.graph.nodes.length > 0 && <div className="mt-4"><MiniGraph g={m.a.graph} /></div>}
                    <details className="mt-4 text-sm">
                      <summary className="cursor-pointer text-stone-400">Receipts · {m.a.facts.length} graph facts · {m.a.passages.length} passages</summary>
                      {m.a.facts.length > 0 && (
                        <ul className="mt-3 space-y-1.5 text-xs max-h-60 overflow-auto">
                          {m.a.facts.map(f => (
                            <li key={f.id}><span className="text-amber-400 font-mono">{f.id}</span> <b>{f.src}</b> <span className={f.inferred ? "text-sky-400" : "text-stone-400"}>{f.type}{f.qualifier ? ` (${f.qualifier})` : ""}</span> <b>{f.dst}</b>
                              <span className="text-stone-500"> · {f.inferred ? `inferred by ${f.rule}: ${f.evidence}` : `“${f.evidence}”`}</span></li>
                          ))}
                        </ul>
                      )}
                      <ul className="mt-3 space-y-2 max-h-72 overflow-auto">
                        {m.a.passages.map(p => (
                          <li key={p.id} className="text-xs"><span className="text-amber-400 font-mono">{p.id}</span>{" "}
                            {/^https?:/.test(p.source) ? <a href={p.source} target="_blank" className="underline text-stone-300">{p.title}</a> : <span className="text-stone-300">{p.title}</span>}
                            <p className="text-stone-500 mt-0.5">{p.body.slice(0, 280)}…</p></li>
                        ))}
                      </ul>
                    </details>
                  </>
                )}
              </div>
            </div>
          ))}
          {!msgs.length && <p className="text-stone-500 text-center mt-16">Ask anything about your data. Try a question with a wrong assumption, then flip the graph off and ask again.</p>}
          <div ref={bottom} />
        </div>
      </main>
      <div className="fixed bottom-0 inset-x-0 bg-gradient-to-t from-stone-950 via-stone-950 to-transparent pt-8 pb-6">
        <div className="max-w-4xl mx-auto px-6 flex gap-2">
          <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Enter" && !busy && ask(q)} placeholder="Ask a question…"
            className="flex-1 rounded-xl bg-stone-900 border border-stone-700 px-4 py-3 outline-none focus:border-amber-500" />
          <button onClick={() => ask(q)} disabled={busy || !q.trim()} className="rounded-xl bg-amber-500 text-stone-950 font-semibold px-6 disabled:opacity-40">Ask</button>
        </div>
      </div>
    </>
  );
}
