/**
 * Backend de mentira para a prévia estática. Serve um retrato dos dados simulados do backend
 * real e guarda as mudanças só em memória. Não faz parte do produto.
 */
import { CATEGORY, SEVERITY } from "@/lib/format";
import type {
  ArgusEvent, AuditEvent, Connector, Device, Entity, ImageAnalysis, Monitor, Relation, Report, Role,
  SearchResult, TelemetryPoint,
} from "@/lib/types";
import raw from "./snapshot.json";

// Desloca as datas para que o retrato pareça recém-tirado.
const shift = Date.now() - Date.parse(raw.captured_at);
const fresh = <T,>(value: unknown): T => JSON.parse(JSON.stringify(value), (_, v) =>
  typeof v === "string" && /^20\d\d-\d\d-\d\dT/.test(v) ? new Date(Date.parse(v) + shift).toISOString() : v) as T;

const db = {
  events: fresh<ArgusEvent[]>(raw.events), news: fresh<SearchResult[]>(raw.news),
  entities: fresh<Entity[]>(raw.graph.entities), relations: fresh<Relation[]>(raw.graph.relations),
  monitors: fresh<Monitor[]>(raw.monitors), devices: fresh<Device[]>(raw.devices),
  connectors: fresh<Connector[]>(raw.connectors), telemetry: fresh<Record<string, { points: TelemetryPoint[] }>>(raw.telemetry),
  reports: [] as Report[], audit: [] as AuditEvent[],
};
const NAMES: Record<Role, string> = { viewer: "Observador (demo)", analyst: "Analista (demo)", admin: "Administrador (demo)" };
const PERMISSIONS: Record<Role, string[]> = {
  viewer: ["read"], analyst: ["read", "search", "image", "agent", "write"],
  admin: ["read", "search", "image", "agent", "write", "admin"],
};

class Refused extends Error { constructor(readonly status: number, message: string) { super(message); } }
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const terms = (s: string) => fold(s).split(/[^a-z0-9]+/).filter((t) => t.length > 2);
const simulated = { mode: "simulated" as const, source: "Gerador ARGUS", url: null, retrieved_at: now() };

