"use client";

import {
  geoArea, geoCentroid, geoCircle, geoDistance, geoEquirectangular, geoGraticule10, geoOrthographic, geoPath,
  type GeoPermissibleObjects,
} from "d3-geo";
import { Globe2, Map as MapIcon, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { Focus } from "@/context";
import { CATEGORY, SEVERITY, ago, coord } from "@/lib/format";
import type { ArgusEvent, Device } from "@/lib/types";
import { SHAPES } from "./ui";

interface World {
  land: GeoPermissibleObjects;
  borders: GeoPermissibleObjects;
  labels: { name: string; at: [number, number]; area: number }[];
}
type Atlas = Topology<{ countries: GeometryCollection; land: GeometryCollection }>;

const load = (raw: unknown): World => {
  const atlas = raw as Atlas;
  const labels = feature(atlas, atlas.objects.countries).features.flatMap((f) => {
    const code = LABELLED[String(f.id)];
    if (!code) return [];
    // Usa só o maior polígono, para territórios distantes não deslocarem o nome.
    const parts: GeoPermissibleObjects[] = f.geometry.type === "MultiPolygon"
      ? f.geometry.coordinates.map((coordinates) => ({ type: "Polygon", coordinates }))
      : [f.geometry];
    const main = parts.reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
    return [{ name: countryName.of(code) ?? code, at: geoCentroid(main), area: geoArea(main) }];
  }).sort((a, b) => b.area - a.area);
  return {
    land: feature(atlas, atlas.objects.land),
    labels,
    borders: mesh(atlas, atlas.objects.countries, (a, b) => a !== b),
  };
};
let coarse: Promise<World> | null = null;
let fine: Promise<World> | null = null;
const loadCoarse = () => (coarse ??= import("world-atlas/countries-110m.json").then((m) => load(m.default)));
const loadFine = () => (fine ??= import("world-atlas/countries-50m.json").then((m) => load(m.default)));

// Países com espaço para rótulo: código numérico ISO → alfa-2, que o Intl traduz.
const LABELLED: Record<string, string> = {
  "076": "BR", "032": "AR", "152": "CL", "604": "PE", "170": "CO", "862": "VE", "068": "BO", "600": "PY",
  "858": "UY", "218": "EC", "484": "MX", "840": "US", "124": "CA", "304": "GL", "192": "CU", "724": "ES",
  "620": "PT", "250": "FR", "826": "GB", "372": "IE", "276": "DE", "380": "IT", "616": "PL", "804": "UA",
  "752": "SE", "578": "NO", "246": "FI", "352": "IS", "642": "RO", "300": "GR", "792": "TR", "643": "RU",
  "398": "KZ", "156": "CN", "496": "MN", "392": "JP", "410": "KR", "356": "IN", "586": "PK", "004": "AF",
  "364": "IR", "368": "IQ", "682": "SA", "887": "YE", "818": "EG", "434": "LY", "012": "DZ", "504": "MA",
  "478": "MR", "466": "ML", "562": "NE", "148": "TD", "729": "SD", "231": "ET", "404": "KE", "834": "TZ",
  "180": "CD", "024": "AO", "508": "MZ", "710": "ZA", "516": "NA", "072": "BW", "566": "NG", "450": "MG",
  "104": "MM", "764": "TH", "704": "VN", "360": "ID", "608": "PH", "598": "PG", "036": "AU", "554": "NZ",
};
const countryName = new Intl.DisplayNames("pt-BR", { type: "region" });

const GRATICULE = geoGraticule10();
const DEG = 180 / Math.PI;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wrap = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** Ponto onde o Sol está a pino (aproximação com erro menor que 1°). */
export function subsolar(date: Date): [number, number] {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const day = (date.getTime() - start) / 86400000;
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60;
  const b = (2 * Math.PI * (day - 81)) / 365;
  const equation = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  return [wrap(-15 * (hours - 12 + equation / 60)), 23.44 * Math.sin(b)];
}

export interface WorldMapProps {
  events?: ArgusEvent[];
  devices?: Device[];
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  onPick?: (lat: number, lon: number) => void;
  circle?: { lat: number; lon: number; km: number } | null;
  focus?: Focus | null;
  decorative?: boolean;
  night?: boolean;
  start?: Focus;
}

export function WorldMap(props: WorldMapProps) {
  const { focus, decorative = false } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [flat, setFlat] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; event?: ArgusEvent; device?: Device } | null>(null);

  // O laço de desenho lê sempre as props atuais sem ser recriado.
  const live = useRef({ ...props, flat });
  live.current = { ...props, flat };
  const start = props.start ?? { lat: -12, lon: -52, zoom: 1 };
  const view = useRef({ lon: start.lon, lat: start.lat, zoom: start.zoom ?? 1 });
  const target = useRef<{ lon: number; lat: number; zoom: number } | null>(null);
  const spinning = useRef(true);
  const dirty = useRef(true);
  dirty.current = true;

  useEffect(() => {
    if (!focus) return;
    spinning.current = false;
    target.current = { lon: focus.lon, lat: focus.lat, zoom: focus.zoom ?? Math.max(view.current.zoom, 2.4) };
  }, [focus]);

  const zoomBy = (factor: number) => {
    spinning.current = false;
    target.current = null;
    view.current.zoom = clamp(view.current.zoom * factor, 0.8, 24);
    dirty.current = true;
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const box = wrapRef.current!;
    const ctx = canvas.getContext("2d")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sphere = geoOrthographic().clipAngle(90).precision(0.4);
    const plane = geoEquirectangular().precision(0.4);
    const paths = Object.fromEntries(
      Object.entries(SHAPES).map(([k, d]) => [k, new Path2D(d)]),
    ) as Record<string, Path2D>;
    let low: World | null = null;
    let high: World | null = null;
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;
    let disposed = false;

    loadCoarse().then((w) => { low = w; dirty.current = true; });

    const observer = new ResizeObserver(() => {
      const ratio = Math.min(devicePixelRatio, 2);
      width = box.clientWidth;
      height = box.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      dirty.current = true;
    });
    observer.observe(box);

    const radius = () => Math.min(width, height) * 0.44;
    const project = () => {
      const { lon, lat, zoom } = view.current;
      if (live.current.flat) {
        const base = Math.max(width / (2 * Math.PI), height / Math.PI);
        return plane.scale(base * zoom).rotate([-lon, 0]).center([0, lat]).translate([width / 2, height / 2]);
      }
      return sphere.scale(radius() * zoom).rotate([-lon, -lat]).translate([width / 2, height / 2]);
    };
    const place = (lat: number, lon: number): [number, number] | null => {
      if (!live.current.flat && geoDistance([lon, lat], [view.current.lon, view.current.lat]) > Math.PI / 2 - 0.02) return null;
      const p = (live.current.flat ? plane : sphere)([lon, lat]);
      return p && p[0] > -20 && p[1] > -20 && p[0] < width + 20 && p[1] < height + 20 ? p : null;
    };

    const draw = (time: number) => {
      const { events = [], devices = [], selected, circle, flat: isFlat } = live.current;
      const projection = project();
      const path = geoPath(projection, ctx);
      const [cx, cy] = [width / 2, height / 2];
      ctx.clearRect(0, 0, width, height);

      if (!isFlat) {
        const r = projection.scale();
        const halo = ctx.createRadialGradient(cx, cy, r * 0.98, cx, cy, r * 1.16);
        halo.addColorStop(0, "rgba(51,140,237,0.42)");
        halo.addColorStop(0.35, "rgba(51,140,237,0.12)");
        halo.addColorStop(1, "rgba(51,140,237,0)");
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, width, height);
      }
      const fill = (object: GeoPermissibleObjects, color: string) => {
        ctx.beginPath(); path(object); ctx.fillStyle = color; ctx.fill();
      };
      const stroke = (object: GeoPermissibleObjects, color: string, w: number) => {
        ctx.beginPath(); path(object); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
      };
      if (isFlat) { ctx.fillStyle = "#060b13"; ctx.fillRect(0, 0, width, height); }
      else fill({ type: "Sphere" }, "#060b13");
      stroke(GRATICULE, "rgba(80,120,170,0.16)", 0.6);

      const detailed = view.current.zoom > 2.2;
      if (detailed && !high) loadFine().then((w) => { high = w; dirty.current = true; });
      const world = detailed && high && !dragging() ? high : low;
      if (world) {
        fill(world.land, "#233146");
        stroke(world.land, "#4b7db6", 0.7);
        stroke(world.borders, "rgba(140,165,195,0.28)", 0.5);
      }
      if (live.current.night !== false) {
        const [sunLon, sunLat] = subsolar(new Date());
        fill(geoCircle().center([sunLon + 180, -sunLat]).radius(90)(), "rgba(2,4,8,0.5)");
      }
      if (world && !live.current.decorative) {
        ctx.font = '500 11px "IBM Plex Sans Condensed", sans-serif';
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(180,196,216,0.72)";
        const used: [number, number, number][] = [];
        const scale = projection.scale();
        for (const label of world.labels) {
          const w = ctx.measureText(label.name).width;
          if (Math.sqrt(label.area) * scale < w * 0.9) continue;
          const p = place(label.at[1], label.at[0]);
          if (!p || used.some(([x, y, uw]) => Math.abs(x - p[0]) < (uw + w) / 2 + 6 && Math.abs(y - p[1]) < 14)) continue;
          used.push([p[0], p[1], w]);
          ctx.fillText(label.name, p[0], p[1] + 4);
        }
      }
      if (!isFlat) stroke({ type: "Sphere" }, "rgba(125,184,255,0.55)", 1);

      if (circle) {
        const ring = geoCircle().center([circle.lon, circle.lat]).radius((circle.km / 6371) * DEG)();
        fill(ring, "rgba(51,140,237,0.14)");
        stroke(ring, "#7db8ff", 1.5);
        const p = place(circle.lat, circle.lon);
        if (p) {
          ctx.beginPath();
          ctx.moveTo(p[0] - 7, p[1]); ctx.lineTo(p[0] + 7, p[1]);
          ctx.moveTo(p[0], p[1] - 7); ctx.lineTo(p[0], p[1] + 7);
          ctx.strokeStyle = "#e8edf4"; ctx.lineWidth = 1.5; ctx.stroke();
        }
      }

      for (const e of [...events].sort((a, b) => a.severity - b.severity)) {
        const p = place(e.lat, e.lon);
        if (!p) continue;
        const color = SEVERITY[e.severity].color;
        const active = e.id === selected;
        if (e.severity === 4 && !still) {
          const phase = (time / 1800) % 1;
          ctx.beginPath(); ctx.arc(p[0], p[1], 7 + phase * 18, 0, 7);
          ctx.globalAlpha = 1 - phase; ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.save();
        ctx.translate(p[0], p[1]);
        const size = 0.62 + e.severity * 0.16 + (active ? 0.3 : 0);
        ctx.scale(size, size);
        ctx.strokeStyle = "#05070a"; ctx.lineWidth = 3; ctx.stroke(paths[e.category]);
        ctx.fillStyle = color; ctx.fill(paths[e.category]);
        ctx.restore();
        if (active) {
          ctx.beginPath(); ctx.arc(p[0], p[1], 15, 0, 7);
          ctx.strokeStyle = "#e8edf4"; ctx.lineWidth = 1.5; ctx.stroke();
        }
      }
      for (const d of devices) {
        if (d.lat === null || d.lon === null) continue;
        const p = place(d.lat, d.lon);
        if (!p) continue;
        ctx.strokeStyle = "#e8edf4"; ctx.lineWidth = 1.5;
        ctx.strokeRect(p[0] - 5, p[1] - 5, 10, 10);
        ctx.fillStyle = "#e8edf4"; ctx.fillRect(p[0] - 1.5, p[1] - 1.5, 3, 3);
      }
    };

    const tick = (time: number) => {
      if (disposed) return;
      frame = requestAnimationFrame(tick);
      const elapsed = Math.min(time - last, 100);
      if (elapsed < 30 && !pointers.size) return; // ~30 quadros por segundo bastam
      last = time;
      const v = view.current;
      const t = target.current;
      if (t) {
        const k = still ? 1 : 1 - Math.exp(-elapsed / 180);
        const dLon = wrap(t.lon - v.lon);
        v.lon = wrap(v.lon + dLon * k); v.lat += (t.lat - v.lat) * k; v.zoom += (t.zoom - v.zoom) * k;
        if (Math.abs(dLon) + Math.abs(t.lat - v.lat) + Math.abs(t.zoom - v.zoom) < 0.02) target.current = null;
        dirty.current = true;
      } else if (spinning.current && !still && !pointers.size) {
        v.lon = wrap(v.lon + elapsed * 0.0022);
        dirty.current = true;
      }
      const pulsing = !still && live.current.events?.some((e) => e.severity === 4);
      if ((dirty.current || pulsing) && width && height) { dirty.current = false; draw(time); }
    };

    // Interação ---------------------------------------------------------------
    const pointers = new Map<number, { x: number; y: number }>();
    const dragging = () => pointers.size > 0;
    let moved = 0;
    let pinch = 0;

    const nearest = (x: number, y: number) => {
      let best: { d: number; event?: ArgusEvent; device?: Device; x: number; y: number } | null = null;
      const consider = (lat: number, lon: number, item: { event?: ArgusEvent; device?: Device }) => {
        const p = place(lat, lon);
        if (!p) return;
        const d = Math.hypot(p[0] - x, p[1] - y);
        if (d < 18 && (!best || d < best.d)) best = { d, x: p[0], y: p[1], ...item };
      };
      live.current.events?.forEach((e) => consider(e.lat, e.lon, { event: e }));
      live.current.devices?.forEach((d) => d.lat !== null && d.lon !== null && consider(d.lat, d.lon, { device: d }));
      return best as { event?: ArgusEvent; device?: Device; x: number; y: number } | null;
    };
    const local = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, local(e));
      if (pointers.size === 1) moved = 0;
      pinch = 0;
      target.current = null;
    };
    const move = (e: PointerEvent) => {
      const p = local(e);
      const before = pointers.get(e.pointerId);
      if (!before) {
        const hit = nearest(p.x, p.y);
        setHover(hit);
        canvas.style.cursor = hit ? "pointer" : live.current.onPick ? "crosshair" : "grab";
        return;
      }
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) view.current.zoom = clamp(view.current.zoom * (d / pinch), 0.8, 24);
        pinch = d;
        moved = 99;
      } else {
        const dx = p.x - before.x;
        const dy = p.y - before.y;
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved > 4) {
          setHover(null);
          const k = DEG / project().scale();
          view.current.lon = wrap(view.current.lon - dx * k);
          view.current.lat = clamp(view.current.lat + dy * k, -89, 89);
        }
      }
      if (moved > 4) spinning.current = false;
      dirty.current = true;
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      pinch = 0;
      dirty.current = true;
      if (e.type !== "pointerup" || moved > 4 || pointers.size) return;
      const p = local(e);
      const hit = nearest(p.x, p.y);
      if (hit?.event && live.current.onSelect) {
        spinning.current = false;
        live.current.onSelect(hit.event.id);
        setHover(hit);
        return;
      }
      if (live.current.onPick) {
        const inside = live.current.flat || Math.hypot(p.x - width / 2, p.y - height / 2) < project().scale();
        const at = inside ? project().invert?.([p.x, p.y]) : null;
        if (at && Math.abs(at[1]) <= 90) { spinning.current = false; live.current.onPick(at[1], wrap(at[0])); return; }
      }
      live.current.onSelect?.(null);
    };
    const leave = () => setHover(null);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    if (!live.current.decorative) {
      canvas.addEventListener("pointerdown", down);
      canvas.addEventListener("pointermove", move);
      canvas.addEventListener("pointerup", up);
      canvas.addEventListener("pointercancel", up);
      canvas.addEventListener("pointerleave", leave);
      canvas.addEventListener("wheel", wheel, { passive: false });
    }
    frame = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("wheel", wheel);
    };
  }, []);

  const keys = (e: React.KeyboardEvent) => {
    const step = 12 / view.current.zoom;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => { view.current.lon = wrap(view.current.lon - step); },
      ArrowRight: () => { view.current.lon = wrap(view.current.lon + step); },
      ArrowUp: () => { view.current.lat = clamp(view.current.lat + step, -89, 89); },
      ArrowDown: () => { view.current.lat = clamp(view.current.lat - step, -89, 89); },
      "+": () => zoomBy(1.4), "=": () => zoomBy(1.4), "-": () => zoomBy(1 / 1.4),
    };
    if (!moves[e.key]) return;
    e.preventDefault();
    spinning.current = false;
    target.current = null;
    moves[e.key]();
    dirty.current = true;
  };

  if (decorative) {
    return (
      <div ref={wrapRef} className="absolute inset-0 overflow-hidden" aria-hidden>
        <canvas ref={canvasRef} className="size-full" />
      </div>
    );
  }
  const control = "grid size-9 place-items-center border-edge bg-panel hover:bg-raised";
  return (
    <div ref={wrapRef} className="absolute inset-0 overflow-hidden">
      <canvas ref={canvasRef} tabIndex={0} onKeyDown={keys} role="application"
        className="size-full touch-none -outline-offset-2"
        aria-label="Mapa-múndi. Setas movem, mais e menos controlam o zoom. Os eventos também estão na lista ao lado." />
      <div className="absolute bottom-3 right-3 flex flex-col divide-y divide-edge border border-edge">
        <button type="button" className={control} onClick={() => zoomBy(1.5)} aria-label="Aproximar"><Plus size={16} /></button>
        <button type="button" className={control} onClick={() => zoomBy(1 / 1.5)} aria-label="Afastar"><Minus size={16} /></button>
        <button type="button" className={control} onClick={() => setFlat(!flat)}
          aria-label={flat ? "Ver como globo" : "Ver como mapa plano"} title={flat ? "Globo" : "Mapa plano"}>
          {flat ? <Globe2 size={16} /> : <MapIcon size={16} />}
        </button>
      </div>
      {hover && (hover.event || hover.device) && (
        <div className="pointer-events-none absolute z-10 w-max max-w-64 border border-edge bg-panel px-2.5 py-1.5 text-sm"
          style={{
            left: clamp(hover.x, 130, Math.max(130, (wrapRef.current?.clientWidth ?? 0) - 130)), top: hover.y,
            transform: `translate(-50%, ${hover.y < 110 ? "18px" : "calc(-100% - 16px)"})`,
          }}>
          {hover.event ? (
            <>
              <strong className="block font-semibold">{hover.event.title}</strong>
              <span className="text-dim">
                {CATEGORY[hover.event.category]}, {SEVERITY[hover.event.severity].label.toLowerCase()}, {ago(hover.event.occurred_at)}
              </span>
              {hover.event.provenance.mode === "simulated" && <span className="block text-warn">Dado simulado</span>}
            </>
          ) : hover.device && (
            <>
              <strong className="block font-semibold">{hover.device.name}</strong>
              <span className="text-dim">Dispositivo autorizado, {coord(hover.device.lat!, hover.device.lon!)}</span>
              {hover.device.mode === "simulated" && <span className="block text-warn">Dado simulado</span>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
