import { uid } from "@/lib/utils";
import type { Trip } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const cloudId = (id: string) => (UUID.test(id) ? id : uid());

/** Cloud rows use UUID keys. Older drafts used prefixed ids such as `day_…`. */
export function withCloudIds(trip: Trip): Trip {
  return {
    ...trip,
    id: cloudId(trip.id),
    days: trip.days.map((day) => ({
      ...day,
      id: cloudId(day.id),
      stops: day.stops.map((stop) => ({ ...stop, id: cloudId(stop.id) })),
    })),
    expenses: trip.expenses.map((expense) => ({ ...expense, id: cloudId(expense.id) })),
  };
}

export function cloudSchemaMissing(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return /schema cache|Could not find the function|Cloud trip storage is not set up/i.test(message);
}
