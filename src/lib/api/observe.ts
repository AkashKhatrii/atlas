export const REQUEST_ID_HEADER = "x-request-id";

/** Reuses the id the browser sent so a phone's diagnostics line up with the server logs. */
export function requestIdFor(request: Request | undefined) {
  const given = request?.headers.get(REQUEST_ID_HEADER);
  return given && /^[A-Za-z0-9_-]{6,64}$/.test(given) ? given : crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

export interface RequestLogEntry {
  requestId: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  outcome?: string;
  error?: string;
  [key: string]: unknown;
}

/** One JSON line per request; searchable by requestId in the Vercel runtime logs. */
export function logRequest(entry: RequestLogEntry) {
  const line = JSON.stringify({ msg: "api", ...entry, ms: Math.round(entry.ms) });
  if (entry.status >= 500 || entry.outcome === "error") console.error(line);
  else if (entry.status >= 400 || (entry.outcome && entry.outcome !== "ok")) console.warn(line);
  else console.info(line);
}

export function withRequestId(response: Response, requestId: string) {
  try {
    response.headers.set(REQUEST_ID_HEADER, requestId);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    copy.headers.set(REQUEST_ID_HEADER, requestId);
    return copy;
  }
}
