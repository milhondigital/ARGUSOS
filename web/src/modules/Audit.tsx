"use client";

import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Button, Empty, Loaded, Notice, Page, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { api, message, useApi } from "@/lib/api";
import { dateTime } from "@/lib/format";
import type { AuditEvent } from "@/lib/types";

const ACTION: Record<string, string> = {
  "search.run": "Pesquisou", "search.blocked": "Pesquisa barrada (dado pessoal)", "intel.cross": "Cruzou informações",
  "image.analyze": "Analisou imagem", "image.sanitize": "Limpou metadados", "device.register": "Cadastrou dispositivo",
  "device.approve": "Aprovou dispositivo", "device.revoke": "Revogou dispositivo", "device.read": "Leu dispositivo",
  "entity.create": "Criou entidade", "entity.delete": "Excluiu entidade", "relation.create": "Criou relação",
  "monitor.create": "Criou monitor", "monitor.delete": "Excluiu monitor", "report.create": "Gerou relatório",
  "report.delete": "Excluiu relatório", "connector.update": "Alterou integração", "agent.ask": "Perguntou ao agente",
  "agent.tool": "Agente consultou",
};

function target(e: AuditEvent) {
  const d = e.detail as { name?: string; label?: string; title?: string; enabled?: boolean };
  const name = d.name ?? d.label ?? d.title ?? e.target;
  return d.enabled === undefined ? name : `${name}: ${d.enabled ? "ligada" : "desligada"}`;
}

export function Audit() {
  const { can } = useArgus();
  const { data, error } = useApi<AuditEvent[]>("/audit", 20000);
  const [check, setCheck] = useState<{ valid: boolean; checked: number; broken_at: number | null } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  async function verify() {
    setFailure(null);
    try { setCheck(await api.get("/audit/verify")); } catch (e) { setFailure(message(e)); }
  }
  return (
    <Page title="Histórico e auditoria"
      intro={can("admin") ? "Ações de todos os usuários. Cada registro guarda o hash do anterior, o que revela alterações posteriores." : "Suas ações no sistema. Administradores veem as de todos."}
      actions={can("admin") && <Button onClick={verify}><ShieldCheck size={16} />Verificar integridade</Button>}>
      {failure && <Notice tone="error">{failure}</Notice>}
      {check && <Notice tone={check.valid ? "good" : "error"}>{check.valid ? `Cadeia íntegra: ${check.checked} registros conferidos.` : `Cadeia rompida no registro ${check.broken_at}.`}</Notice>}
      <Panel flush>
        <Loaded data={data} error={error}>{(rows) => rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead className="text-sm text-dim"><tr>{["Nº", "Quando", "Quem", "Ação", "Alvo", "Hash"].map((h) => <th key={h} className="border-b border-edge px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>{rows.map((e) => (
                <tr key={e.seq} className="border-b border-line align-top">
                  <td className="px-3 py-1.5 tabular-nums text-dim">{e.seq}</td>
                  <td className="whitespace-nowrap px-3 py-1.5">{dateTime(e.at)}</td>
                  <td className="px-3 py-1.5">{e.actor_name}</td>
                  <td className="px-3 py-1.5">{ACTION[e.action] ?? e.action}</td>
                  <td className="max-w-72 break-words px-3 py-1.5">{target(e)}</td>
                  <td className="px-3 py-1.5 font-mono text-[13px] text-dim" title={e.hash}>{e.hash.slice(0, 10)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <Empty>Nada registrado ainda. Pesquisas, aprovações e relatórios aparecem aqui.</Empty>}</Loaded>
      </Panel>
    </Page>
  );
}
