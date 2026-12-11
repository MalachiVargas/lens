"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Btn, Card } from "@/components/ui";

type WS = { id: string; name: string; description: string; mapping_confirmed: boolean; graph_stats: { nodes: number; edges: number; inferred: number } | null };

export default function Home() {
  const [list, setList] = useState<WS[]>([]);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  useEffect(() => { fetch("/api/workspaces").then(r => r.json()).then(setList); }, []);

  async function create() {
    setBusy(true);
    const r = await fetch("/api/workspaces", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, description: desc }) });
    const { id } = await r.json();
    router.push(`/w/${id}/import`);
  }

  return (
    <main className="max-w-5xl mx-auto px-6 py-14">
      <h1 className="text-5xl font-bold tracking-tight">Lens</h1>
      <p className="text-xl text-stone-300 mt-3 max-w-2xl">Turn any pile of documents into an AI that follows <span className="text-amber-400">your</span> rules and shows its receipts.</p>
      <div className="grid md:grid-cols-3 gap-4 mt-10 text-sm">
        {[["1 · Import", "Drop files and folders, paste links, or crawl a whole site. Everything becomes searchable (pgvector)."],
          ["2 · Rules → Graph", "Write the rules of your domain in plain English. See them as a map, confirm, and networkx builds the graph."],
          ["3 · Ask", "Chat with your data. Flip the graph on and off to see the difference."]].map(([t, d]) => (
          <Card key={t}><div className="font-semibold text-amber-400">{t}</div><p className="text-stone-400 mt-1">{d}</p></Card>
        ))}
      </div>

      <Card className="mt-10">
        <h2 className="font-semibold text-lg">Start a new domain</h2>
        <div className="grid md:grid-cols-[1fr_2fr_auto] gap-3 mt-3">
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Name, e.g. Game of Thrones"
            className="rounded-lg bg-stone-950 border border-stone-700 px-3 py-2 outline-none focus:border-amber-500" />
          <input value={desc} onChange={e => setDesc(e.target.value)} placeholder="What is this knowledge about? (helps the AI)"
            className="rounded-lg bg-stone-950 border border-stone-700 px-3 py-2 outline-none focus:border-amber-500" />
          <Btn onClick={create} disabled={!name.trim() || busy}>Create →</Btn>
        </div>
      </Card>

      {list.length > 0 && (
        <div className="mt-10">
          <h2 className="text-sm uppercase tracking-wider text-stone-500 mb-3">Your domains</h2>
          <div className="grid md:grid-cols-2 gap-3">
            {list.map(w => (
              <Link key={w.id} href={w.graph_stats ? `/w/${w.id}/chat` : `/w/${w.id}/import`}>
                <Card className="hover:border-amber-500 transition">
                  <div className="font-semibold">{w.name}</div>
                  <div className="text-sm text-stone-400 truncate">{w.description || "—"}</div>
                  <div className="text-xs text-stone-500 mt-2">
                    {w.graph_stats ? `${w.graph_stats.nodes} nodes · ${w.graph_stats.edges} edges · ${w.graph_stats.inferred} inferred` : w.mapping_confirmed ? "Mapping confirmed" : "Setting up"}
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        </div>
      )}
      <p className="text-xs text-stone-600 mt-12"><Link href="/classic" className="hover:text-stone-400">Classic Game of Thrones demo →</Link></p>
    </main>
  );
}
