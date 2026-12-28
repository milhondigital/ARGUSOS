"use client";

import { useState } from "react";
import { EventList, ResultList } from "@/components/items";
import { PurposeSearch } from "@/components/purpose";
import { Empty, ModeBadge, Notice, Page, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { api, message } from "@/lib/api";
import type { Intel as IntelData } from "@/lib/types";

export function Intel() {
  const { can, go, select, setFocus } = useArgus();
  const [data, setData] = useState<IntelData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(topic: string, purpose: string) {
    setBusy(true);
    setError(null);
    try { setData(await api.post<IntelData>("/intel", { topic, purpose })); }
    catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return (
    <Page title="ARGUS Intel" intro="Cruza um tema entre as fontes abertas, o mapa de relações e os eventos. Uma coincidência é um ponto de partida para verificação, não uma prova de vínculo.">
      <PurposeSearch label="Tema para cruzar" action="Cruzar" placeholder="Ex.: porto, helix, inundação" allowed={can("search")} busy={busy} onSearch={run} />
      {error && <Notice tone="error">{error}</Notice>}
      {data?.errors.map((e) => <Notice key={e} tone="error">{e}</Notice>)}
      {!data ? <Panel><Empty>Escolha um tema para ver onde ele aparece ao mesmo tempo.</Empty></Panel> : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
          <Panel title={`Entidades coincidentes (${data.links.length})`} flush className="max-h-96">
            {data.links.length ? (
              <ul className="divide-y divide-line">
                {data.links.map((l) => (
                  <li key={l.entity.id} className="flex items-start justify-between gap-3 px-3 py-2">
                    <div>
                      <span className="font-medium">{l.entity.label}</span>
                      <p className="text-sm text-dim">
                        {[l.matches_topic && "nome coincide com o tema",
                          l.result_ids.length > 0 && `citada em ${l.result_ids.length} resultado(s) de ${l.sources.join(", ")}`]
                          .filter(Boolean).join("; ")}
                      </p>
                    </div>
                    <ModeBadge mode={l.entity.mode} />
                  </li>
                ))}
              </ul>
            ) : <Empty>Nenhuma entidade cadastrada coincide com o tema.</Empty>}
          </Panel>
          <Panel title={`Relações envolvidas (${data.relations.length})`} flush className="max-h-96">
            {data.relations.length ? (
              <ul className="divide-y divide-line">
                {data.relations.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 px-3 py-2">
                    <span><strong className="font-medium">{r.source_label}</strong> <span className="text-dim">{r.label}</span> <strong className="font-medium">{r.target_label}</strong></span>
                    <ModeBadge mode={r.mode} />
                  </li>
                ))}
              </ul>
            ) : <Empty>Nenhuma relação ligada a essas entidades.</Empty>}
          </Panel>
          <Panel title={`Fontes (${data.results.length})`} flush className="max-h-[28rem]"><ResultList results={data.results} failed={data.errors.length > 0} /></Panel>
          <Panel title={`Eventos relacionados (${data.events.length})`} flush className="max-h-[28rem]">
            <EventList events={data.events} onSelect={(e) => { select(e.id); setFocus({ lat: e.lat, lon: e.lon }); go("map"); }} />
          </Panel>
        </div>
      )}
    </Page>
  );
}
