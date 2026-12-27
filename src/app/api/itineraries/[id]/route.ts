import { z } from "zod";
import { ApiError, handler, json } from "@/lib/api/http";
import { supabaseForRequest } from "@/lib/supabase/server";
import { cloudTripSchema } from "@/lib/validation/trip";

async function tripId(ctx: RouteContext<"/api/itineraries/[id]">) {
  const parsed = z.uuid().safeParse((await ctx.params).id);
  if (!parsed.success) throw new ApiError(404, "Trip not found");
  return parsed.data;
}

export const GET = handler(async (request: Request, ctx: RouteContext<"/api/itineraries/[id]">) => {
  const id = await tripId(ctx);
  const { db } = await supabaseForRequest(request);
  const { data, error } = await db.rpc("get_itinerary", { p_id: id });
  if (error) {
    const message = /schema cache|Could not find the function/i.test(error.message)
      ? "Cloud trip storage is not set up yet. Apply the Supabase migrations and seed."
      : `Could not load trip: ${error.message}`;
    throw new ApiError(502, message);
  }
  if (!data) throw new ApiError(404, "Trip not found");
  return json({ trip: cloudTripSchema.parse(data) });
});

export const DELETE = handler(async (request: Request, ctx: RouteContext<"/api/itineraries/[id]">) => {
  const id = await tripId(ctx);
  const { db } = await supabaseForRequest(request);
  const { data, error } = await db.from("itineraries").delete().eq("id", id).select("id");
  if (error) throw new ApiError(502, `Could not delete trip: ${error.message}`);
  if (!data?.length) throw new ApiError(404, "Trip not found");
  return new Response(null, { status: 204 });
});
