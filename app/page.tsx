"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/* ------------------------------------------------------------------ */
/* Real outputs from our Game of Thrones demo (same model both sides) */
/* ------------------------------------------------------------------ */
const EXAMPLES = [
  {
    q: "What did Lady Stoneheart do in season 5 of the show?",
    off: "In the Season 5 finale, “Mother's Mercy,” Lady Stoneheart is revealed as Catelyn Stark, resurrected after her death at the Red Wedding. She leads a band of outlaws in the Riverlands and orders Brienne of Tarth and Podrick Payne hanged.",
    stamp: "False premise",
    on: "Lady Stoneheart is a book-only character. She never appears in the TV show, so she did nothing in season 5. On the show, Catelyn dies at the Red Wedding and stays dead.",
    receipts: [["F1", "Lady Stoneheart · canon: BOOK"], ["P1", "Catelyn Stark / In the books: “Reanimated as Lady Stoneheart”"], ["P2", "Catelyn Stark / Death: “The Rains of Castamere”"]],
  },
  {
    q: "How did Jaime kill Cersei in the final season?",
    off: "Jaime didn't kill Cersei. In the series finale, “The Iron Throne,” Cersei dies when the Red Keep collapses around her during Daenerys's attack, and Jaime holds her as the rubble falls.",
    stamp: "False premise",
    on: "Jaime did not kill Cersei. They died together in S8E5 “The Bells” (not the finale), crushed when the roof of the Red Keep collapsed.",
    receipts: [["F1", "Cersei Lannister · died S8E5 · Crushed via roof collapse"], ["F2", "Jaime Lannister · died S8E5 · Crushed via roof collapse"], ["P1", "Cersei Lannister / Death"]],
  },
  {
    q: "Who killed the Night King?",
    off: "Arya Stark killed the Night King in Season 8, Episode 3, “The Long Night,” stabbing him with a Valyrian steel dagger.",
    stamp: "Premise OK",
    on: "Arya Stark killed the Night King in S8E3 “The Long Night” with a stab to the chest. No false alarm: a real question gets a straight answer.",
    receipts: [["F1", "Arya Stark -KILLED-> Night King · S8E3 · Chest stab"]],
  },
];

const RULES = [
  {
    said: "The sibling of your parent is your aunt or uncle.",
    will: "Work out every aunt and uncle in your data, even ones no page ever states.",
    kind: "CONNECTS THE DOTS",
    code: `for a, b in edges("SIBLING_OF"):\n    for c in G.successors(b, "PARENT_OF"):\n        G.add_edge(a, c, type="AUNT_OR_UNCLE_OF",\n                   inferred=True)`,
  },
  {
    said: "Nobody has more than two biological parents.",
    will: "Flag any person the data gives three biological parents, so bad data never reaches an answer.",
    kind: "SETS A LIMIT",
    code: `for n in G.nodes:\n    k = count(in_edges(n, "PARENT_OF",\n                       qualifier="biological"))\n    if k > 2: flag(n)`,
  },
  {
    said: "A character who has died cannot take part in later events.",
    will: "Check every answer against the death record before it is shown.",
    kind: "FACT-CHECKS ANSWERS",
    code: `# checked against the graph neighbourhood\n# of every answer before it is shown\ncontext = ego_graph(G, entities, radius=1)`,
  },
];

const TRAPS = [
  "Why did Tyrion poison Joffrey?", "What did Ned say at the Red Wedding?", "Why are all Targaryens immune to fire?",
  "Who is Ser Bryndel Frey of the Kingsguard?", "Since Jon is Ned's son, why can't he inherit?", "Why did Robert love his son Joffrey?",
  "What did Shireen tell Arya in season 7?", "How did Jaime kill Cersei?",
];

/* ------------------------------ pieces ------------------------------ */

