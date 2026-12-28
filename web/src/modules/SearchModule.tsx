"use client";

import { useState } from "react";
import { ResultList } from "@/components/items";
import { PurposeSearch } from "@/components/purpose";
import { Empty, Notice, Page, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { api, message } from "@/lib/api";
import type { SearchResult } from "@/lib/types";

export function SearchModule() {
  const { can, connectors } = useArgus();
  const [data, setData] = useState<{ query: string; results: SearchResult[]; errors: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = connectors?.filter((c) => c.kind === "search" && c.enabled) ?? [];

  async function run(query: string, purpose: string) {
    setBusy(true);
    setError(null);
    try {
      setData({ query, ...(await api.post<{ results: SearchResult[]; errors: string[] }>("/search", { query, purpose })) });
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return (
    <Page title="ARGUS Search" intro="Pesquisa temas, organizações e eventos em notícias e enciclopédia públicas. Dados pessoais, como CPF, e-mail e telefone, não são aceitos.">
      <PurposeSearch label="O que você quer pesquisar?" action="Pesquisar" placeholder="Ex.: porto, inundação, dados abertos"
        allowed={can("search")} busy={busy} onSearch={run} />
      {error && <Notice tone="error">{error}</Notice>}
      {data?.errors.map((e) => <Notice key={e} tone="error">{e}</Notice>)}
      <Panel title={data ? `${data.results.length} resultados para “${data.query}”` : "Resultados"} flush
        aside={live.length ? live.map((c) => c.name).join(", ") : "Acervo fictício"}>
        {data ? <ResultList results={data.results} failed={data.errors.length > 0} />
          : <Empty>{live.length ? "Digite um tema para começar." : "Nenhuma fonte real ligada. A busca usa um acervo fictício; experimente “porto” ou “inundação”."}</Empty>}
      </Panel>
    </Page>
  );
}
