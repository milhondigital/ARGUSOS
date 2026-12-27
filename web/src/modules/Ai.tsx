"use client";

import { FileText, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/Markdown";
import { Button, Notice } from "@/components/ui";
import { useArgus } from "@/context";
import { api, message } from "@/lib/api";
import type { AgentReply } from "@/lib/types";

interface Turn { role: "user" | "assistant"; text: string; tools?: string[] }
const TOOL: Record<string, string> = {
  list_events: "eventos", events_near: "eventos por área", search_sources: "fontes abertas",
  get_weather: "tempo", get_relations: "relações", list_devices: "dispositivos",
};
const IDEAS = ["Quais são os eventos críticos agora?", "Pesquisar portos", "Mostre as relações mapeadas", "Como estão os dispositivos?"];

export function Ai() {
  const { can, config, go } = useArgus();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => { log.current?.scrollTo(0, log.current.scrollHeight); }, [turns, busy]);

  async function ask(question: string) {
    const next: Turn[] = [...turns, { role: "user", text: question }];
    setTurns(next);
    setText("");
    setBusy(true);
    setError(null);
    try {
      // Mantém a conversa começando pelo usuário ao limitar o tamanho.
      const recent = next.slice(-39);
      const messages = recent.slice(recent.findIndex((t) => t.role === "user")).map(({ role, text }) => ({ role, text }));
      const r = await api.post<AgentReply>("/agent", { messages });
      setTurns([...next, { role: "assistant", text: r.text, tools: r.tools }]);
    } catch (e) {
      setError(message(e));
      setTurns(turns);
      setText(question);
    } finally { setBusy(false); }
  }
  async function toReport() {
    setError(null);
    const notes = turns.map((t) => `**${t.role === "user" ? "Pergunta" : "Resposta do agente"}:** ${t.text}`).join("\n\n");
    try {
      await api.post("/reports", { title: `Conversa com o agente: ${turns[0].text.slice(0, 80)}`, notes: notes.slice(0, 20000), sections: ["events"] });
      go("reports");
    } catch (e) { setError(message(e)); }
  }

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col gap-3 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">ARGUS AI</h1>
        {turns.length > 1 && can("write") && <Button onClick={toReport} disabled={busy}><FileText size={16} />Salvar como relatório</Button>}
      </header>
      {!can("agent") ? <Notice tone="warn">Seu perfil é só de leitura. Entre como Analista para usar o agente.</Notice> : (
        <>
          {config.agent_mode === "demo" && <Notice tone="warn">Modo de demonstração: respostas por regras, sem IA. Para ligar o Claude, veja ARGUS_AGENT_MODE no backend/.env.</Notice>}
          <div ref={log} role="log" className="min-h-0 flex-1 overflow-auto">
            {turns.length === 0 && (
              <div className="grid h-full content-center justify-items-center gap-3 text-center">
                <p className="max-w-[46ch] text-dim">O agente consulta eventos, fontes, relações e dispositivos. Ele só lê: não aprova, altera nem contata nada.</p>
                <div className="flex flex-wrap justify-center gap-2">{IDEAS.map((i) => <Button key={i} onClick={() => void ask(i)}>{i}</Button>)}</div>
              </div>
            )}
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-4">
              {turns.map((t, i) => (
                <li key={i} className={t.role === "user" ? "ml-8 justify-self-end border border-volt bg-volt-deep px-3 py-2" : "border border-line bg-panel px-3 py-2"}>
                  {t.role === "user" ? <p className="whitespace-pre-wrap">{t.text}</p> : <Markdown text={t.text} />}
                  {!!t.tools?.length && <p className="mt-2 text-sm text-dim">Consultou: {[...new Set(t.tools)].map((x) => TOOL[x] ?? x).join(", ")}</p>}
                </li>
              ))}
              {busy && <li className="text-dim" aria-live="polite">Consultando…</li>}
            </ul>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) void ask(text.trim()); }}>
            <input className="control min-h-11" aria-label="Pergunta ao agente" placeholder="Pergunte sobre eventos, fontes ou relações" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" tone="primary" disabled={busy || !text.trim()}><Send size={16} />Enviar</Button>
          </form>
        </>
      )}
    </div>
  );
}
