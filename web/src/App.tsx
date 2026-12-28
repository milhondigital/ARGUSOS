"use client";

import { LogOut, Menu, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Login } from "./components/Login";
import { Terminal } from "./components/Terminal";
import { Notice } from "./components/ui";
import { ArgusContext, type Focus } from "./context";
import { api, message, restoreDemoToken, setDemoToken, setExpiredHandler, useApi } from "./lib/api";
import { MODULES, isModule, type ModuleId } from "./lib/modules";
import { supabaseLogout } from "./lib/supabase";
import type { ArgusEvent, Config, Connector, Me } from "./lib/types";
import { Ai } from "./modules/Ai";
import { Audit } from "./modules/Audit";
import { Connect } from "./modules/Connect";
import { Connectors } from "./modules/Connectors";
import { Dashboard } from "./modules/Dashboard";
import { Intel } from "./modules/Intel";
import { MapModule } from "./modules/MapModule";
import { Monitors } from "./modules/Monitors";
import { Reports } from "./modules/Reports";
import { SearchModule } from "./modules/SearchModule";
import { Sentinel } from "./modules/Sentinel";
import { Vision } from "./modules/Vision";

const VIEWS: Record<ModuleId, () => React.ReactNode> = {
  dashboard: Dashboard, search: SearchModule, map: MapModule, vision: Vision, intel: Intel,
  connect: Connect, monitor: Monitors, sentinel: Sentinel, ai: Ai, reports: Reports,
  auditoria: Audit, integracoes: Connectors,
};

export function App({ initialModule = "dashboard", urls = true }: { initialModule?: ModuleId; urls?: boolean }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [user, setUser] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enter = useCallback(async () => setUser(await api.get<Me>("/me")), []);
  const logout = useCallback(() => {
    setDemoToken(null);
    void supabaseLogout();
    setUser(null);
  }, []);

  const boot = useCallback(async () => {
    setError(null);
    try {
      const c = await api.get<Config>("/config");
      setConfig(c);
      if (c.backend === "supabase" || restoreDemoToken()) await enter().catch(() => setDemoToken(null));
    } catch (e) {
      setError(message(e));
    }
    setReady(true);
  }, [enter]);
  useEffect(() => { setExpiredHandler(logout); void boot(); }, [boot, logout]);

  if (!ready) return <div className="grid h-dvh place-items-center text-dim">Iniciando ARGUS OS…</div>;
  if (!config) {
    return (
      <div className="mx-auto grid h-dvh max-w-md content-center gap-3 p-4">
        <Notice tone="error">{error ?? "Falha ao iniciar."} Confira se o backend está rodando na porta 8000.</Notice>
        <button type="button" className="justify-self-start text-volt-ink underline" onClick={() => void boot()}>Tentar de novo</button>
      </div>
    );
  }
  if (!user) return <Login config={config} onEnter={enter} />;
  return <Shell key={user.id} {...{ config, user, logout, initialModule, urls }} />;
}

