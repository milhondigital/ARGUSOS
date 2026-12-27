"use client";

import { Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Field, Notice } from "./ui";

const PURPOSES = [
  ["pesquisa", "Pesquisa"], ["jornalismo", "Jornalismo"], ["seguranca_propria", "Segurança própria"],
  ["resposta_a_incidentes", "Resposta a incidentes"], ["conformidade", "Conformidade"],
] as const;

/** Busca com finalidade declarada, que fica registrada na auditoria. */
export function PurposeSearch({ label, action, placeholder, allowed, busy, onSearch, children }: {
  label: string; action: string; placeholder: string; allowed: boolean; busy: boolean;
  onSearch: (text: string, purpose: string) => void; children?: ReactNode;
}) {
  const [text, setText] = useState("");
  const [purpose, setPurpose] = useState("pesquisa");
  if (!allowed) return <Notice tone="warn">Seu perfil é só de leitura. Entre como Analista para pesquisar.</Notice>;
  return (
    <form className="grid gap-3 border border-line bg-panel p-3 md:grid-cols-[1fr_200px_auto] md:items-end"
      onSubmit={(e) => { e.preventDefault(); if (text.trim()) onSearch(text.trim(), purpose); }}>
      <Field label={label}>
        <input className="control" value={text} maxLength={200} placeholder={placeholder} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Field label="Finalidade">
        <select className="control" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
          {PURPOSES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </Field>
      <Button type="submit" tone="primary" disabled={busy || !text.trim()}><Search size={16} />{busy ? "Buscando…" : action}</Button>
      {children}
    </form>
  );
}
