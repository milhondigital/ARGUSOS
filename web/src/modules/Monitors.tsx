"use client";

import { Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { EventList, ResultList } from "@/components/items";
import { Button, Empty, Field, Loaded, ModeBadge, Notice, Page, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { api, message, useApi } from "@/lib/api";
import { CATEGORY, SEVERITY, date, num } from "@/lib/format";
import type { DomainRecord, Monitor, MonitorCheck } from "@/lib/types";

const KIND = { events: "Eventos", news: "Notícias", domain: "Domínio" };

function describe(m: Monitor) {
  if (m.kind !== "events") return `${KIND[m.kind]}: ${m.keyword}`;
  return [
    m.category ? CATEGORY[m.category] : "Todos os tipos", `gravidade ${SEVERITY[m.min_severity].label.toLowerCase()} ou maior`,
    m.keyword && `com “${m.keyword}”`, m.radius_km && `num raio de ${num(m.radius_km)} km`,
  ].filter(Boolean).join(", ");
}

export function Monitors() {
  const { can, events, select, setFocus, go } = useArgus();
  const { data, error, reload } = useApi<{ monitors: Monitor[]; errors: string[] }>("/monitors", 30000);
  const [open, setOpen] = useState<string | null>(null);
  const [kind, setKind] = useState<Monitor["kind"]>("events");
  const [failure, setFailure] = useState<string | null>(null);
  const current = data?.monitors.find((m) => m.id === open) ?? data?.monitors[0];
  const check = useApi<MonitorCheck>(current && current.kind !== "events" ? `/monitors/${current.id}/check` : null);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries([...new FormData(form)].filter(([, v]) => v !== "")) as Record<string, string>;
    const optional = (v?: string) => (v === undefined ? null : Number(v.replace(",", ".")));
    setFailure(null);
    try {
      const row = await api.post<Monitor>("/monitors", {
        name: f.name, kind, keyword: f.keyword ?? "", category: f.category ?? null, min_severity: Number(f.min_severity ?? 1),
        center_lat: optional(f.lat), center_lon: optional(f.lon), radius_km: optional(f.km),
      });
      form.reset();
      setOpen(row.id);
      await reload();
    } catch (err) { setFailure(message(err)); }
  }
  async function remove(id: string) {
    setFailure(null);
    try { await api.del(`/monitors/${id}`); await reload(); } catch (err) { setFailure(message(err)); }
  }

  return (
    <Page title="ARGUS Monitor" intro="Acompanha eventos, notícias e domínios públicos. Os eventos são reavaliados a cada 30 segundos; notícias e domínios, quando você abre o monitor.">
      {failure && <Notice tone="error">{failure}</Notice>}
      {data?.errors.map((e) => <Notice key={e} tone="error">{e}</Notice>)}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Panel title="Monitores" flush>
          <Loaded data={data} error={error}>{({ monitors }) => monitors.length ? (
            <ul className="divide-y divide-line">
              {monitors.map((m) => (
                <li key={m.id} className={`flex items-center ${m.id === current?.id ? "bg-volt-deep" : ""}`}>
                  <button type="button" onClick={() => setOpen(m.id)} aria-pressed={m.id === current?.id} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left hover:bg-raised">
                    <span className="w-10 text-right text-xl font-semibold">{m.kind === "events" ? num(m.matches.length) : ""}</span>
                    <span className="min-w-0 flex-1"><span className="block font-medium">{m.name}</span><span className="text-sm text-dim">{describe(m)}</span></span>
                    <ModeBadge mode={m.mode} />
                  </button>
                  {can("write") && <button type="button" onClick={() => void remove(m.id)} aria-label={`Excluir ${m.name}`} className="grid size-10 place-items-center text-dim hover:text-critical"><Trash2 size={16} /></button>}
                </li>
              ))}
            </ul>
          ) : <Empty>Nenhum monitor. Crie o primeiro abaixo.</Empty>}</Loaded>
        </Panel>
        <Panel title={current ? current.name : "Ocorrências"} flush className="max-h-[32rem]">
          {!current ? <Empty>Selecione um monitor.</Empty> : current.kind === "events" ? (
            <EventList events={(events ?? []).filter((e) => current.matches.includes(e.id))}
              onSelect={(e) => { select(e.id); setFocus({ lat: e.lat, lon: e.lon }); go("map"); }} />
          ) : (
            <Loaded data={check.data} error={check.error}>{(c) => (
              <>
                {c.errors?.map((e) => <Notice key={e} tone="error">{e}</Notice>)}
                {c.news && <ResultList results={c.news} failed={Boolean(c.errors?.length)} />}
                {c.domain && <DomainCard record={c.domain} />}
              </>
            )}</Loaded>
          )}
        </Panel>
      </div>
      {can("write") && (
        <Panel title="Novo monitor">
          <form onSubmit={create} className="grid gap-3 md:grid-cols-4 md:items-end">
            <Field label="O que acompanhar">
              <select className="control" value={kind} onChange={(e) => setKind(e.target.value as Monitor["kind"])}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </Field>
            <Field label="Nome"><input className="control" name="name" required maxLength={200} /></Field>
            {kind === "events" ? (
              <>
                <Field label="Tipo"><select className="control" name="category"><option value="">Todos</option>{Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                <Field label="Gravidade mínima"><select className="control" name="min_severity">{Object.entries(SEVERITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
                <Field label="Texto no título (opcional)"><input className="control" name="keyword" maxLength={100} /></Field>
                <Field label="Latitude (opcional)"><input className="control" name="lat" pattern="-?\d{1,2}([.,]\d+)?" title="Ex.: -23.55" /></Field>
                <Field label="Longitude (opcional)"><input className="control" name="lon" pattern="-?\d{1,3}([.,]\d+)?" title="Ex.: -46.63" /></Field>
                <Field label="Raio em km (opcional)"><input className="control" name="km" type="number" min={1} max={20000} /></Field>
              </>
            ) : (
              <Field label={kind === "news" ? "Tema" : "Domínio"} className="md:col-span-2">
                <input className="control" name="keyword" required maxLength={100} placeholder={kind === "news" ? "Ex.: energia solar" : "exemplo.com.br"} />
              </Field>
            )}
            <Button type="submit" tone="primary" className="md:col-start-1">Criar monitor</Button>
          </form>
        </Panel>
      )}
    </Page>
  );
}

function DomainCard({ record: r }: { record: DomainRecord }) {
  const days = r.expires_at ? Math.round((Date.parse(r.expires_at) - Date.now()) / 86400000) : null;
  const day = (iso: string | null) => (iso ? date(iso) : "não informado");
  return (
    <div className="grid gap-3 p-3">
      <div className="flex items-center justify-between"><strong className="font-mono">{r.domain}</strong><ModeBadge mode={r.provenance.mode} /></div>
      {days !== null && days < 45 && <Notice tone="warn">{days < 0 ? "O registro venceu." : `O registro vence em ${days} dias.`}</Notice>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 [&_dt]:text-dim">
        <dt>Registrador</dt><dd>{r.registrar ?? "não informado"}</dd>
        <dt>Registro</dt><dd>{day(r.registered_at)}</dd>
        <dt>Vencimento</dt><dd>{day(r.expires_at)}</dd>
        <dt>Última alteração</dt><dd>{day(r.changed_at)}</dd>
        <dt>Situação</dt><dd>{r.status.join(", ") || "não informada"}</dd>
        <dt>Servidores DNS</dt><dd className="break-all">{r.nameservers.join(", ") || "não informados"}</dd>
      </dl>
      <p className="text-sm text-dim">Dados do titular não são coletados.</p>
    </div>
  );
}
