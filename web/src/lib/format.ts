import type { Category, Mode, Severity } from "./types";

export const CATEGORY: Record<Category, string> = {
  earthquake: "Terremoto", wildfire: "Incêndio", storm: "Tempestade",
  volcano: "Vulcão", flood: "Inundação", other: "Outro",
};
export const SEVERITY: Record<Severity, { label: string; color: string }> = {
  1: { label: "Informativo", color: "#7db8ff" },
  2: { label: "Moderado", color: "#fbb315" },
  3: { label: "Alto", color: "#f18a59" },
  4: { label: "Crítico", color: "#f0595a" },
};
export const MODE: Record<Mode, { short: string; long: string }> = {
  simulated: { short: "Simulado", long: "Dado fictício criado para demonstração" },
  live: { short: "Fonte real", long: "Obtido de uma fonte pública real" },
  user: { short: "Usuário", long: "Informado por um usuário ou dispositivo autorizado" },
};

const relative = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto", style: "short" });
export function ago(iso: string, now = Date.now()) {
  const min = Math.round((Date.parse(iso) - now) / 60000);
  if (min > -1) return "agora";
  if (min > -60) return relative.format(min, "minute");
  if (min > -48 * 60) return relative.format(Math.round(min / 60), "hour");
  return relative.format(Math.round(min / 1440), "day");
}
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
export const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
export const coord = (lat: number, lon: number) =>
  `${Math.abs(lat).toFixed(2)}°${lat < 0 ? "S" : "N"} ${Math.abs(lon).toFixed(2)}°${lon < 0 ? "O" : "L"}`;
export const num = (n: number, digits = 0) =>
  n.toLocaleString("pt-BR", { maximumFractionDigits: digits });
