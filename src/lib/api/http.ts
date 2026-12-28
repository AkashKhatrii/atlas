import { unstable_rethrow } from "next/navigation";
import { z, type ZodType } from "zod";
import { logRequest, requestIdFor, runWithRequest, withRequestId } from "./observe";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export function json<T>(data: T, init?: ResponseInit) {
  return Response.json(data, init);
}

export function errorResponse(error: unknown, requestId?: string) {
  if (error instanceof ApiError) {
    return Response.json({ error: error.message, details: error.details, requestId }, { status: error.status });
  }
  if (error instanceof z.ZodError) {
    return Response.json({ error: "Invalid request", details: z.flattenError(error), requestId }, { status: 400 });
  }
  console.error("[api] unexpected error", requestId ?? "", error);
  return Response.json({ error: "Something went wrong. Please try again.", requestId }, { status: 500 });
}

export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON");
  }
  return schema.parse(raw);
}

export function handler<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    const request = args[0] instanceof Request ? args[0] : undefined;
    const requestId = requestIdFor(request);
    return runWithRequest(requestId, () => observed(fn, args, request, requestId));
  };
}

async function observed<A extends unknown[]>(
  fn: (...args: A) => Promise<Response>,
  args: A,
  request: Request | undefined,
  requestId: string,
) {
  const started = performance.now();
  let response: Response;
  let failure: string | undefined;
  try {
    response = await fn(...args);
  } catch (error) {
    unstable_rethrow(error);
    failure =
      error instanceof z.ZodError
        ? error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ")
        : error instanceof Error
          ? error.message
          : String(error);
    response = errorResponse(error, requestId);
  }
  logRequest({
    requestId,
    method: request?.method ?? "GET",
    path: request ? new URL(request.url).pathname : "",
    status: response.status,
    ms: performance.now() - started,
    error: failure,
  });
  return withRequestId(response, requestId);
}
