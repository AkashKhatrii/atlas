"use client";

import { getSupabaseBrowser } from "@/lib/supabase/client";
import { tripSchema } from "@/lib/validation/trip";
import { cloudSchemaMissing, withCloudIds } from "./cloud-ids";
import type { Trip } from "./types";

export interface TripRepository {
  kind: "local" | "cloud";
  list(): Promise<Trip[]>;
  get(id: string): Promise<Trip | null>;
  save(trip: Trip): Promise<Trip>;
  remove(id: string): Promise<void>;
}

const STORAGE_KEY = "atlas.trips.v1";

function readLocal(): Trip[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]") as unknown[];
    const trips: Trip[] = [];
    for (const item of raw) {
      const parsed = tripSchema.safeParse(item);
      if (parsed.success) trips.push(parsed.data);
      else console.warn("[trips] dropping invalid stored trip", parsed.error.issues[0]);
    }
    return trips;
  } catch (error) {
    console.error("[trips] could not read local trips", error);
    return [];
  }
}

function writeLocal(trips: Trip[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trips));
  } catch (error) {
    throw new Error(`Could not save to this device's storage: ${(error as Error).message}`);
  }
}

/** Guest mode: trips stored in this browser. */
export const localTripRepository: TripRepository = {
  kind: "local",
  async list() {
    return readLocal().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async get(id) {
    return readLocal().find((t) => t.id === id) ?? null;
  },
  async save(trip) {
    const valid = tripSchema.parse(trip);
    const trips = readLocal().filter((t) => t.id !== trip.id);
    writeLocal([valid, ...trips]);
    return valid;
  },
  async remove(id) {
    writeLocal(readLocal().filter((t) => t.id !== id));
  },
};

async function authedFetch(path: string, init: RequestInit = {}) {
  const supabase = getSupabaseBrowser();
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  const token = data.session?.access_token;
  if (!token) throw new Error("Not signed in");
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...init.headers },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    const ref = res.headers.get("x-request-id");
    throw new Error(`${body.error ?? `Request failed (${res.status})`}${ref ? ` (Ref ${ref})` : ""}`);
  }
  return res;
}

async function cloudOrDevice<T>(cloud: () => Promise<T>, device: () => Promise<T>) {
  try {
    return await cloud();
  } catch (error) {
    // A signed-in phone can still plan when the Supabase schema has not been applied yet.
    if (cloudSchemaMissing(error)) return device();
    throw error;
  }
}

/** Signed-in mode: trips stored in Supabase, protected by Row Level Security. */
export const cloudTripRepository: TripRepository = {
  kind: "cloud",
  async list() {
    return cloudOrDevice(
      async () => {
        const res = await authedFetch("/api/itineraries");
        return ((await res.json()) as { trips: Trip[] }).trips;
      },
      () => localTripRepository.list(),
    );
  },
  async get(id) {
    return cloudOrDevice(async () => {
      const res = await authedFetch(`/api/itineraries/${id}`).catch((e: Error) => {
        if (/not found/i.test(e.message)) return null;
        throw e;
      });
      return res ? ((await res.json()) as { trip: Trip }).trip : null;
    }, () => localTripRepository.get(id));
  },
  async save(trip) {
    const ready = withCloudIds(trip);
    return cloudOrDevice(async () => {
      const res = await authedFetch("/api/itineraries", { method: "POST", body: JSON.stringify({ trip: ready }) });
      return ((await res.json()) as { trip: Trip }).trip;
    }, () => localTripRepository.save(ready));
  },
  async remove(id) {
    return cloudOrDevice(
      async () => {
        await authedFetch(`/api/itineraries/${id}`, { method: "DELETE" });
      },
      () => localTripRepository.remove(id),
    );
  },
};
