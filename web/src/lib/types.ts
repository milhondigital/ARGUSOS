export type Mode = "simulated" | "live" | "user";
export type Role = "viewer" | "analyst" | "admin";
export type Category = "earthquake" | "wildfire" | "storm" | "volcano" | "flood" | "other";
export type Severity = 1 | 2 | 3 | 4;

export interface Provenance { mode: Mode; source: string; url: string | null; retrieved_at: string }
export interface Config { backend: "demo" | "supabase"; agent_mode: "demo" | "claude"; preview?: boolean }
export interface Me { id: string; name: string; role: Role; permissions: string[] }

export interface ArgusEvent {
  id: string; title: string; category: Category; severity: Severity; severity_basis: string;
  lat: number; lon: number; occurred_at: string; provenance: Provenance;
}
export interface SearchResult {
  id: string; title: string; snippet: string; published_at: string | null; provenance: Provenance;
}
export interface Weather {
  temperature_c: number | null; humidity_pct: number | null; wind_kmh: number | null;
  precipitation_mm: number | null; provenance: Provenance;
}
export interface Near {
  events: (ArgusEvent & { distance_km: number })[]; weather: Weather | null; errors: string[];
}
export interface Connector {
  id: string; name: string; kind: "events" | "search" | "weather" | "domain"; host: string; docs_url: string;
  terms: string; enabled: boolean; last_ok: string | null; last_error: string | null;
  latency_ms: number | null;
}
export interface Monitor {
  id: string; name: string; kind: "events" | "news" | "domain"; category: Category | null; min_severity: Severity; keyword: string;
  center_lat: number | null; center_lon: number | null; radius_km: number | null; mode: Mode;
  matches: string[];
}
export interface DomainRecord {
  domain: string; registrar: string | null; registered_at: string | null; expires_at: string | null;
  changed_at: string | null; status: string[]; nameservers: string[]; provenance: Provenance;
}
export interface MonitorCheck { domain?: DomainRecord; news?: SearchResult[]; errors?: string[] }
export interface Intel {
  results: SearchResult[]; errors: string[]; events: ArgusEvent[];
  links: { entity: Entity; matches_topic: boolean; result_ids: string[]; sources: string[] }[];
  relations: (Relation & { source_label: string; target_label: string })[];
}
export type Scope = "status" | "location" | "sensors";
export interface Device {
  id: string; name: string; kind: string; owner: string; legal_basis: string; evidence: string;
  scopes: Scope[]; authorization_expires_at: string; lat: number | null; lon: number | null;
  status: "pending" | "authorized" | "revoked" | "expired"; mode: Mode;
}
export interface TelemetryPoint {
  at: string;
  payload: { online?: boolean; battery?: number; temperature?: number; humidity?: number; lat?: number; lon?: number };
}
export interface Entity {
  id: string; label: string; notes: string; source: string; mode: Mode;
  kind: "organization" | "domain" | "place" | "event" | "document" | "infrastructure";
}
export interface Relation {
  id: string; source_id: string; target_id: string; label: string; source: string; mode: Mode;
  confidence: "low" | "medium" | "high";
}
export interface Report {
  id: string; created_at: string; created_by: string; title: string; body: string; contains_simulated: boolean;
}
export interface AuditEvent {
  seq: number; at: string; actor_id: string; actor_name: string; action: string; target: string;
  detail: Record<string, unknown>; hash: string;
}
export interface ImageAnalysis {
  format: string; width: number; height: number; mode: string; size_bytes: number; sha256: string;
  perceptual_hash: string; metadata: Record<string, string>;
  gps: { lat: number; lon: number } | null; findings: { level: "info" | "warning"; text: string }[];
}
export interface AgentReply { text: string; tools: string[]; mode: "demo" | "claude" }