function km(a: number, b: number, c: number, d: number) {
  const r = Math.PI / 180;
  const h = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const matches = (m: Monitor, e: ArgusEvent) =>
  m.kind === "events" && (!m.category || m.category === e.category) && e.severity >= m.min_severity
  && fold(e.title).includes(fold(m.keyword))
  && (m.radius_km === null || km(m.center_lat!, m.center_lon!, e.lat, e.lon) <= m.radius_km);
function find(query: string) {
  if (/[\w.+-]+@[\w-]+\.\w+|\d{3}\.\d{3}\.\d{3}-?\d{2}/.test(query)) {
    throw new Refused(422, "A consulta parece conter um dado pessoal. O ARGUS pesquisa temas, organizações e eventos.");
  }
  const wanted = terms(query).map((t) => t.replace(/s$/, ""));
  return db.news.filter((r) => wanted.some((t) => fold(`${r.title} ${r.snippet}`).includes(t)));
}

async function audit(role: Role, action: string, target: string, detail: Record<string, unknown> = {}) {
  const last = db.audit[0];
  const text = JSON.stringify([last?.hash, action, target, detail, Date.now()]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  db.audit.unshift({ seq: (last?.seq ?? 0) + 1, at: now(), actor_id: role, actor_name: NAMES[role], action, target, detail, hash });
}

async function agent(role: Role, question: string) {
  const q = fold(question);
  const reply = async (tool: string, text: string) => {
    await audit(role, "agent.tool", tool);
    return { text, tools: [tool], mode: "demo" };
  };
  if (/dispositivo|sensor/.test(q)) {
    return reply("list_devices", `Há ${db.devices.length} dispositivos cadastrados, ${db.devices.filter((d) => d.status === "authorized").length} com autorização vigente.`);
  }
  if (/relac|vinculo|ligac/.test(q)) {
    const name = (x: string) => db.entities.find((e) => e.id === x)?.label;
    return reply("get_relations", `O mapa tem ${db.entities.length} entidades:\n${db.relations.slice(0, 8).map((r) => `- ${name(r.source_id)} ${r.label} ${name(r.target_id)}`).join("\n")}`);
  }
  const search = /(?:pesquis|busc|procur)\w*\s+(?:por\s+|sobre\s+)?(.+)/.exec(q);
  if (search) {
    const hits = find(search[1]);
    return reply("search_sources", hits.length ? `Encontrei:\n${hits.map((h) => `- ${h.title} (${h.provenance.source})`).join("\n")}` : "Nenhum resultado.");
  }
  const category = (Object.keys(CATEGORY) as ArgusEvent["category"][]).find((c) => q.includes(fold(CATEGORY[c]).slice(0, 6)));
  if (category || /evento|situac|resumo|critic|grave|alerta/.test(q)) {
    const floor = /critic/.test(q) ? 4 : /grave|alerta/.test(q) ? 3 : 1;
    const hits = db.events.filter((e) => e.severity >= floor && (!category || e.category === category));
    return reply("list_events", `${hits.length} eventos (dados simulados). Mais recentes:\n${hits.slice(0, 6).map((e) => `- [${SEVERITY[e.severity].label}] ${e.title}`).join("\n")}`);
  }
  return { text: "Neste modo eu respondo por regras, sem IA. Experimente: “eventos críticos”, “pesquisar portos”, “relações” ou “dispositivos”.", tools: [], mode: "demo" };
}

async function handle(method: string, path: string, query: URLSearchParams, body: any, role: Role | null): Promise<unknown> {
  if (path === "config") return { backend: "demo", agent_mode: "demo", preview: true };
  if (path === "auth/demo") return { token: body.role };
  if (!role) throw new Refused(401, "Sessão necessária.");
  const need = (p: string) => { if (!PERMISSIONS[role].includes(p)) throw new Refused(403, "Seu perfil não tem essa permissão."); };
  const [root, key, action] = path.split("/");
  const created = async (table: { id: string }[], row: object, name: string, detail: object) => {
    const full = { id: id(), created_at: now(), created_by: role, mode: "user", ...row };
    table.unshift(full as never);
    await audit(role, name, full.id, detail as Record<string, unknown>);
    return full;
  };
  const drop = (table: { id: string }[]) => {
    const i = table.findIndex((r) => r.id === key);
    if (i < 0) throw new Refused(404, "Registro não encontrado.");
    return table.splice(i, 1)[0];
  };

  switch (root) {
    case "me": return { id: role, name: NAMES[role], role, permissions: PERMISSIONS[role] };
    case "events": return { events: db.events, errors: [] };
    case "news": return { results: db.news, errors: [] };
    case "graph": return { entities: [...db.entities], relations: [...db.relations] };
    case "connectors":
      if (method === "GET") return db.connectors;
      throw new Refused(422, "Esta prévia não tem servidor para consultar fontes reais. Rode o ARGUS OS para ligá-las.");
    case "geo": {
      const [lat, lon, radius] = ["lat", "lon", "radius_km"].map((k) => Number(query.get(k)));
      const wave = Math.sin(lat * 3 + lon);
      return {
        events: db.events.map((e) => ({ ...e, distance_km: Math.round(km(lat, lon, e.lat, e.lon)) }))
          .filter((e) => e.distance_km <= radius).sort((a, b) => a.distance_km - b.distance_km),
        weather: { temperature_c: 30 - Math.abs(lat) * 0.55 + wave * 3, humidity_pct: 65 + wave * 25, wind_kmh: 18 + wave * 12, precipitation_mm: Math.max(0, wave * 3), provenance: simulated },
        errors: [],
      };
    }
    case "search": {
      need("search");
      const results = find(body.query);
      await audit(role, "search.run", body.query, { purpose: body.purpose });
      return { results, errors: [] };
    }
    case "intel": {
      need("search");
      const results = find(body.topic);
      await audit(role, "intel.cross", body.topic, { purpose: body.purpose });
      const wanted = terms(body.topic);
      const hit = (label: string) => terms(label).some((t) => wanted.includes(t));
      const links = db.entities.flatMap((entity) => {
        const found = results.filter((r) => fold(`${r.title} ${r.snippet}`).includes(fold(entity.label)));
        return found.length || hit(entity.label)
          ? [{ entity, matches_topic: hit(entity.label), result_ids: found.map((r) => r.id), sources: [...new Set(found.map((r) => r.provenance.source))] }] : [];
      });
      const ids = new Set(links.map((l) => l.entity.id));
      const name = (x: string) => db.entities.find((e) => e.id === x)?.label ?? "?";
      return {
        results, links, errors: [], events: db.events.filter((e) => hit(e.title)).slice(0, 20),
        relations: db.relations.filter((r) => ids.has(r.source_id) || ids.has(r.target_id))
          .map((r) => ({ ...r, source_label: name(r.source_id), target_label: name(r.target_id) })),
      };
    }
    case "monitors": {
      if (action === "check") {
        const m = db.monitors.find((x) => x.id === key)!;
        return m.kind === "domain" ? { domain: { ...fresh<object>(raw.domain), domain: m.keyword } } : { news: find(m.keyword), errors: [] };
      }
      if (method === "GET") return { monitors: db.monitors.map((m) => ({ ...m, matches: db.events.filter((e) => matches(m, e)).map((e) => e.id) })), errors: [] };
      need("write");
      if (method === "DELETE") { drop(db.monitors); return audit(role, "monitor.delete", key); }
      if (body.kind === "domain" && !/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(body.keyword)) throw new Refused(422, "Informe um domínio válido, como exemplo.com.br.");
      if (![0, 3].includes([body.center_lat, body.center_lon, body.radius_km].filter((v) => v === null).length)) throw new Refused(422, "Informe latitude, longitude e raio juntos.");
      return created(db.monitors, body, "monitor.create", { name: body.name });
    }
    case "entities":
      need("write");
      if (method === "DELETE") {
        drop(db.entities);
        db.relations = db.relations.filter((r) => r.source_id !== key && r.target_id !== key);
        return audit(role, "entity.delete", key);
      }
      return created(db.entities, { notes: "", ...body }, "entity.create", { label: body.label });
    case "relations":
      need("write");
      if (body.source_id === body.target_id) throw new Refused(422, "Escolha duas entidades diferentes.");
      return created(db.relations, body, "relation.create", { label: body.label });
    case "devices": {
      if (!key) {
        if (method === "GET") return [...db.devices];
        need("write");
        return created(db.devices, { ...body, lat: null, lon: null, status: "pending" }, "device.register", { name: body.name });
      }
      const device = db.devices.find((d) => d.id === key)!;
      if (action === "telemetry") {
        await audit(role, "device.read", key, { name: device.name });
        return { points: db.telemetry[key]?.points ?? [], provenance: simulated };
      }
      need("admin");
      device.status = action === "approve" ? "authorized" : "revoked";
      if (action === "revoke") delete db.telemetry[key];
      await audit(role, `device.${action}`, key, { name: device.name });
      return action === "approve" ? { device, ingest_token: "argus_dev_exemplo-sem-validade" } : device;
    }
    case "agent": {
      need("agent");
      const question = body.messages.at(-1).text;
      await audit(role, "agent.ask", "demo", { chars: question.length });
      return agent(role, question);
    }
    case "reports": {
      if (method === "GET") return [...db.reports];
      need("write");
      if (method === "DELETE") { const r = drop(db.reports) as Report; return audit(role, "report.delete", key, { title: r.title }); }
      const sections: string[] = body.sections ?? ["events", "monitors", "relations", "devices"];
      const heading: Record<string, string> = { "Eventos": "events", "Monitores": "monitors", "Relações": "relations", "Dispositivos": "devices" };
      const [head, ...parts] = raw.report.split(/\n\n(?=## )/);
      const text = [
        head.replace("TITULO", body.title).replace(/Gerado em .+? UTC/, `Gerado em ${now().slice(0, 16).replace("T", " ")} UTC`),
        ...(body.notes ? [`## Análise\n\n${body.notes}`] : []),
        ...parts.filter((p) => sections.includes(heading[p.slice(3).split(/[\s\n]/)[0]])),
      ].join("\n\n");
      return created(db.reports as never, { title: body.title, body: text, contains_simulated: true }, "report.create", { title: body.title });
    }
    case "audit":
      if (key === "verify") { need("admin"); return { valid: true, checked: db.audit.length, broken_at: null }; }
      return role === "admin" ? [...db.audit] : db.audit.filter((a) => a.actor_id === role);
    case "images": {
      need("image");
      if (key === "sample") return new Blob([Uint8Array.from(atob(raw.image), (c) => c.charCodeAt(0))], { type: "image/jpeg" });
      const file = (body as FormData).get("file") as Blob;
      if (file.size !== raw.analysis.size_bytes) throw new Refused(422, "Esta prévia só analisa a imagem de exemplo. Suas imagens são lidas pelo servidor quando você roda o ARGUS OS.");
      await audit(role, "image.analyze", raw.analysis.sha256);
      return raw.analysis as unknown as ImageAnalysis;
    }
  }
  throw new Refused(404, "Não disponível na prévia.");
}

export const mockFetch: typeof fetch = async (input, init = {}) => {
  const url = new URL(String(input), "http://argus.local");
  const role = new Headers(init.headers).get("Authorization")?.slice(7) as Role | undefined;
  const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
  await new Promise((r) => setTimeout(r, 120));
  try {
    const result = await handle(init.method ?? "GET", url.pathname.slice(5), url.searchParams, body, role && role in PERMISSIONS ? role : null);
    if (result instanceof Blob) return new Response(result);
    return result === undefined ? new Response(null, { status: 204 }) : Response.json(result);
  } catch (e) {
    if (e instanceof Refused) return Response.json({ detail: e.message }, { status: e.status });
    throw e;
  }
};
