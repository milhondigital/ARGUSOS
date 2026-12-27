import type { ArgusEvent } from "./types";

// Caixas aproximadas [oeste, sul, leste, norte]; a primeira que contém o ponto vence.
const BOXES: [string, number, number, number, number][] = [
  ["América do Sul", -82, -56, -34, 13],
  ["América do Norte e Central", -170, 7, -50, 84],
  ["Europa", -25, 36, 30, 72],
  ["África", -19, -36, 35, 36],
  ["Oriente Médio e Ásia Central", 30, 12, 75, 56],
  ["Oceania", 110, -50, 180, -11],
  ["Ásia e Pacífico", 60, -11, 180, 80],
];

export const regionOf = (lat: number, lon: number) =>
  BOXES.find(([, w, s, e, n]) => lon >= w && lon <= e && lat >= s && lat <= n)?.[0] ?? "Oceanos e outros";

export function activityByRegion(events: ArgusEvent[]) {
  const totals = new Map<string, { name: string; count: number; score: number }>();
  for (const e of events) {
    const name = regionOf(e.lat, e.lon);
    const row = totals.get(name) ?? { name, count: 0, score: 0 };
    row.count++;
    row.score += e.severity;
    totals.set(name, row);
  }
  return [...totals.values()].sort((a, b) => b.score - a.score);
}
