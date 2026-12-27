"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useArgus } from "@/context";
import { api, message } from "@/lib/api";
import { HELP, complete, parse } from "@/lib/commands";
import { CATEGORY, MODE, SEVERITY, ago, coord } from "@/lib/format";
import type {
  AgentReply, ArgusEvent, Device, Intel, Monitor, Near, Report, SearchResult,
} from "@/lib/types";

interface Line { id: number; kind: "in" | "out" | "error"; text: string }

const eventLine = (e: ArgusEvent) =>
  `[${MODE[e.provenance.mode].short}] ${SEVERITY[e.severity].label.padEnd(11)} ${e.title} (${ago(e.occurred_at)})`;

export function Terminal() {
  const argus = useArgus();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([
    { id: 0, kind: "out", text: "Terminal ARGUS. Digite ajuda para ver os comandos." },
  ]);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const history = useRef<string[]>([]);
  const cursor = useRef(0);
  const nextId = useRef(1);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { log.current?.scrollTo(0, log.current.scrollHeight); }, [lines, open]);

  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
        input.current?.focus();
      }
    };
    addEventListener("keydown", shortcut);
    return () => removeEventListener("keydown", shortcut);
  }, []);

  const print = (kind: Line["kind"], ...texts: string[]) =>
    setLines((l) => [...l, ...texts.map((text) => ({ id: nextId.current++, kind, text }))].slice(-400));

  async function execute(line: string) {
    const c = parse(line);
    const { events, connectors, user } = argus;
    switch (c.type) {
      case "help":
        return print("out", ...HELP.map(([u, d]) => `${u.padEnd(24)} ${d}`),
          "Setas repetem comandos, Tab completa e Ctrl+K abre o terminal.");
      case "clear": return setLines([]);
      case "logout": return argus.logout();
      case "error": return print("error", c.text);
      case "open":
        argus.go(c.module);
        return print("out", `Abrindo ${c.module}.`);
      case "status": {
        const live = connectors?.filter((x) => x.enabled) ?? [];
        return print("out",
          `Usuário:   ${user.name}`,
          `Eventos:   ${events?.length ?? 0}, sendo ${events?.filter((e) => e.severity === 4).length ?? 0} críticos`,
          `Fontes:    ${live.length ? live.map((x) => x.name).join(", ") : "nenhuma real ligada; dados simulados"}`,
          `Agente:    ${argus.config.agent_mode === "claude" ? "Claude" : "respostas por regras, sem IA"}`,
          ...argus.eventErrors.map((e) => `Falha:     ${e}`));
      }
      case "events": {
        const hits = (events ?? []).filter((e) =>
          (!c.category || e.category === c.category) && (!c.critical || e.severity >= 3));
        const what = c.category ? CATEGORY[c.category].toLowerCase() : c.critical ? "gravidade alta ou crítica" : "todos os tipos";
        return print("out", `${hits.length} eventos (${what})`, ...hits.slice(0, 12).map(eventLine));
      }
      case "focus":
        if (argus.module !== "map") argus.go("dashboard");
        argus.setFocus({ lat: c.lat, lon: c.lon });
        return print("out", `Mapa em ${coord(c.lat, c.lon)}.`);
      case "near": {
        const r = await api.get<Near>(`/geo/near?lat=${c.lat}&lon=${c.lon}&radius_km=${c.km}`);
        argus.setFocus({ lat: c.lat, lon: c.lon });
        const w = r.weather;
        if (w) print("out", `[${MODE[w.provenance.mode].short}] Tempo: ${w.temperature_c ?? "?"} °C, umidade ${w.humidity_pct ?? "?"}%, vento ${w.wind_kmh ?? "?"} km/h`);
        print("out", `${r.events.length} eventos em ${c.km} km`,
          ...r.events.slice(0, 12).map((e) => `${String(e.distance_km).padStart(5)} km  ${eventLine(e)}`));
        return r.errors.length ? print("error", ...r.errors) : undefined;
      }
      case "search": {
        const r = await api.post<{ results: SearchResult[]; errors: string[] }>(
          "/search", { query: c.text, purpose: "pesquisa" });
        print("out", `${r.results.length} resultados`, ...r.results.slice(0, 10).map((x) =>
          `[${MODE[x.provenance.mode].short}] ${x.title}${x.provenance.url ? `\n    ${x.provenance.url}` : ""}`));
        return r.errors.length ? print("error", ...r.errors) : undefined;
      }
      case "intel": {
        const r = await api.post<Intel>("/intel", { topic: c.text, purpose: "pesquisa" });
        print("out", `${r.results.length} resultados, ${r.links.length} entidades coincidentes, ${r.events.length} eventos`,
          ...r.links.slice(0, 8).map((l) => `${l.entity.label}: citada em ${l.result_ids.length} resultado(s)`));
        return r.errors.length ? print("error", ...r.errors) : undefined;
      }
      case "agent": {
        const r = await api.post<AgentReply>("/agent", { messages: [{ role: "user", text: c.text }] });
        return print("out", ...r.text.split("\n"));
      }
      case "devices": {
        const label = { authorized: "autorizado", pending: "pendente", expired: "expirado", revoked: "revogado" };
        const r = await api.get<Device[]>("/devices");
        return print("out", ...r.map((d) => `[${MODE[d.mode].short}] ${label[d.status].padEnd(11)} ${d.name}`));
      }
      case "monitors": {
        const r = await api.get<{ monitors: Monitor[] }>("/monitors");
        return print("out", ...r.monitors.map((m) =>
          `${m.kind === "events" ? String(m.matches.length).padStart(4) : "   -"}  ${m.name}`));
      }
      case "report": {
        const r = await api.post<Report>("/reports", { title: c.text });
        argus.go("reports");
        return print("out", `Relatório “${r.title}” criado${r.contains_simulated ? ", com dados simulados" : ""}.`);
      }
      case "verify": {
        const r = await api.get<{ valid: boolean; checked: number; broken_at: number | null }>("/audit/verify");
        return r.valid ? print("out", `Cadeia íntegra: ${r.checked} registros conferidos.`)
          : print("error", `Cadeia rompida no registro ${r.broken_at}.`);
      }
    }
  }

  async function submit() {
    const line = value.trim();
    if (!line || busy) return;
    setOpen(true);
    print("in", line);
    history.current.push(line);
    cursor.current = history.current.length;
    setValue("");
    setBusy(true);
    try { await execute(line); } catch (e) { print("error", message(e)); } finally { setBusy(false); }
  }

  return (
    <section aria-label="Terminal de comandos" className="shrink-0 border-t border-edge bg-panel font-mono text-[13px]">
      {open && (
        <div ref={log} role="log" className="h-44 overflow-auto px-3 py-2">
          {lines.map((l) => (
            <div key={l.id} className={`whitespace-pre-wrap break-words ${l.kind === "error" ? "text-critical" : l.kind === "in" ? "text-volt-ink" : ""}`}>
              {l.kind === "in" ? `> ${l.text}` : l.kind === "error" ? `Erro: ${l.text}` : l.text}
            </div>
          ))}
          {busy && <div className="text-dim">Executando…</div>}
        </div>
      )}
      <div className={`flex items-center gap-2 pl-3 ${open ? "border-t border-line" : ""}`}>
        <span className="text-volt-ink" aria-hidden>&gt;</span>
        <input ref={input} value={value} aria-label="Comando" autoComplete="off" autoCapitalize="none" spellCheck={false}
          placeholder="Digite um comando, ex.: criticos ou cruzar portos"
          className="h-11 min-w-0 flex-1 bg-transparent outline-none placeholder:text-dim"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
            else if (e.key === "Tab" && value && complete(value) !== value) { e.preventDefault(); setValue(complete(value)); }
            else if (e.key === "Escape") setOpen(false);
            else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && history.current.length) {
              e.preventDefault();
              cursor.current = Math.min(history.current.length, Math.max(0, cursor.current + (e.key === "ArrowUp" ? -1 : 1)));
              setValue(history.current[cursor.current] ?? "");
            }
          }} />
        <kbd className="hidden text-xs text-dim md:inline">Ctrl K</kbd>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
          aria-label={open ? "Recolher terminal" : "Expandir terminal"} className="grid size-11 place-items-center text-dim hover:text-ink">
          {open ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
      </div>
    </section>
  );
}
