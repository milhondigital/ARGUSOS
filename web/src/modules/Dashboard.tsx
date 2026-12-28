"use client";

import { CategoryChart, HourlyChart } from "@/components/charts";
import { EventList, ResultList } from "@/components/items";
import { MapStage } from "@/components/MapStage";
import { Loaded, ModeBadge, Notice, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { useApi } from "@/lib/api";
import { num } from "@/lib/format";
import { activityByRegion } from "@/lib/regions";
import type { Device, Monitor, SearchResult } from "@/lib/types";

export function Dashboard() {
  const { events, eventErrors, selected, select, setFocus, go } = useArgus();
  const news = useApi<{ results: SearchResult[]; errors: string[] }>("/news", 300000);
  const monitors = useApi<{ monitors: Monitor[] }>("/monitors", 30000);
  const devices = useApi<Device[]>("/devices", 60000);

  const recent = events?.filter((e) => Date.now() - Date.parse(e.occurred_at) < 86400000);
  const stats = [
    { label: "Eventos em 24 h", value: recent?.length, to: "map" },
    { label: "Críticos", value: recent?.filter((e) => e.severity === 4).length, to: "map", alert: true },
    { label: "Monitores", value: monitors.data?.monitors.length, to: "monitor" },
    { label: "Dispositivos ativos", value: devices.data?.filter((d) => d.status === "authorized").length, to: "sentinel" },
  ] as const;
  const regions = activityByRegion(recent ?? []);
  const top = Math.max(1, ...regions.map((r) => r.score));

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] overflow-auto max-lg:auto-rows-max lg:grid-rows-[minmax(300px,1.65fr)_minmax(210px,1fr)]">
      <h1 className="sr-only">Dashboard</h1>
      <div className="flex min-h-0 flex-col max-lg:h-[70vh]">
        <ul className="grid shrink-0 grid-cols-2 border-b border-line bg-panel sm:grid-cols-4 sm:divide-x sm:divide-line">
          {stats.map((s) => (
            <li key={s.label}>
              <button type="button" onClick={() => go(s.to)} className="flex w-full items-baseline gap-2.5 px-4 py-2 text-left hover:bg-raised">
                <span className={`text-2xl font-semibold ${"alert" in s && s.value ? "text-critical" : ""}`}>{s.value === undefined ? "…" : num(s.value)}</span>
                <span className="text-dim">{s.label}</span>
              </button>
            </li>
          ))}
        </ul>
        {eventErrors.length > 0 && <Notice tone="error">{eventErrors.join(" ")}</Notice>}
        <div className="min-h-0 flex-1"><MapStage /></div>
      </div>

      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)] gap-px bg-line sm:grid-cols-2 lg:grid-cols-4 [&>section]:border-0 max-lg:[&>section]:max-h-96">
        <Panel title="Feed de eventos" flush>
          <Loaded data={events}>{(list) => (
            <EventList events={list} selected={selected} onSelect={(e) => { select(e.id); setFocus({ lat: e.lat, lon: e.lon }); }} />
          )}</Loaded>
        </Panel>
        <Panel title="Notícias" flush>
          <Loaded data={news.data} error={news.error}>{(d) => (
            <>{d.errors.map((e) => <Notice key={e} tone="error">{e}</Notice>)}<ResultList results={d.results} failed={d.errors.length > 0} compact /></>
          )}</Loaded>
        </Panel>
        <Panel title="Atividade por região" aside={recent?.[0] && <ModeBadge mode={recent[0].provenance.mode} />}>
          <ul className="grid gap-2">
            {regions.map((r) => (
              <li key={r.name} title={`${r.count} eventos, soma das gravidades ${r.score}`}>
                <div className="flex justify-between"><span>{r.name}</span><span className="tabular-nums">{r.score}</span></div>
                <div className="h-1.5 rounded-full bg-volt-deep"><div className="h-full rounded-full bg-volt" style={{ width: `${(r.score / top) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-dim">Soma das gravidades (1 a 4) dos eventos das últimas 24 h. Não é um índice de risco oficial.</p>
        </Panel>
        <Panel title="Tendência">
          <div className="grid gap-5"><HourlyChart events={recent ?? []} /><CategoryChart events={recent ?? []} /></div>
        </Panel>
      </div>
    </div>
  );
}
