import { CATEGORY } from "./format";
import { MODULES, type ModuleId } from "./modules";
import type { Category } from "./types";

export type Command =
  | { type: "help" | "status" | "clear" | "logout" | "devices" | "monitors" | "verify" }
  | { type: "open"; module: ModuleId }
  | { type: "events"; category?: Category; critical?: boolean }
  | { type: "focus"; lat: number; lon: number }
  | { type: "near"; lat: number; lon: number; km: number }
  | { type: "search" | "intel" | "agent" | "report"; text: string }
  | { type: "error"; text: string };

export const HELP: [string, string][] = [
  ["status", "resumo da operação"],
  ["eventos [tipo]", "eventos recentes, ex.: eventos incendio"],
  ["criticos", "só gravidade alta ou crítica"],
  ["foco <lat> <lon>", "centraliza o mapa"],
  ["perto <lat> <lon> [km]", "eventos e tempo num raio (padrão 500)"],
  ["buscar <tema>", "pesquisa em fontes abertas"],
  ["cruzar <tema>", "cruza fontes, relações e eventos"],
  ["agente <pergunta>", "pergunta ao agente"],
  ["monitores", "ocorrências por monitor"],
  ["dispositivos", "situação das autorizações"],
  ["relatorio <título>", "gera um relatório"],
  ["verificar", "confere a integridade da auditoria"],
  ["abrir <módulo>", MODULES.map((m) => m.id).join(", ")],
  ["limpar", "limpa a tela"],
  ["sair", "encerra a sessão"],
];

export const fold = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const VERBS = HELP.map(([usage]) => usage.split(" ")[0]).concat("ajuda");
const CATEGORY_BY_NAME = new Map(
  Object.entries(CATEGORY).map(([id, label]) => [fold(label), id as Category]),
);
const PLURALS: Record<string, string> = {
  terremotos: "terremoto", incendios: "incendio", tempestades: "tempestade",
  vulcoes: "vulcao", inundacoes: "inundacao", outros: "outro",
};

function point(args: string[]): [number, number] | null {
  const [lat, lon] = args.map((a) => Number(a.replace(/,$/, "").replace(",", ".")));
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? [lat, lon] : null;
}

export function parse(line: string): Command {
  const [verb = "", ...args] = line.trim().split(/\s+/);
  const text = args.join(" ");
  switch (fold(verb)) {
    case "ajuda": case "help": case "?": return { type: "help" };
    case "status": return { type: "status" };
    case "limpar": case "clear": return { type: "clear" };
    case "sair": return { type: "logout" };
    case "dispositivos": return { type: "devices" };
    case "monitores": return { type: "monitors" };
    case "verificar": return { type: "verify" };
    case "criticos": return { type: "events", critical: true };
    case "eventos": {
      if (!text) return { type: "events" };
      const name = fold(text);
      const category = CATEGORY_BY_NAME.get(PLURALS[name] ?? name);
      return category ? { type: "events", category }
        : { type: "error", text: `Tipo desconhecido. Use: ${[...CATEGORY_BY_NAME.keys()].join(", ")}.` };
    }
    case "foco": {
      const p = point(args);
      return p ? { type: "focus", lat: p[0], lon: p[1] }
        : { type: "error", text: "Use: foco <lat> <lon>, ex.: foco -23.55 -46.63" };
    }
    case "perto": {
      const p = point(args);
      const km = args[2] ? Number(args[2].replace(",", ".")) : 500;
      return p && km > 0 && km <= 20000 ? { type: "near", lat: p[0], lon: p[1], km }
        : { type: "error", text: "Use: perto <lat> <lon> [km], ex.: perto -23.55 -46.63 800" };
    }
    case "buscar": return text ? { type: "search", text } : { type: "error", text: "Use: buscar <tema>" };
    case "cruzar": return text ? { type: "intel", text } : { type: "error", text: "Use: cruzar <tema>" };
    case "agente": return text ? { type: "agent", text } : { type: "error", text: "Use: agente <pergunta>" };
    case "relatorio": return text ? { type: "report", text } : { type: "error", text: "Use: relatorio <título>" };
    case "abrir": {
      const target = fold(text);
      const module = target && MODULES.find((m) =>
        [m.id, m.alias, fold(m.label), fold(m.label).replace("argus ", "")].some((n) => n.startsWith(target)));
      return module ? { type: "open", module: module.id }
        : { type: "error", text: `Módulos: ${MODULES.map((m) => m.id).join(", ")}.` };
    }
    default: return { type: "error", text: `Comando “${verb}” não existe. Digite ajuda.` };
  }
}

export function complete(line: string): string {
  const [verb, ...rest] = line.split(" ");
  if (!rest.length) {
    const hits = VERBS.filter((v) => v.startsWith(fold(verb)));
    return verb && hits.length === 1 ? `${hits[0]} ` : line;
  }
  if (fold(verb) === "abrir" && rest[0]) {
    const hits = MODULES.filter((m) => m.id.startsWith(fold(rest[0])));
    return hits.length === 1 ? `abrir ${hits[0].id}` : line;
  }
  return line;
}
