import { z } from "zod";
import { assistantEngine, runAssistant } from "@/features/ai/engine";
import { ApiError, handler, json, parseBody } from "@/lib/api/http";
import { rateLimit } from "@/lib/api/rate-limit";
import { tripSchema } from "@/lib/validation/trip";
import { CURRENCIES } from "@/types/domain";

const chatSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(4000) }))
    .min(1)
    .max(30),
  trip: tripSchema.nullable(),
  currency: z.enum(CURRENCIES),
});

export const GET = handler(async () => json({ engine: assistantEngine() }));

export const POST = handler(async (request: Request) => {
  const limited = rateLimit(request, "ai", { limit: 20, windowMs: 60_000 });
  if (limited) throw new ApiError(429, `Too many assistant requests. Try again in ${limited} s.`);
  const { messages, trip, currency } = await parseBody(request, chatSchema);
  if (messages.at(-1)?.role !== "user") throw new ApiError(400, "The last message must come from the user.");
  try {
    return json(await runAssistant(messages, { trip, currency }));
  } catch (error) {
    throw new ApiError(502, (error as Error).message || "The assistant is unavailable right now.");
  }
});
