"use client";

import { Copy, Download, Printer, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Markdown } from "@/components/Markdown";
import { Button, ConfirmButton, Empty, Field, Loaded, Notice, Page, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { api, message, useApi } from "@/lib/api";
import { save } from "@/lib/download";
import { dateTime } from "@/lib/format";
import type { Report } from "@/lib/types";

const SECTIONS = { events: "Eventos", monitors: "Monitores", relations: "Relações", devices: "Dispositivos" };

export function Reports() {
  const { can, config, user } = useArgus();
  const { data, error, reload } = useApi<Report[]>("/reports");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const report = data?.find((r) => r.id === open) ?? data?.[0];

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setFailure(null);
    try {
      const r = await api.post<Report>("/reports", { title: f.get("title"), notes: f.get("notes"), sections: f.getAll("sections") });
      form.reset();
      setOpen(r.id);
      await reload();
    } catch (err) { setFailure(message(err)); } finally { setBusy(false); }
  }
  async function remove(id: string) {
    setFailure(null);
    try { await api.del(`/reports/${id}`); await reload(); } catch (err) { setFailure(message(err)); }
  }

  return (
    <Page title="ARGUS Reports" intro="Registra a situação do momento com a origem de cada dado. O relatório não muda depois de criado.">
      {failure && <Notice tone="error">{failure}</Notice>}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="grid gap-4">
          {can("write") && (
            <Panel title="Novo relatório">
              <form onSubmit={create} className="grid gap-3">
                <Field label="Título"><input className="control" name="title" required maxLength={200} /></Field>
                <Field label="Sua análise (opcional)"><textarea className="control min-h-24" name="notes" maxLength={20000} /></Field>
                <fieldset className="grid grid-cols-2">
                  <legend className="mb-1 text-sm text-dim">Incluir</legend>
                  {Object.entries(SECTIONS).map(([k, v]) => <label key={k} className="flex min-h-8 items-center gap-2"><input type="checkbox" name="sections" value={k} defaultChecked className="size-4 accent-volt" />{v}</label>)}
                </fieldset>
                <Button type="submit" tone="primary" disabled={busy}>{busy ? "Gerando…" : "Gerar relatório"}</Button>
              </form>
            </Panel>
          )}
          <Panel title="Relatórios" flush className="max-h-96">
            <Loaded data={data} error={error}>{(list) => list.length ? (
              <ul className="divide-y divide-line">{list.map((r) => (
                <li key={r.id}><button type="button" onClick={() => setOpen(r.id)} aria-pressed={r.id === report?.id} className={`w-full px-3 py-2 text-left hover:bg-raised ${r.id === report?.id ? "bg-volt-deep" : ""}`}>
                  <span className="block font-medium">{r.title}</span>
                  <span className="text-sm text-dim">{dateTime(r.created_at)}{r.contains_simulated && ", com dados simulados"}</span>
                </button></li>
              ))}</ul>
            ) : <Empty>Nenhum relatório ainda.</Empty>}</Loaded>
          </Panel>
        </div>
        <Panel title="Leitura" flush aside={report && (
          <span className="flex flex-wrap gap-2">
            <Button onClick={() => void navigator.clipboard.writeText(report.body).catch((e) => setFailure(message(e)))}><Copy size={16} />Copiar</Button>
            {!config.preview && <><Button onClick={() => save(new Blob([report.body], { type: "text/markdown" }), "relatorio-argus.md")}><Download size={16} />Markdown</Button>
            <Button onClick={() => print()}><Printer size={16} />Imprimir ou PDF</Button></>}
            {(can("admin") || (can("write") && report.created_by === user.id)) && <ConfirmButton key={report.id} onConfirm={() => void remove(report.id)}><Trash2 size={16} />Excluir</ConfirmButton>}
          </span>
        )}>
          {report ? <article className="print-area p-5"><Markdown text={report.body} /></article> : <Empty>Gere um relatório para ler aqui.</Empty>}
        </Panel>
      </div>
    </Page>
  );
}
