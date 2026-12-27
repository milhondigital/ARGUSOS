"use client";

import { Layers, Moon, Smartphone } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useArgus, type Focus } from "@/context";
import { useApi } from "@/lib/api";
import { CATEGORY, SEVERITY, num } from "@/lib/format";
import type { Category, Device, Severity } from "@/lib/types";
import { EventCard } from "./items";
import { EventGlyph } from "./ui";
import { WorldMap, type WorldMapProps } from "./WorldMap";

const REGIONS: { name: string; at: Focus }[] = [
  { name: "Global", at: { lat: 5, lon: -40, zoom: 1 } },
  { name: "Brasil", at: { lat: -14, lon: -53, zoom: 2.4 } },
  { name: "América do Norte", at: { lat: 40, lon: -98, zoom: 1.9 } },
  { name: "Europa", at: { lat: 50, lon: 12, zoom: 2.8 } },
  { name: "África", at: { lat: 3, lon: 20, zoom: 1.7 } },
  { name: "Oriente Médio", at: { lat: 29, lon: 45, zoom: 3 } },
  { name: "Ásia", at: { lat: 30, lon: 100, zoom: 1.7 } },
  { name: "Oceania", at: { lat: -24, lon: 140, zoom: 2 } },
];
const CATEGORIES = Object.keys(CATEGORY) as Category[];

function Toggle({ on, onChange, icon, label, count }: {
  on: boolean; onChange: () => void; icon: ReactNode; label: string; count?: number;
}) {
  return (
    <label className="flex min-h-8 cursor-pointer items-center gap-2 px-3 hover:bg-raised">
      <span className="grid w-4 place-items-center text-dim">{icon}</span>
      <span className={`flex-1 ${on ? "" : "text-dim"}`}>{label}</span>
      {count !== undefined && <span className="font-mono text-[13px] tabular-nums text-dim">{num(count)}</span>}
      <input type="checkbox" role="switch" checked={on} onChange={onChange} className="peer sr-only" />
      <span aria-hidden className={`relative h-4 w-7 rounded-full border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-volt-ink ${on ? "border-volt bg-volt" : "border-edge bg-void"}`}>
        <span className={`absolute top-0.5 size-2.5 rounded-full transition-[left] ${on ? "left-3.5 bg-white" : "left-0.5 bg-dim"}`} />
      </span>
    </label>
  );
}

/** Mapa com camadas, regiões predefinidas, legenda e cartão do item selecionado. */
export function MapStage({ children, ...map }: Pick<WorldMapProps, "circle" | "onPick"> & { children?: ReactNode }) {
  const { events, focus, setFocus, selected, select } = useArgus();
  const { data: devices } = useApi<Device[]>("/devices");
  const [hidden, setHidden] = useState<Set<Category>>(new Set());
  const [showDevices, setShowDevices] = useState(true);
  const [night, setNight] = useState(true);
  const [layersOpen, setLayersOpen] = useState(false);

  const all = events ?? [];
  const visible = useMemo(() => all.filter((e) => !hidden.has(e.category)), [events, hidden]);
  const located = devices?.filter((d) => d.status === "authorized" && d.lat !== null) ?? [];
  const current = all.find((e) => e.id === selected);
  const toggle = (c: Category) => setHidden((old) => {
    const next = new Set(old);
    if (!next.delete(c)) next.add(c);
    return next;
  });

  return (
    <div className="relative h-full min-h-0 overflow-hidden bg-void">
      <WorldMap {...map} events={visible} devices={showDevices ? located : []} night={night}
        selected={selected} onSelect={select} focus={focus} />

      <div className="pointer-events-none absolute inset-y-3 left-3 flex w-56 flex-col items-start gap-2 [&>*]:pointer-events-auto">
        <button type="button" onClick={() => setLayersOpen(!layersOpen)} aria-expanded={layersOpen}
          className="inline-flex min-h-9 items-center gap-2 border border-edge bg-panel px-3 md:hidden">
          <Layers size={16} /> Camadas
        </button>
        <div className={`${layersOpen ? "block" : "hidden"} max-h-full w-full overflow-auto border border-line bg-panel/95 md:block`}>
          <h2 className="px-3 pb-1 pt-2 font-semibold">Camadas</h2>
          {CATEGORIES.map((c) => (
            <Toggle key={c} on={!hidden.has(c)} onChange={() => toggle(c)} icon={<EventGlyph category={c} />}
              label={CATEGORY[c]} count={all.filter((e) => e.category === c).length} />
          ))}
          <Toggle on={showDevices} onChange={() => setShowDevices(!showDevices)} icon={<Smartphone size={14} />}
            label="Dispositivos" count={located.length} />
          <Toggle on={night} onChange={() => setNight(!night)} icon={<Moon size={14} />} label="Dia e noite" />
          <h2 className="mt-1 border-t border-line px-3 pb-1 pt-2 font-semibold">Regiões</h2>
          <div className="grid grid-cols-2 gap-x-1 px-1.5 pb-2">
            {REGIONS.map((r) => (
              <button key={r.name} type="button" onClick={() => setFocus({ ...r.at })}
                className="min-h-8 px-1.5 text-left text-sm text-dim hover:bg-raised hover:text-ink">{r.name}</button>
            ))}
          </div>
        </div>
      </div>

      <ul aria-label="Legenda de gravidade" className="pointer-events-none absolute bottom-3 left-1/2 hidden -translate-x-1/2 gap-4 bg-panel/85 px-3 py-1 text-sm lg:flex">
        {([1, 2, 3, 4] as Severity[]).map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: SEVERITY[s].color }} />{SEVERITY[s].label}
          </li>
        ))}
      </ul>

      {current && (
        <div className="absolute right-3 top-3 w-72 max-w-[calc(100%-1.5rem)]">
          <EventCard event={current} onClose={() => select(null)} />
        </div>
      )}
      {children}
    </div>
  );
}
