"use client";

import { useState, type FormEvent } from "react";
import { Brand } from "@/App";
import { api, message, setDemoToken } from "@/lib/api";
import { supabaseLogin } from "@/lib/supabase";
import type { Config, Role } from "@/lib/types";
import { Button, Field, Notice } from "./ui";
import { WorldMap } from "./WorldMap";

const PROFILES: { role: Role; name: string; what: string }[] = [
  { role: "admin", name: "Administrador", what: "Tudo, inclusive aprovar dispositivos e ligar fontes reais" },
  { role: "analyst", name: "Analista", what: "Pesquisa, cadastra e gera relatórios" },
  { role: "viewer", name: "Observador", what: "Somente leitura" },
];

export function Login({ config, onEnter }: { config: Config; onEnter: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(login: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await login(); await onEnter(); } catch (e) { setError(message(e)); setBusy(false); }
  }
  const demo = (role: Role) => run(async () =>
    setDemoToken((await api.post<{ token: string }>("/auth/demo", { role })).token));
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void run(() => supabaseLogin(String(form.get("email")), String(form.get("password"))));
  };

  return (
    <main className="grid min-h-dvh grid-rows-[32vh_auto] md:grid-cols-[1.3fr_1fr] md:grid-rows-1">
      <div className="relative"><WorldMap decorative /></div>
      <div className="flex flex-col justify-center gap-6 border-line bg-panel p-6 max-md:border-t md:border-l md:p-12">
        <div>
          <h1><Brand large /></h1>
          <p className="mt-2 max-w-[42ch] text-lg text-dim">Central de inteligência com fontes públicas e dispositivos autorizados.</p>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {config.backend === "demo" ? (
          <div className="grid max-w-md gap-2">
            <p className="font-medium">Escolha um perfil de demonstração</p>
            {PROFILES.map((p) => (
              <button key={p.role} type="button" disabled={busy} onClick={() => void demo(p.role)}
                className="rounded-sm border border-edge bg-raised px-4 py-3 text-left hover:border-volt disabled:opacity-50">
                <span className="block font-semibold">{p.name}</span>
                <span className="text-dim">{p.what}</span>
              </button>
            ))}
            <p className="mt-2 text-sm text-dim">{config.preview
                ? "Prévia no navegador, sem servidor: os dados são simulados e nada fica salvo."
                : "Neste modo os dados são simulados e vêm marcados como tal."}</p>
          </div>
        ) : (
          <form onSubmit={submit} className="grid max-w-sm gap-3">
            <Field label="E-mail"><input className="control" name="email" type="email" autoComplete="username" required /></Field>
            <Field label="Senha"><input className="control" name="password" type="password" autoComplete="current-password" required /></Field>
            <Button type="submit" tone="primary" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</Button>
          </form>
        )}
      </div>
    </main>
  );
}
