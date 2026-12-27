"use client";

import { useState } from "react";
import { CATEGORY, num } from "@/lib/format";
import type { ArgusEvent, Category } from "@/lib/types";
import { EventGlyph } from "./ui";

const HOUR = 3600000;

/** Colunas de eventos por hora nas últimas 24 h. Uma série, uma cor. */
export function HourlyChart({ events }: { events: ArgusEvent[] }) {
  const [active, setActive] = useState<number | null>(null);
  const end = Math.floor(Date.now() / HOUR) * HOUR;
  const bins = Array.from({ length: 24 }, (_, i) => ({ at: end - (23 - i) * HOUR, count: 0 }));
  for (const e of events) {
    const i = 23 - Math.floor((end + HOUR - 1 - Date.parse(e.occurred_at)) / HOUR);
    if (bins[i]) bins[i].count++;
  }
  const max = Math.max(1, ...bins.map((b) => b.count));
  const hour = (at: number) => `${String(new Date(at).getHours()).padStart(2, "0")}h`;
  const shown = active === null ? null : bins[active];
  return (
    <figure>
      <figcaption className="mb-2 flex justify-between text-sm">
        <span className="text-dim">Eventos por hora</span>
        <span aria-live="polite">{shown ? `${hour(shown.at)}: ${shown.count}` : `máximo ${max}`}</span>
      </figcaption>
      <div className="flex h-20 items-stretch gap-0.5 border-b border-edge" onPointerLeave={() => setActive(null)}>
        {bins.map((b, i) => (
          <button key={b.at} type="button" aria-label={`${hour(b.at)}: ${b.count} eventos`}
            onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
            className="flex flex-1 items-end">
            <span className={`w-full rounded-t-[3px] ${active === i ? "bg-volt-ink" : "bg-volt"}`}
              style={{ height: `${(b.count / max) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-dim">
        <span>{hour(bins[0].at)}</span><span>{hour(bins[12].at)}</span><span>agora</span>
      </div>
    </figure>
  );
}

export function CategoryChart({ events }: { events: ArgusEvent[] }) {
  const rows = (Object.keys(CATEGORY) as Category[])
    .map((c) => ({ c, n: events.filter((e) => e.category === c).length }))
    .filter((r) => r.n).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <figure>
      <figcaption className="mb-2 text-sm text-dim">Eventos por tipo</figcaption>
      <ul className="grid gap-1.5">
        {rows.map(({ c, n }) => (
          <li key={c} title={`${CATEGORY[c]}: ${n}`} className="grid grid-cols-[14px_84px_1fr] items-center gap-2">
            <EventGlyph category={c} />
            <span>{CATEGORY[c]}</span>
            <span className="flex items-center gap-2">
              <span className="h-2.5 rounded-r-[3px] bg-volt" style={{ width: `${(n / max) * 82}%` }} />
              <span className="tabular-nums">{num(n)}</span>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** Linha simples para telemetria, com leitura por ponteiro. */
export function LineChart({ points, label, unit }: {
  points: { at: string; value: number }[]; label: string; unit: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  if (points.length < 2) return null;
  const values = points.map((p) => p.value);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo) * 0.1 || 1;
  const x = (i: number) => (i / (points.length - 1)) * 300;
  const y = (v: number) => 70 - ((v - lo + pad) / (hi - lo + 2 * pad)) * 70;
  const shown = points[active ?? points.length - 1];
  return (
    <figure>
      <figcaption className="mb-1 flex justify-between text-sm">
        <span className="text-dim">{label}</span>
        <span>
          {active !== null && (
            <span className="text-dim">{new Date(shown.at).toLocaleTimeString("pt-BR", { timeStyle: "short" })} </span>
          )}
          {num(shown.value, 1)} {unit}
        </span>
      </figcaption>
      <svg viewBox="0 0 300 70" className="h-20 w-full touch-pan-y" preserveAspectRatio="none" role="img"
        aria-label={`${label}: de ${num(lo, 1)} a ${num(hi, 1)} ${unit}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.round(((e.clientX - r.left) / r.width) * (points.length - 1));
          setActive(Math.min(points.length - 1, Math.max(0, i)));
        }}
        onPointerLeave={() => setActive(null)}>
        <line x1="0" x2="300" y1="69.5" y2="69.5" stroke="#34404f" vectorEffect="non-scaling-stroke" />
        <polyline fill="none" stroke="#338ced" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
          points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} />
        {active !== null && (
          <line x1={x(active)} x2={x(active)} y1="0" y2="70" stroke="#9aa7b8" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
    </figure>
  );
}
