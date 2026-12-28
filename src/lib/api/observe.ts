import { AsyncLocalStorage } from "node:async_hooks";

export const REQUEST_ID_HEADER = "x-request-id";

interface RequestContext {
  requestId: string;
  llmCalls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

const requestContext = new AsyncLocalStorage<RequestContext>();

/** Runs `fn` with a request id that AI provider calls inside it are logged and totalled against. */
export function runWithRequest<T>(requestId: string, fn: () => T): T {
  return requestContext.run({ requestId, llmCalls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 }, fn);
}

/** One JSON line per AI provider call (each retry counts), matching what the provider bills. */
export function currentRequestId(): string | undefined {
  return requestContext.getStore()?.requestId;
}

export function logLlmCall(call: {
  engine: string;
  model: string;
  ms: number;
  ok: boolean;
  status?: number;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  /** The reply stopped at the output limit, so its JSON is usually incomplete. */
  truncated?: boolean;
  error?: string;
}) {
  const ctx = requestContext.getStore();
  if (ctx) {
    ctx.llmCalls += 1;
    ctx.inputTokens += call.inputTokens ?? 0;
    ctx.outputTokens += call.outputTokens ?? 0;
    ctx.costUsd += call.costUsd ?? 0;
  }
  const line = JSON.stringify({ msg: "llm", requestId: ctx?.requestId, ...call, ms: Math.round(call.ms) });
  if (call.ok) console.info(line);
  else console.warn(line);
}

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
  const ctx = requestContext.getStore();
  const llm = ctx?.llmCalls
    ? {
        llmCalls: ctx.llmCalls,
        inputTokens: ctx.inputTokens,
        outputTokens: ctx.outputTokens,
        estCostUsd: Number(ctx.costUsd.toFixed(4)),
      }
    : {};
  const line = JSON.stringify({ msg: "api", ...entry, ...llm, ms: Math.round(entry.ms) });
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
