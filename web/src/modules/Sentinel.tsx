"use client";

import { useState, type FormEvent } from "react";
import { LineChart } from "@/components/charts";
import { Button, ConfirmButton, Empty, Field, Loaded, ModeBadge, Notice, Page, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { api, message, useApi } from "@/lib/api";
import { ago, coord, date } from "@/lib/format";
import type { Device, Provenance, Scope, TelemetryPoint } from "@/lib/types";

const KIND: Record<string, string> = { sensor: "Sensor", camera: "Câmera", phone: "Celular", vehicle: "Veículo", computer: "Computador", other: "Outro" };
const BASIS: Record<string, string> = { owner: "Sou o proprietário", written_consent: "Consentimento por escrito", contract: "Contrato" };
const SCOPE: Record<Scope, string> = { status: "Estado e bateria", location: "Localização", sensors: "Sensores ambientais" };
const STATUS = {
  authorized: { label: "Autorizado", style: "text-good" }, pending: { label: "Pendente", style: "text-warn" },
  expired: { label: "Expirado", style: "text-serious" }, revoked: { label: "Revogado", style: "text-critical" },
};

export function Sentinel() {
  const { can } = useArgus();
  const { data, error, reload } = useApi<Device[]>("/devices", 60000);
  const [selected, setSelected] = useState<string | null>(null);
  const [token, setToken] = useState<{ device: string; value: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const device = data?.find((d) => d.id === selected) ?? data?.find((d) => d.status === "authorized") ?? data?.[0];

  const guard = async (work: () => Promise<void>) => {
    setFailure(null);
    try { await work(); await reload(); } catch (e) { setFailure(message(e)); }
  };
  const approve = (d: Device) => guard(async () => {
    const r = await api.post<{ ingest_token: string }>(`/devices/${d.id}/approve`);
    setToken({ device: d.id, value: r.ingest_token });
  });
  const revoke = (d: Device) => guard(async () => { await api.post(`/devices/${d.id}/revoke`); setToken(null); });
  const create = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const scopes = f.getAll("scopes");
    if (!scopes.length) { setFailure("Marque ao menos um tipo de dado autorizado."); return; }
    void guard(async () => {
      const row = await api.post<Device>("/devices", {
        name: f.get("name"), kind: f.get("kind"), owner: f.get("owner"), legal_basis: f.get("legal_basis"),
        evidence: f.get("evidence"), scopes, authorization_expires_at: new Date(`${f.get("until")}T23:59:59`).toISOString(),
      });
      setSelected(row.id);
      setCreating(false);
    });
  };

  return (
    <Page title="ARGUS Sentinel" intro="Acompanha só dispositivos próprios ou com autorização registrada. O ARGUS nunca se conecta a eles: cada dispositivo envia os próprios dados, limitados ao que foi autorizado."
      actions={can("write") && <Button tone="primary" onClick={() => setCreating(!creating)}>{creating ? "Cancelar cadastro" : "Cadastrar dispositivo"}</Button>}>
      {failure && <Notice tone="error">{failure}</Notice>}
      {creating && (
        <Panel title="Novo dispositivo">
          <form onSubmit={create} className="grid gap-3 md:grid-cols-3 md:items-start">
            <Field label="Nome"><input className="control" name="name" required maxLength={200} /></Field>
            <Field label="Tipo"><select className="control" name="kind">{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Proprietário"><input className="control" name="owner" required maxLength={200} /></Field>
            <Field label="Base da autorização"><select className="control" name="legal_basis">{Object.entries(BASIS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Comprovante" hint="Nota fiscal, termo ou número do contrato"><input className="control" name="evidence" required maxLength={200} /></Field>
            <Field label="Autorizado até"><input className="control" name="until" type="date" required min={new Date().toISOString().slice(0, 10)} /></Field>
            <fieldset className="md:col-span-3">
              <legend className="mb-1 text-sm text-dim">Dados autorizados</legend>
              <div className="flex flex-wrap gap-x-6">
                {Object.entries(SCOPE).map(([k, v]) => (
                  <label key={k} className="flex min-h-9 items-center gap-2"><input type="checkbox" name="scopes" value={k} className="size-4 accent-volt" />{v}</label>
                ))}
              </div>
            </fieldset>
            <Button type="submit" tone="primary">Enviar para aprovação</Button>
          </form>
        </Panel>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Panel title="Dispositivos" flush>
          <Loaded data={data} error={error}>{(list) => list.length ? (
            <ul className="divide-y divide-line">
              {list.map((d) => (
                <li key={d.id}>
                  <button type="button" onClick={() => setSelected(d.id)} aria-pressed={d.id === device?.id}
                    className={`flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-raised ${d.id === device?.id ? "bg-volt-deep" : ""}`}>
                    <span className="min-w-0 flex-1"><span className="block font-medium">{d.name}</span><span className="text-sm text-dim">{KIND[d.kind] ?? d.kind}, até {date(d.authorization_expires_at)}</span></span>
                    <span className={`font-medium ${STATUS[d.status].style}`}>{STATUS[d.status].label}</span>
                    <ModeBadge mode={d.mode} />
                  </button>
                </li>
              ))}
            </ul>
          ) : <Empty>Nenhum dispositivo cadastrado.</Empty>}</Loaded>
        </Panel>
        {device && (
          <Panel title={device.name} aside={<ModeBadge mode={device.mode} />}>
            <div className="grid gap-4">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 [&_dt]:text-dim">
                <dt>Situação</dt><dd className={STATUS[device.status].style}>{STATUS[device.status].label}</dd>
                <dt>Proprietário</dt><dd>{device.owner}</dd>
                <dt>Base</dt><dd>{BASIS[device.legal_basis]}</dd>
                <dt>Comprovante</dt><dd>{device.evidence}</dd>
                <dt>Dados autorizados</dt><dd>{device.scopes.map((s) => SCOPE[s]).join(", ")}</dd>
              </dl>
              {token?.device === device.id && (
                <Notice tone="good">
                  <p className="font-medium">Credencial do dispositivo. Copie agora: ela não será mostrada de novo.</p>
                  <code className="mt-1 block select-all break-all font-mono text-[13px]">{token.value}</code>
                  <p className="mt-2 text-sm">O dispositivo envia com POST /api/ingest/{device.id} e o cabeçalho X-Device-Token.</p>
                </Notice>
              )}
              {can("admin") && device.status !== "revoked" && (
                <div className="flex flex-wrap gap-2">
                  {device.status !== "expired" && <Button tone="primary" onClick={() => void approve(device)}>{device.status === "pending" ? "Aprovar" : "Gerar nova credencial"}</Button>}
                  <ConfirmButton key={device.id} onConfirm={() => void revoke(device)}>Revogar e apagar dados</ConfirmButton>
                </div>
              )}
              {device.status === "authorized" ? <Telemetry key={device.id} id={device.id} /> : <p className="text-dim">Os dados só ficam disponíveis com autorização vigente.</p>}
            </div>
          </Panel>
        )}
      </div>
    </Page>
  );
}

function Telemetry({ id }: { id: string }) {
  const { data, error } = useApi<{ points: TelemetryPoint[]; provenance: Provenance }>(`/devices/${id}/telemetry`);
  const series = (key: "battery" | "temperature" | "humidity") =>
    (data?.points ?? []).flatMap((p) => (p.payload[key] === undefined ? [] : [{ at: p.at, value: p.payload[key] }])).reverse();
  return (
    <Loaded data={data} error={error}>{({ points }) => {
      const last = points[0];
      if (!last) return <Empty>Aguardando o primeiro envio do dispositivo.</Empty>;
      return (
        <div className="grid gap-4 border-t border-line pt-3">
          <p className="text-dim">Último envio {ago(last.at)}{last.payload.lat !== undefined && last.payload.lon !== undefined && `, em ${coord(last.payload.lat, last.payload.lon)}`}</p>
          <LineChart points={series("battery")} label="Bateria" unit="%" />
          <LineChart points={series("temperature")} label="Temperatura" unit="°C" />
          <LineChart points={series("humidity")} label="Umidade" unit="%" />
        </div>
      );
    }}</Loaded>
  );
}
