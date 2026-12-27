"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseToken } from "./supabase";

const KEY = "argus.session";
let demoToken: string | null = null;
let transport: typeof fetch = (input, init) => fetch(input, init);
let onExpired: () => void = () => {};

/** A prévia estática troca o transporte por um backend simulado no navegador. */
export const setTransport = (t: typeof fetch) => { transport = t; };
export const setExpiredHandler = (fn: () => void) => { onExpired = fn; };

export function setDemoToken(token: string | null) {
  demoToken = token;
  try {
    if (token) sessionStorage.setItem(KEY, token);
    else sessionStorage.removeItem(KEY);
  } catch { /* armazenamento bloqueado: a sessão vive só em memória */ }
}
export function restoreDemoToken() {
  try { demoToken = sessionStorage.getItem(KEY); } catch { demoToken = null; }
  return demoToken;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const token = demoToken ?? (await supabaseToken());
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let res: Response;
  try {
    res = await transport(`/api${path}`, { ...init, headers });
  } catch {
    throw new ApiError("Sem conexão com o servidor do ARGUS.", 0);
  }
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.detail;
    if (res.status === 401 && token) onExpired();
    const fallback = res.status === 422
      ? "Confira os campos preenchidos."
      : `O servidor do ARGUS não respondeu como esperado (${res.status}).`;
    throw new ApiError(typeof detail === "string" ? detail : fallback, res.status);
  }
  return res;
}

const json = async <T,>(path: string, method: string, body?: unknown): Promise<T> => {
  const res = await request(path, {
    method,
    ...(body !== undefined && {
      body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
    }),
  });
  return res.status === 204 ? (undefined as T) : res.json();
};

const upload = (path: string, file: Blob) => {
  const body = new FormData();
  body.append("file", file);
  return request(path, { method: "POST", body });
};

export const api = {
  get: <T,>(path: string) => json<T>(path, "GET"),
  post: <T,>(path: string, body?: unknown) => json<T>(path, "POST", body),
  patch: <T,>(path: string, body: unknown) => json<T>(path, "PATCH", body),
  del: (path: string) => json<void>(path, "DELETE"),
  blob: async (path: string) => (await request(path)).blob(),
  upload: async <T,>(path: string, file: Blob): Promise<T> => (await upload(path, file)).json(),
  uploadBlob: async (path: string, file: Blob) => (await upload(path, file)).blob(),
};

export const message = (e: unknown) => (e instanceof Error ? e.message : "Algo falhou.");

export function useApi<T>(path: string | null, everyMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);

  const reload = useCallback(async () => {
    if (!path) return;
    const id = ++run.current;
    try {
      const next = await api.get<T>(path);
      if (id === run.current) { setData(next); setError(null); }
    } catch (e) {
      if (id === run.current) setError(message(e));
    }
  }, [path]);

  useEffect(() => {
    setData(null);
    setError(null);
    void reload();
    const timer = everyMs
      ? setInterval(() => { if (!document.hidden) void reload(); }, everyMs)
      : undefined;
    return () => { run.current++; clearInterval(timer); };
  }, [reload, everyMs]);

  return { data, error, reload, setData };
}
