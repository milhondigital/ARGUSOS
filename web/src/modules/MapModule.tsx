"use client";

import { useState } from "react";
import { EventList } from "@/components/items";
import { MapStage } from "@/components/MapStage";
import { Button, Field, Loaded, ModeBadge, Notice, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { useApi } from "@/lib/api";
import { ago, coord, num } from "@/lib/format";
import type { Near } from "@/lib/types";

export function MapModule() {
  const { events, selected, select, setFocus } = useArgus();
  const [point, setPoint] = useState<{ lat: number; lon: number } | null>(null);
  const [km, setKm] = useState(1000);
  const [draft, setDraft] = useState({ lat: "", lon: "" });
  const near = useApi<Near>(point && `/geo/near?lat=${point.lat}&lon=${point.lon}&radius_km=${km}`);

  const pick = (lat: number, lon: number) => {
    setPoint({ lat, lon });
    setDraft({ lat: lat.toFixed(3), lon: lon.toFixed(3) });
    select(null);
  };
  const lat = Number(draft.lat.replace(",", "."));
  const lon = Number(draft.lon.replace(",", "."));
  const valid = draft.lat.trim() !== "" && draft.lon.trim() !== "" && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const w = near.data?.weather;

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] overflow-auto max-lg:auto-rows-max lg:grid-cols-[minmax(0,1fr)_340px]">
      <h1 className="sr-only">ARGUS Map</h1>
      <div className="min-h-0 max-lg:h-[62vh]">
        <MapStage onPick={pick} circle={point && { ...point, km }} />
      </div>
      <Panel title="Consulta por área" flush className="border-y-0 border-r-0">
        <form className="grid gap-3 border-b border-line p-3"
          onSubmit={(e) => { e.preventDefault(); if (valid) { pick(lat, lon); setFocus({ lat, lon }); } }}>
          <p className="text-dim">Clique no mapa ou informe as coordenadas.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Latitude"><input className="control font-mono" inputMode="text" placeholder="-23.55" value={draft.lat} onChange={(e) => setDraft({ ...draft, lat: e.target.value })} /></Field>
            <Field label="Longitude"><input className="control font-mono" inputMode="text" placeholder="-46.63" value={draft.lon} onChange={(e) => setDraft({ ...draft, lon: e.target.value })} /></Field>
          </div>
          <Field label={`Raio: ${num(km)} km`}>
            <input type="range" min={100} max={5000} step={100} value={km} onChange={(e) => setKm(Number(e.target.value))} className="w-full accent-volt" />
          </Field>
          <Button type="submit" tone="primary" disabled={!valid}>Consultar área</Button>
        </form>
        {point ? (
          <Loaded data={near.data} error={near.error}>{(d) => (
            <>
              {d.errors.map((e) => <Notice key={e} tone="error">{e}</Notice>)}
              <div className="border-b border-line p-3">
                <div className="flex items-center justify-between"><h3 className="font-semibold">Tempo agora</h3>{w && <ModeBadge mode={w.provenance.mode} />}</div>
                <p className="font-mono text-[13px] text-dim">{coord(point.lat, point.lon)}</p>
                {w ? (
                  <dl className="mt-2 grid grid-cols-2 gap-y-1 [&_dd]:text-right [&_dt]:text-dim">
                    <dt>Temperatura</dt><dd>{w.temperature_c === null ? "sem dado" : `${num(w.temperature_c, 1)} °C`}</dd>
                    <dt>Umidade</dt><dd>{w.humidity_pct === null ? "sem dado" : `${num(w.humidity_pct)}%`}</dd>
                    <dt>Vento</dt><dd>{w.wind_kmh === null ? "sem dado" : `${num(w.wind_kmh, 1)} km/h`}</dd>
                    <dt>Precipitação</dt><dd>{w.precipitation_mm === null ? "sem dado" : `${num(w.precipitation_mm, 1)} mm`}</dd>
                  </dl>
                ) : <p>Indisponível.</p>}
              </div>
              <h3 className="px-3 pt-3 font-semibold">{d.events.length === 1 ? "1 evento" : `${d.events.length} eventos`} na área</h3>
              <EventList events={d.events} selected={selected} onSelect={(e) => select(e.id)}
                extra={(e) => `a ${num((e as Near["events"][number]).distance_km)} km, ${ago(e.occurred_at)}`} />
            </>
          )}</Loaded>
        ) : (
          <EventList events={events ?? []} selected={selected} onSelect={(e) => { select(e.id); setFocus({ lat: e.lat, lon: e.lon }); }} />
        )}
      </Panel>
    </div>
  );
}
