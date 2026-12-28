import { z } from "zod";
import { fitMissingPlaces, listMissingPlaces } from "@/features/ai/missing-places";
import { AiPlannerError } from "@/features/ai/llm";
import { ApiError, handler, json, parseBody } from "@/lib/api/http";
import { rateLimit } from "@/lib/api/rate-limit";
import { tripSchema } from "@/lib/validation/trip";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list"), trip: tripSchema, extras: z.boolean().default(true) }),
  z.object({
    action: z.literal("fit"),
    trip: tripSchema,
    slugs: z.array(z.string().regex(/^[a-z0-9-]{1,80}$/)).min(1).max(12),
  }),
]);

export const POST = handler(async (request: Request) => {
  const limited = rateLimit(request, "missing-places", { limit: 20, windowMs: 60_000 });
  if (limited) throw new ApiError(429, `Too many missing-place requests. Try again in ${limited} s.`);
  const body = await parseBody(request, bodySchema);
  try {
    if (body.action === "list") return json(await listMissingPlaces(body.trip, { extras: body.extras, signal: request.signal }));
    return json(await fitMissingPlaces(body.trip, body.slugs, { signal: request.signal }));
  } catch (error) {
    if (error instanceof AiPlannerError && error.code === "unavailable") throw new ApiError(503, error.message);
    throw new ApiError(502, error instanceof Error ? error.message : "The missing-place check could not be completed.");
  }
});
