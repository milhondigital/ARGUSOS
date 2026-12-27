"use client";

import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { Button, Loaded, ModeBadge, Notice, Page, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { api, message } from "@/lib/api";
import { ago } from "@/lib/format";
import type { Connector } from "@/lib/types";

const KIND: Record<Connector["kind"], string> = { events: "Eventos", search: "Pesquisa e notícias", weather: "Tempo", domain: "Domínios" };

export function Connectors() {
  const { connectors, refresh, can } = useArgus();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function toggle(c: Connector) {
    setBusy(c.id);
    setError(null);
    try { await api.patch(`/connectors/${c.id}`, { enabled: !c.enabled }); refresh(); }
    catch (e) { setError(message(e)); } finally { setBusy(null); }
  }
  return (
    <Page title="Integrações" intro="Fontes públicas reais, sem necessidade de chave. Ao ligar uma fonte, os dados simulados do mesmo tipo somem. Se ela falhar, o ARGUS mostra o erro em vez de completar com simulação.">
      {error && <Notice tone="error">{error}</Notice>}
      {!can("admin") && <Notice>Só administradores ligam ou desligam fontes.</Notice>}
      <Loaded data={connectors}>{(list) => (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          {(Object.keys(KIND) as Connector["kind"][]).map((kind) => {
            const group = list.filter((c) => c.kind === kind);
            return (
              <Panel key={kind} title={KIND[kind]} flush aside={<ModeBadge mode={group.some((c) => c.enabled) ? "live" : "simulated"} />}>
                <ul className="divide-y divide-line">{group.map((c) => (
                  <li key={c.id} className="flex items-start justify-between gap-4 p-3">
                    <div className="min-w-0">
                      <h3 className="font-semibold">{c.name}</h3>
                      <p className="text-sm text-dim">{c.terms}</p>
                      <p className="mt-1 text-sm">
                        {c.last_error ? <span className="text-critical">{c.last_error}</span>
                          : c.enabled ? (c.last_ok ? <span className="text-good">Respondeu {ago(c.last_ok)}, em {c.latency_ms} ms</span> : "Ligada, aguardando a primeira consulta")
                            : <span className="text-dim">Desligada</span>}
                      </p>
                      <a href={c.docs_url} target="_blank" rel="noreferrer noopener" className="mt-1 inline-flex items-center gap-1 text-sm text-volt-ink underline">Documentação <ExternalLink size={12} /></a>
                    </div>
                    {can("admin") && <Button tone={c.enabled ? "plain" : "primary"} disabled={busy !== null} onClick={() => void toggle(c)} aria-label={`${c.enabled ? "Desligar" : "Ligar"} ${c.name}`}>{c.enabled ? "Desligar" : "Ligar"}</Button>}
                  </li>
                ))}</ul>
              </Panel>
            );
          })}
        </div>
      )}</Loaded>
    </Page>
  );
}
