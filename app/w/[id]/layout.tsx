import { Suspense } from "react";

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<div className="p-10 text-stone-500">Loading…</div>}>{children}</Suspense>;
}
