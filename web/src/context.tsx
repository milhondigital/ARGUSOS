"use client";

import { createContext, useContext } from "react";
import type { ModuleId } from "./lib/modules";
import type { ArgusEvent, Config, Connector, Me } from "./lib/types";

export interface Focus { lat: number; lon: number; zoom?: number }

export interface Argus {
  user: Me;
  config: Config;
  module: ModuleId;
  go: (id: ModuleId) => void;
  events: ArgusEvent[] | null;
  eventErrors: string[];
  connectors: Connector[] | null;
  /** Atualiza eventos e integrações depois de uma mudança. */
  refresh: () => void;
  focus: Focus | null;
  setFocus: (f: Focus) => void;
  selected: string | null;
  select: (id: string | null) => void;
  can: (permission: string) => boolean;
  logout: () => void;
}

export const ArgusContext = createContext<Argus | null>(null);

export function useArgus() {
  const value = useContext(ArgusContext);
  if (!value) throw new Error("useArgus fora do ArgusContext");
  return value;
}
