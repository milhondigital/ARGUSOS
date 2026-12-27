"use client";

import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { CATEGORY, MODE, SEVERITY } from "@/lib/format";
import type { Category, Mode, Severity } from "@/lib/types";

export function Panel({ title, aside, children, className = "", flush = false }: {
  title?: string; aside?: ReactNode; children: ReactNode; className?: string; flush?: boolean;
}) {
  return (
    <section className={`flex min-h-0 flex-col border border-line bg-panel ${className}`}>
      {title && (
        <header className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-3 border-b border-line px-3 py-1.5">
          <h2 className="font-semibold">{title}</h2>
          {aside && <div className="text-sm text-dim">{aside}</div>}
        </header>
      )}
      <div className={`min-h-0 flex-1 overflow-auto ${flush ? "" : "p-3"}`}>{children}</div>
    </section>
  );
}

/** Selo de origem. Dados simulados usam contorno tracejado para não depender só da cor. */
export function ModeBadge({ mode }: { mode: Mode }) {
  const style = {
    simulated: "border-dashed border-warn text-warn",
    live: "border-good text-good",
    user: "border-edge text-dim",
  }[mode];
  return (
    <span title={MODE[mode].long}
      className={`inline-block shrink-0 whitespace-nowrap rounded-sm border px-1.5 text-xs leading-[18px] ${style}`}>
      {MODE[mode].short}
    </span>
  );
}

export const SHAPES: Record<Category, string> = {
  earthquake: "M0-5A5 5 0 1 0 0 5A5 5 0 1 0 0-5Z",
  wildfire: "M0-6L6 5H-6Z",
  storm: "M0-6.5L6.5 0L0 6.5L-6.5 0Z",
  volcano: "M-5-5H5V5H-5Z",
  flood: "M0 6L6-5H-6Z",
  other: "M-2-6H2V-2H6V2H2V6H-2V2H-6V-2H-2Z",
};

export function EventGlyph({ category, severity, size = 14 }: {
  category: Category; severity?: Severity; size?: number;
}) {
  return (
    <svg width={size} height={size} viewBox="-8 -8 16 16" className="shrink-0" role="img"
      aria-label={CATEGORY[category]}>
      <path d={SHAPES[category]} fill={severity ? SEVERITY[severity].color : "#9aa7b8"} />
    </svg>
  );
}

export function Button({ tone = "plain", className = "", ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "plain" | "primary" | "danger" }) {
  const style = {
    plain: "border-edge bg-raised hover:border-volt",
    primary: "border-[#2370cd] bg-[#2370cd] text-white hover:bg-[#257de0]",
    danger: "border-critical text-critical hover:bg-critical/10",
  }[tone];
  return (
    <button type="button" {...props}
      className={`inline-flex min-h-9 items-center justify-center gap-2 whitespace-nowrap rounded-sm border px-3 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${style} ${className}`} />
  );
}

/** Pede um segundo clique antes de uma ação que não tem volta. */
export function ConfirmButton({ onConfirm, children }: { onConfirm: () => void; children: ReactNode }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <Button tone="danger" onClick={() => { if (armed) onConfirm(); setArmed(!armed); }}>
      {armed ? "Confirmar?" : children}
    </Button>
  );
}

export function Field({ label, hint, children, className = "" }: {
  label: string; hint?: string; children: ReactNode; className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-sm text-dim">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-sm text-dim">{hint}</span>}
    </label>
  );
}

export function Notice({ tone = "info", children }: {
  tone?: "info" | "warn" | "error" | "good"; children: ReactNode;
}) {
  const style = {
    info: "border-volt bg-volt/10", warn: "border-warn bg-warn/10",
    error: "border-critical bg-critical/10", good: "border-good bg-good/10",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`border px-3 py-2 ${style}`}>{children}</div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="px-3 py-8 text-center text-dim">{children}</p>
);

export function Loaded<T>({ data, error, children }: {
  data: T | null; error?: string | null; children: (data: T) => ReactNode;
}) {
  if (data !== null) {
    return <>{error && <div className="p-3"><Notice tone="error">{error}</Notice></div>}{children(data)}</>;
  }
  if (error) return <div className="p-3"><Notice tone="error">{error}</Notice></div>;
  return <Empty>Carregando…</Empty>;
}

/** Moldura das páginas que rolam (todas, exceto as de tela cheia com mapa). */
export function Page({ title, intro, actions, children }: {
  title: string; intro?: string; actions?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="h-full overflow-auto print-parent">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 p-4 md:p-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">{title}</h1>
            {intro && <p className="mt-1 max-w-[70ch] text-dim">{intro}</p>}
          </div>
          {actions}
        </header>
        {children}
      </div>
    </div>
  );
}
