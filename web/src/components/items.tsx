"use client";

import { ExternalLink, X } from "lucide-react";
import { CATEGORY, SEVERITY, ago, coord, dateTime } from "@/lib/format";
import type { ArgusEvent, SearchResult } from "@/lib/types";
import { useArgus } from "@/context";
import { Empty, EventGlyph, ModeBadge } from "./ui";

export function EventList({ events, selected, onSelect, extra }: {
  events: ArgusEvent[]; selected?: string | null; onSelect: (e: ArgusEvent) => void;
  extra?: (e: ArgusEvent) => string;
}) {
  if (!events.length) return <Empty>Nenhum evento com esses filtros.</Empty>;
  return (
    <ul className="divide-y divide-line">
      {events.slice(0, 100).map((e) => (
        <li key={e.id}>
          <button type="button" onClick={() => onSelect(e)} aria-pressed={selected === e.id}
            className={`flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-raised ${selected === e.id ? "bg-volt-deep" : ""}`}>
            <span className="mt-1"><EventGlyph category={e.category} severity={e.severity} /></span>
            <span className="min-w-0 flex-1">
              <span className="block">{e.title}</span>
              <span className="text-sm text-dim">{SEVERITY[e.severity].label}, {extra ? extra(e) : ago(e.occurred_at)}</span>
            </span>
            <ModeBadge mode={e.provenance.mode} />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function EventCard({ event, onClose }: { event: ArgusEvent; onClose: () => void }) {
  return (
    <aside className="border border-edge bg-panel p-3">
      <div className="flex items-start gap-2">
        <span className="mt-1"><EventGlyph category={event.category} severity={event.severity} size={16} /></span>
        <h3 className="flex-1 text-lg font-semibold leading-tight">{event.title}</h3>
        <button type="button" onClick={onClose} aria-label="Fechar detalhes" className="-m-1 p-1 text-dim hover:text-ink"><X size={16} /></button>
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm [&_dt]:text-dim">
        <dt>Tipo</dt><dd>{CATEGORY[event.category]}</dd>
        <dt>Gravidade</dt><dd>{SEVERITY[event.severity].label}. {event.severity_basis}</dd>
        <dt>Quando</dt><dd>{dateTime(event.occurred_at)}</dd>
        <dt>Onde</dt><dd className="font-mono text-[13px]">{coord(event.lat, event.lon)}</dd>
        <dt>Fonte</dt><dd className="flex flex-wrap items-center gap-2">{event.provenance.source} <ModeBadge mode={event.provenance.mode} /></dd>
      </dl>
      {event.provenance.url && (
        <a href={event.provenance.url} target="_blank" rel="noreferrer noopener"
          className="mt-3 inline-flex items-center gap-1.5 text-volt-ink underline">Abrir na fonte <ExternalLink size={14} /></a>
      )}
    </aside>
  );
}

export function ResultList({ results, failed = false, compact = false }: { results: SearchResult[]; failed?: boolean; compact?: boolean }) {
  const { connectors } = useArgus();
  if (!results.length) {
    if (failed) return <Empty>Nenhum resultado das fontes que responderam.</Empty>;
    return connectors?.some((c) => c.id === "gdelt" && c.enabled)
      ? <Empty>Nenhum resultado. O GDELT busca notícias por termos em inglês, como “flood”, ou nomes próprios.</Empty>
      : <Empty>Nenhum resultado. Tente termos mais amplos.</Empty>;
  }
  return (
    <ul className="divide-y divide-line">
      {results.map((r) => (
        <li key={r.id} id={`r-${r.id}`} className="px-3 py-2.5">
          <div className="flex items-start justify-between gap-3">
            {r.provenance.url
              ? <a href={r.provenance.url} target="_blank" rel="noreferrer noopener" className="font-medium text-volt-ink hover:underline">{r.title}</a>
              : <span className="font-medium">{r.title}</span>}
            <ModeBadge mode={r.provenance.mode} />
          </div>
          {!compact && r.snippet && <p className="mt-0.5 max-w-[75ch]">{r.snippet}</p>}
          <p className="mt-0.5 text-sm text-dim">{r.provenance.source}{r.published_at && `, ${ago(r.published_at)}`}</p>
        </li>
      ))}
    </ul>
  );
}
