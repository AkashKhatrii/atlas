import { describe, expect, it } from "vitest";
import { cloudSchemaMissing, withCloudIds } from "@/features/itineraries/cloud-ids";
import { createTrip, newStop } from "@/features/itineraries/operations";
import { cloudTripSchema } from "@/lib/validation/trip";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe("withCloudIds", () => {
  it("rewrites prefixed draft ids so a signed-in save passes the cloud schema", () => {
    const trip = createTrip({ name: "Alps", dayCount: 1, startDate: "2027-06-14" });
    const prefixed = {
      ...trip,
      days: [{ ...trip.days[0], id: `day_${trip.days[0].id}`, stops: [{ ...newStop("zurich"), id: `stop_${trip.id}` }] }],
    };
    expect(cloudTripSchema.safeParse(prefixed).success).toBe(false);
    const ready = withCloudIds(prefixed);
    expect(ready.id).toMatch(UUID);
    expect(ready.days[0].id).toMatch(UUID);
    expect(ready.days[0].stops[0].id).toMatch(UUID);
    expect(cloudTripSchema.safeParse(ready).success).toBe(true);
  });

  it("reads back an undated trip, which the database returns without a startDate key", () => {
    const trip = withCloudIds(createTrip({ name: "Vietnam", dayCount: 2 }));
    const { startDate: _dropped, ...fromDatabase } = trip;
    const parsed = cloudTripSchema.safeParse(fromDatabase);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.startDate).toBeNull();
  });

  it("keeps ids that are already UUIDs", () => {
    const trip = createTrip({ name: "Alps", dayCount: 1 });
    expect(withCloudIds(trip).id).toBe(trip.id);
    expect(withCloudIds(trip).days[0].id).toBe(trip.days[0].id);
  });
});

describe("cloudSchemaMissing", () => {
  it("recognises a Supabase project that has no itinerary schema", () => {
    expect(cloudSchemaMissing(new Error("Could not load trips: Could not find the function public.list_itineraries without parameters in the schema cache"))).toBe(true);
    expect(cloudSchemaMissing(new Error("Cloud trip storage is not set up yet. Apply the Supabase migrations and seed."))).toBe(true);
    expect(cloudSchemaMissing(new Error("Sign in to sync trips"))).toBe(false);
  });
});
