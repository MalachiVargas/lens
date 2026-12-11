"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Btn, Card, GhostBtn, Steps, ForceGraph2D, colorFor } from "@/components/ui";
import { networkxFor, type Mapping } from "@/lib/mapping";

type Stats = {
  nodes: number; edges: number; inferred: number; components: number; largest_component: number;
  most_connected: { name: string; degree: number }[]; rules: { rule: string; kind: string; result: string }[];
  violations: { rule: string; name: string; count: number; max: number; detail: string }[];
};
type WS = { name: string; description: string; rules_text: string; mapping: Mapping | null; mapping_confirmed: boolean; graph_stats: Stats | null;
  counts: { chunks: number; unextracted: number; nodes: number; edges: number } };
type G = { nodes: { id: string; name: string; type: string }[]; links: { source: string; target: string; type: string; inferred: boolean }[] };

const KIND = {
  infer: { icon: "🔗", label: "Connects the dots", cls: "border-sky-500/60" },
  limit: { icon: "🚧", label: "Sets a limit", cls: "border-rose-500/60" },
  check: { icon: "🔍", label: "Fact-checks answers", cls: "border-emerald-500/60" },
} as const;

export default function GraphPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [ws, setWs] = useState<WS | null>(null);
  const [rules, setRules] = useState("");
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [phase, setPhase] = useState<"idle" | "suggesting" | "mapping" | "extracting" | "building">("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0, nodes: 0, edges: 0, rejected: 0 });
  const [graph, setGraph] = useState<G | null>(null);
  const [err, setErr] = useState("");
  const stop = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(800);

  const refresh = useCallback(async () => {
    const d: WS = await fetch(`/api/workspaces/${id}`).then(r => r.json());
    setWs(d);
    setRules(r => r || d.rules_text || "");
    setMapping(m => m ?? d.mapping);
    if (d.graph_stats) setGraph(await fetch(`/api/workspaces/${id}/graph`).then(r => r.json()));
  }, [id]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { const o = new ResizeObserver(e => setW(e[0].contentRect.width)); if (boxRef.current) o.observe(boxRef.current); return () => o.disconnect(); }, [graph, mapping]);

  const post = (path: string, body: unknown, method = "POST") =>
    fetch(`/api/workspaces/${id}/${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async r => {
      const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`); return j;
    });

  async function suggest() {
    setPhase("suggesting"); setErr("");
    try { setRules((await post("mapping", { suggest: true })).rules_text); } catch (e) { setErr(String(e)); }
    setPhase("idle");
  }
  async function makeMap() {
    setPhase("mapping"); setErr("");
    try { setMapping(await post("mapping", { rules_text: rules })); } catch (e) { setErr(String(e)); }
    setPhase("idle");
  }
  async function confirmAndBuild() {
    if (!mapping) return;
    setErr(""); stop.current = false;
    try {
      await post("mapping", { mapping }, "PUT");
      setPhase("extracting");
      const info: WS = await fetch(`/api/workspaces/${id}`).then(r => r.json());
      const total = info.counts.unextracted;
      let p = { done: 0, total, nodes: 0, edges: 0, rejected: 0 };
      setProgress(p);
      while (!stop.current) {
        const r = await post("extract", { batch: 16 });
        p = { done: p.done + r.processed, total, nodes: p.nodes + (r.nodesAdded ?? 0), edges: p.edges + (r.edgesAdded ?? 0), rejected: p.rejected + (r.rejected ?? 0) };
        setProgress(p);
        if (!r.remaining || !r.processed) break;
      }
      setPhase("building");
      await post("build", {});
      await refresh();
    } catch (e) { setErr(String(e)); }
    setPhase("idle");
  }

  const update = (fn: (m: Mapping) => Mapping) => setMapping(m => (m ? fn(structuredClone(m)) : m));
  const types = mapping?.entity_types.map(e => e.name) ?? [];

  const schemaGraph = useMemo(() => mapping && {
    nodes: mapping.entity_types.map(e => ({ id: e.name, name: e.name })),
    links: [
      ...mapping.relation_types.filter(r => types.includes(r.from) && types.includes(r.to)).map(r => ({ source: r.from, target: r.to, type: r.name, inferred: false })),
      ...mapping.rules.filter(r => r.kind === "infer" && r.infer).flatMap(r => {
        const a = mapping.relation_types.find(x => x.name === r.infer!.first), b = mapping.relation_types.find(x => x.name === r.infer!.second);
        return a && b && types.includes(a.from) && types.includes(b.to) ? [{ source: a.from, target: b.to, type: r.infer!.produces, inferred: true }] : [];
      }),
    ],
  }, [mapping, types]);

  const busy = phase !== "idle";

  return (
    <>
      <Steps id={id} name={ws?.name} />
      <main className="max-w-6xl mx-auto px-6 py-8">
        <h1 className="text-3xl font-bold">Teach Lens the rules</h1>
        <p className="text-stone-400 mt-1">Write how your domain works, the way you would explain it to a new hire. Lens turns it into a map you can check.</p>

        <Card className="mt-6">
          <div className="flex items-center justify-between">
            <div className="font-semibold">Your rules, in plain English</div>
            <GhostBtn onClick={suggest} disabled={busy} className="text-sm py-1.5">{phase === "suggesting" ? "Reading your data…" : "✨ Suggest rules from my data"}</GhostBtn>
          </div>
          <textarea value={rules} onChange={e => setRules(e.target.value)} rows={7}
            placeholder={"- Characters belong to houses.\n- A character can be the parent of another: biological, legal or adoptive.\n- The sibling of your parent is your aunt or uncle.\n- Nobody has more than one biological father.\n- A character who has died cannot appear in later events."}
            className="w-full mt-3 rounded-lg bg-stone-950 border border-stone-700 px-4 py-3 font-mono text-sm outline-none focus:border-amber-500" />
          <div className="flex justify-end mt-3"><Btn onClick={makeMap} disabled={!rules.trim() || busy}>{phase === "mapping" ? "Mapping…" : mapping ? "Re-map rules" : "Turn into a map →"}</Btn></div>
        </Card>

        {err && <p className="mt-4 text-red-400 text-sm">{err}</p>}

        {mapping && schemaGraph && (
          <>
            <h2 className="text-xl font-semibold mt-10">Here is what Lens understood</h2>
            <p className="text-stone-400 text-sm">Remove anything that is wrong, then confirm. Dashed arrows are connections Lens will work out by itself.</p>
            <div className="grid lg:grid-cols-[3fr_2fr] gap-5 mt-4">
              <div ref={boxRef} className="rounded-xl border border-stone-800 bg-stone-950 overflow-hidden h-[420px]">
                <ForceGraph2D graphData={structuredClone(schemaGraph)} width={w} height={420} backgroundColor="#0c0a09" cooldownTicks={80}
                  linkCurvature={0.15} linkDirectionalArrowLength={6} linkDirectionalArrowRelPos={0.9}
                  linkColor={(l: { inferred?: boolean }) => (l.inferred ? "#38bdf8" : "#78716c")}
                  linkLineDash={(l: { inferred?: boolean }) => (l.inferred ? [4, 3] : null)}
                  nodeCanvasObject={(n: { x?: number; y?: number; id?: string | number }, ctx: CanvasRenderingContext2D) => {
                    const label = String(n.id); ctx.font = "bold 5px sans-serif";
                    const tw = ctx.measureText(label).width + 8;
                    ctx.fillStyle = colorFor(label, types); ctx.beginPath(); ctx.roundRect(n.x! - tw / 2, n.y! - 5, tw, 10, 4); ctx.fill();
                    ctx.fillStyle = "#0c0a09"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(label, n.x!, n.y!);
                  }}
                  linkCanvasObjectMode={() => "after"}
                  linkCanvasObject={(l: { source: { x?: number; y?: number } | string; target: { x?: number; y?: number } | string; type?: string; inferred?: boolean }, ctx: CanvasRenderingContext2D) => {
                    const s = l.source as { x: number; y: number }, t = l.target as { x: number; y: number };
                    if (typeof s !== "object" || typeof t !== "object") return;
                    ctx.font = "3px sans-serif"; ctx.fillStyle = l.inferred ? "#7dd3fc" : "#a8a29e"; ctx.textAlign = "center";
                    ctx.fillText(l.type ?? "", (s.x + t.x) / 2, (s.y + t.y) / 2 - 2);
                  }} />
              </div>
              <div className="space-y-4 max-h-[420px] overflow-auto pr-1">
                <div>
                  <div className="text-xs uppercase tracking-wider text-stone-500 mb-2">Things ({mapping.entity_types.length})</div>
                  <div className="flex flex-wrap gap-2">
                    {mapping.entity_types.map(e => (
                      <span key={e.name} title={e.description} className="rounded-full px-3 py-1 text-sm text-stone-950 font-medium flex items-center gap-1" style={{ background: colorFor(e.name, types) }}>
                        {e.name}<button className="opacity-60 hover:opacity-100" onClick={() => update(m => ({ ...m, entity_types: m.entity_types.filter(x => x.name !== e.name) }))}>×</button>
                      </span>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wider text-stone-500 mb-2">Connections ({mapping.relation_types.length})</div>
                  <ul className="space-y-1 text-sm">
                    {mapping.relation_types.map(r => (
                      <li key={r.name} className="flex gap-2 items-start">
                        <span className="font-mono text-amber-300 whitespace-nowrap">{r.from} → <b>{r.name}</b> → {r.to}</span>
                        <span className="text-stone-500 text-xs">{r.qualifiers.length ? `(${r.qualifiers.join(" / ")})` : ""}{r.symmetric ? " ↔" : ""}</span>
                        <button className="ml-auto text-stone-500 hover:text-red-400" onClick={() => update(m => ({ ...m, relation_types: m.relation_types.filter(x => x.name !== r.name) }))}>×</button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="text-xs uppercase tracking-wider text-stone-500 mt-8 mb-3">Rules ({mapping.rules.length}) → networkx</div>
            <div className="grid md:grid-cols-2 gap-4">
              {mapping.rules.map(r => (
                <div key={r.id} className={`rounded-xl border-l-4 border border-stone-800 bg-stone-900/60 p-4 ${KIND[r.kind].cls}`}>
                  <div className="flex items-center gap-2 text-xs text-stone-400">
                    <span>{KIND[r.kind].icon} {KIND[r.kind].label}</span><span className="font-mono text-stone-600">{r.id}</span>
                    <button className="ml-auto hover:text-red-400" onClick={() => update(m => ({ ...m, rules: m.rules.filter(x => x.id !== r.id) }))}>remove</button>
                  </div>
                  <div className="mt-2 text-sm"><span className="text-stone-500">You said:</span> “{r.you_said}”</div>
                  <div className="mt-1 text-sm"><span className="text-stone-500">Lens will:</span> <span className="text-stone-100">{r.lens_will}</span></div>
                  <pre className="mt-3 text-[11px] leading-snug bg-stone-950 rounded p-2 text-emerald-300/90 overflow-auto">{networkxFor(r)}</pre>
                </div>
              ))}
            </div>

            <Card className="mt-8 flex flex-wrap items-center gap-4 justify-between">
              <div className="text-sm text-stone-300">
                {phase === "extracting" ? <>Reading passages with the map… <b>{progress.done}/{progress.total}</b> · {progress.nodes} things · {progress.edges} connections · <span className="text-stone-500">{progress.rejected} dropped (no quote found)</span></>
                  : phase === "building" ? "networkx is applying your rules…"
                  : ws?.counts ? <>Ready to read <b>{ws.counts.unextracted}</b> new passages. Every connection must quote the text, or it is dropped.</> : null}
              </div>
              <div className="flex gap-2">
                {phase === "extracting" && <GhostBtn onClick={() => (stop.current = true)}>Stop & build with what we have</GhostBtn>}
                <Btn onClick={confirmAndBuild} disabled={busy}>✓ Confirm map & build graph</Btn>
              </div>
            </Card>
            {phase === "extracting" && progress.total > 0 && <div className="h-2 bg-stone-800 rounded mt-2 overflow-hidden"><div className="h-full bg-amber-500 transition-all" style={{ width: `${(100 * progress.done) / progress.total}%` }} /></div>}
          </>
        )}

        {ws?.graph_stats && graph && (
          <>
            <h2 className="text-xl font-semibold mt-12">Your graph</h2>
            <div className="grid md:grid-cols-4 gap-3 mt-4">
              {[["Things", ws.graph_stats.nodes], ["Connections with receipts", ws.graph_stats.edges], ["Inferred by your rules", ws.graph_stats.inferred], ["Rule flags", ws.graph_stats.violations.length]].map(([k, v]) => (
                <Card key={k as string}><div className="text-3xl font-bold text-amber-400">{v}</div><div className="text-sm text-stone-400">{k}</div></Card>
              ))}
            </div>
            <div className="grid lg:grid-cols-[3fr_1fr] gap-5 mt-4">
              <div className="rounded-xl border border-stone-800 bg-stone-950 overflow-hidden h-[520px]">
                <ForceGraph2D graphData={graph} width={Math.max(300, w)} height={520} backgroundColor="#0c0a09"
                  nodeLabel={(n: { name?: string; type?: string }) => `${n.name} (${n.type})`} nodeRelSize={3}
                  nodeColor={(n: { type?: string }) => colorFor(n.type ?? "", types)}
                  linkColor={(l: { inferred?: boolean }) => (l.inferred ? "#38bdf8" : "#44403c")}
                  linkLabel={(l: { type?: string }) => l.type ?? ""} linkDirectionalArrowLength={2.5} linkDirectionalArrowRelPos={1} cooldownTicks={120} />
              </div>
              <div className="space-y-4 text-sm">
                <Card><div className="text-xs uppercase text-stone-500 mb-2">Most connected</div>
                  <ol className="space-y-0.5">{ws.graph_stats.most_connected.map(m => <li key={m.name} className="flex justify-between"><span>{m.name}</span><span className="text-stone-500">{m.degree}</span></li>)}</ol></Card>
                <Card><div className="text-xs uppercase text-stone-500 mb-2">Rules applied</div>
                  <ul className="space-y-1">{ws.graph_stats.rules.map(r => <li key={r.rule}><span className="font-mono text-xs text-stone-400">{r.rule}</span><br />{r.result}</li>)}</ul></Card>
                {ws.graph_stats.violations.length > 0 && <Card><div className="text-xs uppercase text-stone-500 mb-2">Flags</div>
                  <ul className="space-y-1 text-xs">{ws.graph_stats.violations.slice(0, 6).map((v, i) => <li key={i}>⚠️ {v.name}: {v.count} &gt; {v.max} ({v.rule})</li>)}</ul></Card>}
              </div>
            </div>
            <div className="flex justify-end mt-6"><Btn onClick={() => router.push(`/w/${id}/chat`)}>Next: ask questions →</Btn></div>
          </>
        )}
      </main>
    </>
  );
}
