"use client";

import { publicEnv } from "@/config/env";

/** One API call (or uncaught error) seen by this browser. Paths only: no query strings, bodies or tokens. */
export interface RequestRecord {
  id: string;
  at: string;
  method: string;
  path: string;
  status: number | null;
  ok: boolean;
  ms: number;
  error?: string;
  stage?: string;
  background?: boolean;
  offline?: boolean;
}

const STORAGE_KEY = "atlas.requests.v1";
const MAX_RECORDS = 200;
const REQUEST_ID_HEADER = "x-request-id";

let records: RequestRecord[] | null = null;
const listeners = new Set<() => void>();
let lastHiddenAt = 0;
let installed = false;

function load(): RequestRecord[] {
  if (records) return records;
  try {
    records = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]") as RequestRecord[];
  } catch {
    records = [];
  }
  return records;
}

function save(next: RequestRecord[]) {
  records = next.slice(-MAX_RECORDS);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Storage full or blocked; keep the in-memory copy.
  }
  for (const listener of listeners) listener();
}

export function recordRequest(record: RequestRecord) {
  save([...load().filter((r) => r.id !== record.id), record]);
}

export function updateRequest(id: string, patch: Partial<RequestRecord>) {
  save(load().map((r) => (r.id === id ? { ...r, ...patch } : r)));
}

export function getRequestRecords(): RequestRecord[] {
  return typeof window === "undefined" ? EMPTY : load();
}
const EMPTY: RequestRecord[] = [];

export function subscribeRequestRecords(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clearRequestRecords() {
  save([]);
}

export function newRequestId() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

/** True when the page was hidden (app switched, screen locked) at any point since `startedAt`. */
export function wentToBackgroundSince(startedAt: number) {
  return lastHiddenAt >= startedAt;
}

export function formatDuration(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 1) return `${Math.round(ms)}ms`;
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

export function isNetworkError(error: unknown) {
  return (
    error instanceof TypeError &&
    /load failed|failed to fetch|networkerror|network connection was lost|terminated|connection dropped/i.test(error.message)
  );
}

/** Turns Safari's bare "Load failed" into what actually happened. */
export function networkFailureMessage(args: { ms: number; requestId: string; background: boolean; during?: string }) {
  const parts = [`The connection dropped after ${formatDuration(args.ms)}${args.during ? ` during ${args.during}` : ""}.`];
  if (typeof navigator !== "undefined" && !navigator.onLine) parts.push("This device is offline.");
  else if (args.background) parts.push("The app went to the background or the screen locked, and phones cut connections there. Keep ATLAS open until it finishes.");
  else parts.push("The server or network closed it before replying.");
  parts.push(`Ref ${args.requestId}.`);
  return parts.join(" ");
}

function trackedPath(url: URL): string | null {
  if (url.origin === window.location.origin) return url.pathname.startsWith("/api/") ? url.pathname : null;
  if (publicEnv.supabaseUrl && url.origin === new URL(publicEnv.supabaseUrl).origin) return `supabase ${url.pathname}`;
  return null;
}

async function errorText(res: Response) {
  const body = (await res
    .clone()
    .json()
    .catch(() => null)) as { error?: string; msg?: string; message?: string; error_description?: string } | null;
  return body?.error ?? body?.error_description ?? body?.msg ?? body?.message ?? res.statusText ?? undefined;
}

/**
 * Wraps `fetch` once so every ATLAS API and Supabase call is timed and kept on this
 * device, and same-origin calls carry an id the server logs alongside the request.
 */
export function installRequestLog() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  const markHidden = () => {
    if (document.visibilityState === "hidden") lastHiddenAt = Date.now();
  };
  document.addEventListener("visibilitychange", markHidden);
  window.addEventListener("pagehide", () => {
    lastHiddenAt = Date.now();
  });
  window.addEventListener("error", (event) =>
    recordRequest({ id: newRequestId(), at: new Date().toISOString(), method: "JS", path: "uncaught error", status: null, ok: false, ms: 0, error: event.message }),
  );
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason as Error | undefined;
    if (reason?.name === "AbortError") return;
    recordRequest({ id: newRequestId(), at: new Date().toISOString(), method: "JS", path: "unhandled rejection", status: null, ok: false, ms: 0, error: reason?.message ?? String(event.reason) });
  });

  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    const path = trackedPath(url);
    if (!path) return original(input, init);

    const id = newRequestId();
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    let nextInit = init;
    if (url.origin === window.location.origin) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (!headers.has(REQUEST_ID_HEADER)) headers.set(REQUEST_ID_HEADER, id);
      nextInit = { ...init, headers };
    }
    const startedAt = Date.now();
    const t0 = performance.now();
    const base = { id, at: new Date(startedAt).toISOString(), method, path };

    try {
      const res = await original(input, nextInit);
      recordRequest({
        ...base,
        id: (url.origin === window.location.origin && res.headers.get(REQUEST_ID_HEADER)) || id,
        status: res.status,
        ok: res.ok,
        ms: performance.now() - t0,
        error: res.ok ? undefined : await errorText(res),
      });
      return res;
    } catch (error) {
      const ms = performance.now() - t0;
      if ((error as Error).name === "AbortError") {
        recordRequest({ ...base, status: null, ok: false, ms, error: "Cancelled" });
        throw error;
      }
      const background = wentToBackgroundSince(startedAt);
      const message = networkFailureMessage({ ms, requestId: id, background });
      const detail = `${message} Browser said: ${(error as Error).message}`;
      recordRequest({ ...base, status: null, ok: false, ms, error: detail, background, offline: !navigator.onLine });
      throw new TypeError(message, { cause: error });
    }
  };
}
