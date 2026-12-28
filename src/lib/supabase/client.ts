"use client";

import { createBrowserClient } from "@supabase/ssr";
import { isAuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, publicEnv } from "@/config/env";

let client: SupabaseClient | null = null;
let ready: Promise<void> | null = null;

/** Browser Supabase client (anon key + user session kept in cookies). Null when not configured. */
export function getSupabaseBrowser(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  client ??= createBrowserClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    cookieOptions: { secure: window.location.protocol === "https:" },
  });
  return client;
}

/** Resolves once a session saved by older builds in localStorage has moved into cookies. */
export function supabaseSessionReady(): Promise<void> {
  const supabase = getSupabaseBrowser();
  if (!supabase) return Promise.resolve();
  ready ??= moveLegacySession(supabase).catch((error) => {
    console.warn("[auth] could not restore the previous session", error);
  });
  return ready;
}

async function moveLegacySession(supabase: SupabaseClient) {
  const key = `sb-${new URL(publicEnv.supabaseUrl).hostname.split(".")[0]}-auth-token`;
  const raw = window.localStorage.getItem(key);
  if (!raw) return;
  const { data } = await supabase.auth.getSession();
  const legacy = JSON.parse(raw) as { access_token?: string; refresh_token?: string };
  if (!data.session && legacy.access_token && legacy.refresh_token) {
    const { error } = await supabase.auth.setSession({
      access_token: legacy.access_token,
      refresh_token: legacy.refresh_token,
    });
    // Keep the old copy when offline so the next launch can try again.
    if (error && isAuthRetryableFetchError(error)) return;
  }
  window.localStorage.removeItem(key);
}

/** Asks the server to rewrite the session cookies so Safari keeps them past seven days. */
export function renewAuthCookies() {
  void fetch("/api/auth/cookies", { method: "POST", credentials: "same-origin", cache: "no-store" }).catch(() => {});
}