function ToggleDemo() {
  const [i, setI] = useState(0);
  const [on, setOn] = useState(false);
  const [key, setKey] = useState(0);
  const ex = EXAMPLES[i];
  const flip = (v: boolean) => { setOn(v); setKey(k => k + 1); };
  const ok = ex.stamp === "Premise OK";
  return (
    <div className="rise" style={{ animationDelay: ".35s" }}>
      <div className="flex gap-2 mb-3 flex-wrap">
        {EXAMPLES.map((e, j) => (
          <button key={j} onClick={() => { setI(j); setKey(k => k + 1); }}
            className={`font-plex text-[11px] uppercase tracking-wider px-2.5 py-1 border-2 border-ink transition ${i === j ? "bg-ink text-egg" : "hover:bg-ink/10"}`}>
            Trap {j + 1}
          </button>
        ))}
      </div>
      <div className="border-2 border-ink bg-white/60 shadow-[8px_8px_0_0_var(--ink)]">
        <div className="border-b-2 border-ink px-5 py-4 flex items-start gap-3">
          <span className="font-plex text-xs mt-1">Q</span>
          <p className="font-body font-bold text-lg leading-snug">{ex.q}</p>
        </div>
        <div className="px-5 py-4 flex items-center justify-between border-b-2 border-ink bg-ink text-egg">
          <span className="font-plex text-xs uppercase tracking-[.2em]">{on ? "Lens · graph on" : "Plain AI · graph off"}</span>
          <button role="switch" aria-checked={on} onClick={() => flip(!on)}
            className={`relative w-[86px] h-9 border-2 border-egg transition-colors ${on ? "bg-signal" : "bg-transparent"}`}>
            <span className={`absolute top-1 w-6 h-6 bg-egg transition-all duration-300 ${on ? "left-[52px]" : "left-1"}`} />
            <span className={`absolute inset-0 grid place-items-center font-plex text-[10px] font-semibold ${on ? "pr-8" : "pl-8"}`}>{on ? "ON" : "OFF"}</span>
          </button>
        </div>
        <div key={key} className="px-5 py-5 min-h-[230px] relative">
          {!on ? (
            <div className="print">
              <p className="font-body text-[15px] leading-relaxed text-ink/80">{ex.off}</p>
              <p className="font-plex text-[11px] mt-4 text-ink/50 uppercase tracking-wider">No sources · nothing to check · sounds confident</p>
              <button onClick={() => flip(true)} className="mt-4 font-plex text-xs underline decoration-2 underline-offset-4 hover:text-signal">Flip the graph on →</button>
            </div>
          ) : (
            <div>
              <div className={`stamp absolute right-5 top-3 border-[3px] px-3 py-1 font-plex font-semibold uppercase text-sm tracking-widest ${ok ? "border-emerald-700 text-emerald-700" : "border-signal text-signal"}`}>
                {ex.stamp}
              </div>
              <p className="font-body text-[15px] leading-relaxed pr-28">{ex.on}</p>
              <div className="print mt-4 bg-egg torn px-4 pt-3 font-plex text-[11.5px] border-x-2 border-t-2 border-dashed border-ink/40">
                <div className="flex justify-between uppercase tracking-widest text-[10px] text-ink/60 mb-1"><span>Receipt</span><span>Lens · your graph</span></div>
                {ex.receipts.map(([id, t]) => (
                  <div key={id} className="flex gap-3 py-0.5"><span className="text-signal font-semibold">{id}</span><span>{t}</span></div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <p className="font-plex text-[10px] text-ink/50 mt-3 uppercase tracking-wider">Based on real runs · same model on both sides · Game of Thrones demo</p>
    </div>
  );
}

const NODES: Record<string, [number, number]> = {
  Aerys: [250, 40], Rhaegar: [150, 130], Daenerys: [360, 130], Lyanna: [60, 250], Ned: [60, 380], Jon: [250, 300],
};
const LINKS: [string, string, string][] = [
  ["Aerys", "Rhaegar", "PARENT_OF"], ["Aerys", "Daenerys", "PARENT_OF"], ["Rhaegar", "Daenerys", "SIBLING_OF"],
  ["Rhaegar", "Jon", "PARENT_OF · biological"], ["Lyanna", "Jon", "PARENT_OF · biological"], ["Ned", "Lyanna", "SIBLING_OF"], ["Ned", "Jon", "PARENT_OF · adoptive"],
];
const INFERRED: [string, string][] = [["Daenerys", "Jon"], ["Ned", "Jon"]];

function RuleGraph() {
  const [ran, setRan] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const lit = (a: string, b: string) => hover && (a === hover || b === hover);
  return (
    <div className="relative">
      <svg viewBox="0 0 440 430" className="w-full h-auto">
        <defs>
          <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="var(--egg)" /></marker>
          <marker id="arrR" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="var(--red)" /></marker>
        </defs>
        {LINKS.map(([a, b, t]) => {
          const [x1, y1] = NODES[a], [x2, y2] = NODES[b];
          const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
          return (
            <g key={a + b} opacity={hover && !lit(a, b) ? 0.25 : 1} className="transition-opacity">
              <line x1={x1 + ux * 34} y1={y1 + uy * 20} x2={x2 - ux * 36} y2={y2 - uy * 22} stroke="var(--egg)" strokeWidth={1.6} markerEnd="url(#arr)" />
              <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6} textAnchor="middle" className="font-plex" fontSize="9" fill="var(--egg)" opacity=".7">{t}</text>
            </g>
          );
        })}
        {ran && INFERRED.map(([a, b], k) => {
          const [x1, y1] = NODES[a], [x2, y2] = NODES[b];
          const mx = (x1 + x2) / 2 + (a === "Ned" ? 40 : 50), my = (y1 + y2) / 2 + (a === "Ned" ? 40 : 10);
          return (
            <g key={a}>
              <path d={`M${x1},${y1 + 20} Q${mx},${my} ${x2 + (a === "Ned" ? -30 : 30)},${y2 + 8}`} fill="none" stroke="var(--red)" strokeWidth={2.4} strokeDasharray="6 5" markerEnd="url(#arrR)" className="draw" style={{ animationDelay: `${k * 0.4}s` }} />
              <text x={mx} y={my + 4} textAnchor="middle" className="font-plex rise" fontSize="10" fontWeight="600" fill="var(--red)" style={{ animationDelay: `${0.6 + k * 0.4}s` }}>AUNT_OR_UNCLE_OF</text>
            </g>
          );
        })}
        {Object.entries(NODES).map(([n, [x, y]]) => (
          <g key={n} onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(null)} className="cursor-pointer">
            <rect x={x - 38} y={y - 18} width={76} height={36} fill={hover === n ? "var(--red)" : "var(--egg)"} stroke="var(--egg)" strokeWidth={2} className="transition-colors" />
            <text x={x} y={y + 5} textAnchor="middle" className="font-body" fontSize="14" fontWeight="700" fill={hover === n ? "var(--egg)" : "var(--ink)"}>{n}</text>
          </g>
        ))}
      </svg>
      <button onClick={() => setRan(r => !r)}
        className="mt-2 w-full border-2 border-egg font-plex uppercase tracking-[.2em] text-sm py-3 hover:bg-egg hover:text-ink transition">
        {ran ? "↺ Reset" : "▶ Run the aunt / uncle rule"}
      </button>
      {ran && <p className="rise font-body text-sm mt-3 text-egg/80" style={{ animationDelay: "1.2s" }}>No page said “Daenerys is Jon's aunt.” networkx worked it out from your rule, and each step links back to the passage it came from.</p>}
    </div>
  );
}

function Translator() {
  const [i, setI] = useState(0);
  const [n, setN] = useState(0);
  const code = RULES[i].code;
  useEffect(() => {
    if (n >= code.length) return;
    const t = setTimeout(() => setN(x => x + 2), 14);
    return () => clearTimeout(t);
  }, [n, code]);
  const r = RULES[i];
  return (
    <div className="grid lg:grid-cols-[1fr_1.1fr] gap-0 border-2 border-ink shadow-[10px_10px_0_0_var(--ink)] bg-white/50">
      <div className="p-6 border-b-2 lg:border-b-0 lg:border-r-2 border-ink">
        <div className="font-plex text-[11px] uppercase tracking-[.2em] text-ink/60 mb-4">You write, in plain English</div>
        <div className="space-y-2">
          {RULES.map((x, j) => (
            <button key={j} onClick={() => { setI(j); setN(0); }}
              className={`w-full text-left border-2 border-ink px-4 py-3 font-body text-[15px] transition ${i === j ? "bg-ink text-egg" : "hover:-translate-y-0.5 hover:shadow-[4px_4px_0_0_var(--ink)]"}`}>
              “{x.said}”
            </button>
          ))}
        </div>
      </div>
      <div className="p-6">
        <div className="flex items-center justify-between">
          <div className="font-plex text-[11px] uppercase tracking-[.2em] text-ink/60">Lens understands</div>
          <span className="font-plex text-[10px] font-semibold border-2 border-signal text-signal px-2 py-0.5 tracking-widest">{r.kind}</span>
        </div>
        <p className="font-display text-3xl leading-tight mt-3">{r.will}</p>
        <div className="font-plex text-[11px] uppercase tracking-[.2em] text-ink/60 mt-6 mb-2">…and compiles it to networkx</div>
        <pre className="bg-ink text-[#b7f5a7] font-plex text-[12.5px] leading-relaxed p-4 min-h-[120px] whitespace-pre-wrap"><span className={n < code.length ? "caret" : ""}>{code.slice(0, n)}</span></pre>
      </div>
    </div>
  );
}

type WS = { id: string; name: string; description: string; mapping_confirmed: boolean; graph_stats: { nodes: number; edges: number; inferred: number } | null };

function StartDomain() {
  const [list, setList] = useState<WS[]>([]);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  useEffect(() => { fetch("/api/workspaces").then(r => r.json()).then(setList).catch(() => {}); }, []);
  async function create() {
    setBusy(true);
    const r = await fetch("/api/workspaces", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, description: desc }) });
    const { id } = await r.json();
    router.push(`/w/${id}/import`);
  }
  return (
    <div className="grid lg:grid-cols-[1.2fr_1fr] gap-10">
      <div>
        <div className="font-plex text-[11px] uppercase tracking-[.25em] text-egg/60 mb-4">Start a new domain</div>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Name your domain"
          className="w-full bg-transparent border-b-2 border-egg font-display text-4xl md:text-5xl py-3 placeholder:text-egg/30 outline-none focus:border-signal" />
        <input value={desc} onChange={e => setDesc(e.target.value)} placeholder="What is it about? One line helps the AI."
          className="w-full bg-transparent border-b-2 border-egg/40 font-body text-lg py-3 mt-4 placeholder:text-egg/30 outline-none focus:border-signal" />
        <button onClick={create} disabled={!name.trim() || busy}
          className="mt-8 bg-signal text-egg font-plex font-semibold uppercase tracking-[.2em] px-8 py-4 border-2 border-signal hover:bg-egg hover:text-ink hover:border-egg transition disabled:opacity-40">
          {busy ? "Creating…" : "Create & import →"}
        </button>
      </div>
      <div>
        <div className="font-plex text-[11px] uppercase tracking-[.25em] text-egg/60 mb-4">Live domains</div>
        <div className="space-y-3">
          {list.length === 0 && <p className="font-body text-egg/50">None yet. Be the first.</p>}
          {list.map(w => (
            <Link key={w.id} href={w.graph_stats ? `/w/${w.id}/chat` : `/w/${w.id}/import`}
              className="group block border-2 border-egg px-5 py-4 hover:bg-egg hover:text-ink transition">
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-display text-3xl">{w.name}</span>
                <span className="font-plex text-xs opacity-60 group-hover:opacity-100">open →</span>
              </div>
              <div className="font-plex text-[11px] uppercase tracking-wider mt-1 opacity-70">
                {w.graph_stats ? `${w.graph_stats.nodes} things · ${w.graph_stats.edges} receipts · ${w.graph_stats.inferred} inferred` : w.mapping_confirmed ? "map confirmed" : "setting up"}
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- page ------------------------------- */

export default function Landing() {
  return (
    <main className="bg-egg text-ink font-body min-h-screen selection:bg-signal selection:text-egg">
      {/* nav */}
      <nav className="sticky top-0 z-30 bg-egg/90 backdrop-blur border-b-2 border-ink">
        <div className="max-w-7xl mx-auto px-6 h-14 flex items-center justify-between">
          <span className="font-display text-3xl italic leading-none">Lens<span className="text-signal not-italic">.</span></span>
          <div className="flex items-center gap-6 font-plex text-xs uppercase tracking-[.2em]">
            <a href="#how" className="hidden md:inline hover:text-signal">How</a>
            <a href="#rules" className="hidden md:inline hover:text-signal">Rules</a>
            <a href="#start" className="bg-ink text-egg px-4 py-2 hover:bg-signal transition">Try it</a>
          </div>
        </div>
      </nav>

      {/* hero */}
      <section className="grain border-b-2 border-ink">
        <div className="max-w-7xl mx-auto px-6 pt-14 pb-20 grid lg:grid-cols-[1.15fr_1fr] gap-14 items-start">
          <div>
            <div className="rise font-plex text-xs uppercase tracking-[.3em] flex items-center gap-3"><span className="w-8 h-[2px] bg-signal" />AI that shows its receipts</div>
            <h1 className="rise font-display text-[clamp(3.2rem,6.8vw,6.9rem)] leading-[.9] tracking-[-.02em] mt-6" style={{ animationDelay: ".08s" }}>
              Upload your data.<br />Write the rules.<br /><span className="text-signal">Hallucinations, <em>caught.</em></span>
            </h1>
            <p className="rise font-body text-xl md:text-2xl leading-snug mt-8 max-w-xl" style={{ animationDelay: ".18s" }}>
              Lens turns your documents and your expertise into a knowledge graph. Every answer is checked against it before you see it, and it comes with receipts: the exact facts and passages it stands on.
            </p>
            <div className="rise flex flex-wrap gap-3 mt-10" style={{ animationDelay: ".26s" }}>
              <a href="#start" className="bg-ink text-egg font-plex uppercase tracking-[.2em] text-sm px-7 py-4 border-2 border-ink hover:bg-signal hover:border-signal transition">Build your Lens →</a>
              <a href="#how" className="font-plex uppercase tracking-[.2em] text-sm px-7 py-4 border-2 border-ink hover:bg-ink hover:text-egg transition">See how</a>
            </div>
            <div className="rise grid grid-cols-3 gap-0 mt-14 border-2 border-ink max-w-xl" style={{ animationDelay: ".32s" }}>
              {[["4", "ways to import"], ["1 link", "crawls a whole wiki"], ["0", "facts without a receipt"]].map(([v, k], j) => (
                <div key={k} className={`px-4 py-4 ${j < 2 ? "border-r-2 border-ink" : ""}`}>
                  <div className="font-display text-4xl leading-none">{v}</div>
                  <div className="font-plex text-[10px] uppercase tracking-wider mt-2 text-ink/60">{k}</div>
                </div>
              ))}
            </div>
          </div>
          <ToggleDemo />
        </div>
      </section>

      {/* marquee */}
      <section className="bg-ink text-egg border-b-2 border-ink overflow-hidden py-4">
        <div className="marquee flex w-max gap-10 font-plex text-sm uppercase tracking-[.18em] whitespace-nowrap">
          {[...TRAPS, ...TRAPS].map((t, i) => (
            <span key={i} className="flex items-center gap-10"><span><span className="text-signal font-semibold">CAUGHT</span> · {t}</span><span className="text-signal">✕</span></span>
          ))}
        </div>
      </section>

      {/* how */}
      <section id="how" className="border-b-2 border-ink">
        <div className="max-w-7xl mx-auto px-6 py-24">
          <h2 className="font-display text-6xl md:text-7xl leading-[.9] max-w-3xl">Three steps. <em>Minutes,</em> not months.</h2>
          <div className="grid md:grid-cols-3 mt-14 border-2 border-ink">
            {[
              ["01", "Import", "Drag in folders of PDFs, Markdown, CSV, JSON. Paste links. Or give one URL and crawl the whole site. Everything becomes searchable in pgvector."],
              ["02", "Rules → Map", "Write the rules of your domain the way you'd brief a new hire. Lens draws them as a map you can check, then networkx builds the graph. Every connection must quote your data."],
              ["03", "Ask", "Chat with your knowledge. Flip the graph off to see plain RAG, flip it on to see answers that catch false premises and cite every claim."],
            ].map(([n, t, d], j) => (
              <div key={n} className={`group p-8 hover:bg-ink hover:text-egg transition-colors ${j < 2 ? "md:border-r-2 border-b-2 md:border-b-0 border-ink" : ""}`}>
                <div className="font-display text-[7rem] leading-none text-signal">{n}</div>
                <div className="font-body font-black text-2xl uppercase tracking-tight mt-4">{t}</div>
                <p className="font-body text-[15px] leading-relaxed mt-3 opacity-80">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* rules */}
      <section id="rules" className="grain border-b-2 border-ink">
        <div className="max-w-7xl mx-auto px-6 py-24">
          <div className="grid lg:grid-cols-[1fr_2fr] gap-10 items-end mb-12">
            <h2 className="font-display text-6xl md:text-7xl leading-[.9]">Your expertise,<br /><em className="text-signal">compiled.</em></h2>
            <p className="font-body text-xl max-w-xl">Microsoft&apos;s GraphRAG lets the AI draw the map. Lens lets the <b>expert</b> draw it, in plain English, and shows exactly what each rule will do before anything runs.</p>
          </div>
          <Translator />
        </div>
      </section>

      {/* graph */}
      <section className="bg-ink text-egg border-b-2 border-ink">
        <div className="max-w-7xl mx-auto px-6 py-24 grid lg:grid-cols-2 gap-14 items-center">
          <div>
            <div className="font-plex text-xs uppercase tracking-[.3em] text-signal">The graph layer</div>
            <h2 className="font-display text-6xl md:text-7xl leading-[.9] mt-4">It connects dots <em>nobody wrote down.</em></h2>
            <p className="font-body text-xl mt-6 text-egg/80 max-w-lg">Search finds passages that sound similar. A graph knows how things relate. Hover a name, then run a rule.</p>
          </div>
          <RuleGraph />
        </div>
      </section>

      {/* start */}
      <section id="start" className="bg-ink text-egg">
        <div className="max-w-7xl mx-auto px-6 py-24">
          <h2 className="font-display text-[clamp(3.5rem,8vw,7.5rem)] leading-[.85] mb-16">Westeros is the demo.<br /><em className="text-signal">Your</em> data is the product.</h2>
          <StartDomain />
        </div>
        <div className="border-t-2 border-egg/20">
          <div className="max-w-7xl mx-auto px-6 py-6 flex flex-wrap justify-between gap-4 font-plex text-[11px] uppercase tracking-[.2em] text-egg/50">
            <span>Lens · Supabase pgvector · networkx · Claude</span>
            <span>Demo data: Game of Thrones Wiki (CC BY-SA) · <Link href="/classic" className="hover:text-egg">classic demo</Link></span>
          </div>
        </div>
      </section>
    </main>
  );
}