function Shell({ config, user, logout, initialModule, urls }: {
  config: Config; user: Me; logout: () => void; initialModule: ModuleId; urls: boolean;
}) {
  const [module, setModule] = useState(initialModule);
  const [menu, setMenu] = useState(false);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [selected, select] = useState<string | null>(null);
  const feed = useApi<{ events: ArgusEvent[]; errors: string[] }>("/events", 20000);
  const connectors = useApi<Connector[]>("/connectors", 60000);

  const go = useCallback((id: ModuleId) => {
    setModule(id);
    setMenu(false);
    if (urls) history.pushState(null, "", `/${id}`);
  }, [urls]);
  useEffect(() => {
    if (!urls) return;
    const back = () => {
      const id = location.pathname.slice(1) || "dashboard";
      if (isModule(id)) setModule(id);
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [urls]);

  const { reload: reloadFeed } = feed;
  const { reload: reloadConnectors } = connectors;
  const value = useMemo(() => ({
    user, config, module, go, focus, setFocus, selected, select, logout,
    events: feed.data?.events ?? null,
    eventErrors: feed.error ? [feed.error] : (feed.data?.errors ?? []),
    connectors: connectors.data,
    refresh: () => { void reloadFeed(); void reloadConnectors(); },
    can: (p: string) => user.permissions.includes(p),
  }), [user, config, module, go, focus, selected, logout, feed.data, feed.error, connectors.data, reloadFeed, reloadConnectors]);

  const live = connectors.data?.filter((c) => c.enabled) ?? [];
  // No modo demonstração, dispositivos, relações e monitores de exemplo seguem simulados.
  const mixed = config.backend === "demo" || live.length < (connectors.data?.length ?? 0);
  const View = VIEWS[module];

  return (
    <ArgusContext.Provider value={value}>
      <div className="print-parent grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[216px_minmax(0,1fr)]">
        <header className="col-span-full flex h-12 items-center gap-3 border-b border-line bg-panel px-3">
          <button type="button" className="grid size-9 place-items-center lg:hidden" onClick={() => setMenu(!menu)}
            aria-label={menu ? "Fechar menu" : "Abrir menu"} aria-expanded={menu}>{menu ? <X size={18} /> : <Menu size={18} />}</button>
          <Brand />
          <button type="button" onClick={() => go("integracoes")} title="Ver fontes de dados"
            className={`ml-auto rounded-sm border px-2 py-0.5 text-sm lg:ml-6 ${live.length ? "border-good text-good" : "border-dashed border-warn text-warn"}`}>
            {live.length ? `${live.length} ${live.length > 1 ? "fontes reais" : "fonte real"}${mixed ? " + simulados" : ""}` : "Dados simulados"}
          </button>
          <Clock />
          <span className="hidden text-sm sm:inline">{user.name}</span>
          <button type="button" onClick={logout} aria-label="Sair" title="Sair" className="grid size-9 place-items-center text-dim hover:text-ink"><LogOut size={16} /></button>
        </header>

        <nav aria-label="Módulos" className={`${menu ? "fixed inset-x-0 bottom-0 top-12 z-30" : "hidden"} overflow-auto border-r border-line bg-panel py-2 lg:static lg:block`}>
          {MODULES.map(({ id, label, what, icon: Icon }) => (
            <button key={id} type="button" onClick={() => go(id)} aria-current={module === id ? "page" : undefined}
              className={`flex w-full items-center gap-3 border-l-2 px-3 py-1.5 text-left ${module === id ? "border-volt bg-volt-deep" : "border-transparent hover:bg-raised"} ${id === "auditoria" ? "mt-2 border-t border-t-line pt-3" : ""}`}>
              <Icon size={17} className={`shrink-0 ${module === id ? "text-volt-ink" : "text-dim"}`} />
              <span className="min-w-0 leading-tight">
                <span className="block font-medium">{label}</span>
                <span className="block text-[13px] text-dim">{what}</span>
              </span>
            </button>
          ))}
        </nav>

        <div className="print-parent flex min-h-0 min-w-0 flex-col">
          <main className="print-parent min-h-0 flex-1"><View key={module} /></main>
          <Terminal />
        </div>
      </div>
    </ArgusContext.Provider>
  );
}

export function Brand({ large = false }: { large?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <svg width={large ? 40 : 22} height={large ? 40 : 22} viewBox="0 0 24 24" fill="none" stroke="#338ced" strokeWidth="1.6" aria-hidden>
        <path d="M1.5 12C5 6 8.5 4.5 12 4.5S19 6 22.5 12C19 18 15.5 19.5 12 19.5S5 18 1.5 12Z" />
        <circle cx="12" cy="12" r="4.2" /><circle cx="12" cy="12" r="1.2" fill="#e8edf4" stroke="none" />
      </svg>
      <span className={`whitespace-nowrap font-semibold ${large ? "text-4xl" : "text-lg"}`}>ARGUS OS</span>
    </span>
  );
}

function Clock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const update = () => setNow(new Date());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time className="ml-auto hidden font-mono text-[13px] tabular-nums md:inline">
      {now && <>{now.toLocaleTimeString("pt-BR")} <span className="text-dim">/ {now.toISOString().slice(11, 19)} UTC</span></>}
    </time>
  );
}
