"use client";

import type { ModelStats } from "../viewer-types";

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-slate-100 bg-slate-50/80 px-3 py-2">
      <p className="text-[10px] text-slate-400">{label}</p>
      <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-700">
        {new Intl.NumberFormat().format(value)}
      </p>
    </div>
  );
}

export function ModelOverview({
  modelName,
  stats,
}: {
  modelName: string;
  stats: ModelStats;
}) {
  return (
    <section
      aria-label="Model overview"
      className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 sm:px-5"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold text-slate-700">Model overview</h2>
        <span className="text-[10px] text-slate-400">{modelName}</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatCard label="Elements" value={stats.elements} />
        <StatCard label="Visible" value={stats.visibleElements} />
        <StatCard label="Meshes" value={stats.meshes} />
        <StatCard label="Triangles" value={stats.triangles} />
      </div>
    </section>
  );
}

