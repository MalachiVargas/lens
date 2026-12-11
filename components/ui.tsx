"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

// Loosely typed: accessors receive our own node/link shapes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ForceGraph2D = dynamic(() => import("react-force-graph-2d"), { ssr: false }) as unknown as React.ComponentType<Record<string, any>>;

const PALETTE = ["#f59e0b", "#38bdf8", "#a78bfa", "#34d399", "#f472b6", "#fb7185", "#facc15", "#60a5fa", "#4ade80", "#c084fc"];
export function colorFor(type: string, types: string[]) {
  const i = types.indexOf(type);
  return PALETTE[(i < 0 ? type.length : i) % PALETTE.length];
}

export function Steps({ id, name }: { id: string; name?: string }) {
  const path = usePathname();
  const steps = [
    { href: `/w/${id}/import`, n: 1, label: "Import data" },
    { href: `/w/${id}/graph`, n: 2, label: "Rules → Graph" },
    { href: `/w/${id}/chat`, n: 3, label: "Ask" },
  ];
  return (
    <header className="border-b border-stone-800 bg-stone-950/80 backdrop-blur sticky top-0 z-20">
      <div className="max-w-6xl mx-auto px-6 py-3 flex items-center gap-6">
        <Link href="/" className="font-bold text-lg tracking-tight">Lens</Link>
        <span className="text-stone-500 text-sm truncate max-w-48">{name}</span>
        <nav className="flex gap-1 ml-auto">
          {steps.map(s => (
            <Link key={s.n} href={s.href}
              className={`px-3 py-1.5 rounded-lg text-sm flex items-center gap-2 ${path === s.href ? "bg-amber-500 text-stone-950 font-semibold" : "text-stone-300 hover:bg-stone-800"}`}>
              <span className={`w-5 h-5 rounded-full grid place-items-center text-xs ${path === s.href ? "bg-stone-950 text-amber-400" : "bg-stone-800"}`}>{s.n}</span>{s.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-stone-800 bg-stone-900/60 p-5 ${className}`}>{children}</div>;
}

export function Btn({ children, className = "", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...p} className={`rounded-lg bg-amber-500 text-stone-950 font-semibold px-4 py-2 disabled:opacity-40 hover:bg-amber-400 ${className}`}>{children}</button>;
}
export function GhostBtn({ children, className = "", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...p} className={`rounded-lg border border-stone-700 px-4 py-2 text-stone-200 disabled:opacity-40 hover:border-amber-500 ${className}`}>{children}</button>;
}
