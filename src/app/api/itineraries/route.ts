import { z } from "zod";
import { ApiError, handler, json, parseBody } from "@/lib/api/http";
import { cloudStorageError, supabaseForRequest } from "@/lib/supabase/server";
import { cloudTripSchema } from "@/lib/validation/trip";

export const GET = handler(async (request: Request) => {
  const { db } = await supabaseForRequest(request);
  const { data, error } = await db.rpc("list_itineraries");
  if (error) throw new ApiError(502, cloudStorageError("load trips", error.message));
  return json({ trips: z.array(cloudTripSchema).parse(data ?? []) });
});

export const POST = handler(async (request: Request) => {
  const { db } = await supabaseForRequest(request);
  const { trip } = await parseBody(request, z.object({ trip: cloudTripSchema }));
  const { data, error } = await db.rpc("save_itinerary", { p_trip: trip });
  if (error) {
    if (error.code === "P0002") throw new ApiError(404, "Trip not found");
    if (error.code === "22023") throw new ApiError(422, error.message);
    throw new ApiError(502, cloudStorageError("save trip", error.message));
  }
  return json({ trip: cloudTripSchema.parse(data) });
});
