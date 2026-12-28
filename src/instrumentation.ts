import type { Instrumentation } from "next";

/** Server errors outside the API wrapper (page renders, route crashes) as one JSON log line. */
export const onRequestError: Instrumentation.onRequestError = (err, request, context) => {
  const header = request.headers["x-request-id"];
  console.error(
    JSON.stringify({
      msg: "server_error",
      requestId: Array.isArray(header) ? header[0] : header,
      method: request.method,
      path: request.path.split("?")[0],
      route: context.routePath,
      routeType: context.routeType,
      error: err instanceof Error ? err.message : String(err),
      digest: typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined,
    }),
  );
};
