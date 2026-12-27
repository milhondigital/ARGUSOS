import type { SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
let client: Promise<SupabaseClient> | null = null;

function getClient() {
  if (!url || !key) return null;
  client ??= import("@supabase/supabase-js").then((m) => m.createClient(url, key));
  return client;
}

export async function supabaseToken(): Promise<string | null> {
  const c = await getClient();
  return c ? ((await c.auth.getSession()).data.session?.access_token ?? null) : null;
}

export async function supabaseLogin(email: string, password: string) {
  const c = await getClient();
  if (!c) throw new Error("Configure as variáveis NEXT_PUBLIC_SUPABASE_* no frontend.");
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error("E-mail ou senha incorretos.");
}

export async function supabaseLogout() {
  await (await getClient())?.auth.signOut();
}
