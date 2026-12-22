"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { create } from "zustand";
import { useAuth } from "@/stores/auth";
import { usePreferences } from "@/stores/preferences";
import { toast } from "@/stores/toast";
import { cloudTripRepository, localTripRepository, type TripRepository } from "./repository";
import type { Trip } from "./types";

export function useTripRepository(): TripRepository {
  const session = useAuth((s) => s.session);
  return session ? cloudTripRepository : localTripRepository;
}

export const tripKeys = {
  all: (kind: string) => ["trips", kind] as const,
  one: (kind: string, id: string) => ["trip", kind, id] as const,
};

export function useTrips() {
  const repo = useTripRepository();
  return useQuery({ queryKey: tripKeys.all(repo.kind), queryFn: () => repo.list(), staleTime: 30_000 });
}

export function useTrip(id: string | null | undefined) {
  const repo = useTripRepository();
  const qc = useQueryClient();
  return useQuery({
    queryKey: tripKeys.one(repo.kind, id ?? "none"),
    queryFn: () => repo.get(id!),
    enabled: Boolean(id),
    staleTime: 30_000,
    initialData: () => qc.getQueryData<Trip[]>(tripKeys.all(repo.kind))?.find((t) => t.id === id),
  });
}

// ── Save coordination ────────────────────────────────────────────────────────

type SaveStatus = "idle" | "saving" | "saved" | "error";
export const useSaveStatus = create<{ status: Record<string, SaveStatus>; set: (id: string, s: SaveStatus) => void }>()((set) => ({
  status: {},
  set: (id, s) => set((st) => ({ status: { ...st.status, [id]: s } })),
}));

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const SAVE_DEBOUNCE_MS = 350;

function writeCaches(qc: QueryClient, kind: string, trip: Trip) {
  qc.setQueryData(tripKeys.one(kind, trip.id), trip);
  qc.setQueryData<Trip[]>(tripKeys.all(kind), (list) => {
    const rest = (list ?? []).filter((t) => t.id !== trip.id);
    return [trip, ...rest];
  });
}

/**
 * Applies an itinerary operation optimistically and persists it after a short
 * debounce (rapid drags collapse into one write).
 */
export function useTripEditor(tripId: string | null | undefined) {
  const qc = useQueryClient();
  const repo = useTripRepository();
  const setStatus = useSaveStatus((s) => s.set);

  return useCallback(
    (op: (trip: Trip) => Trip) => {
      if (!tripId) return;
      const current =
        qc.getQueryData<Trip>(tripKeys.one(repo.kind, tripId)) ??
        qc.getQueryData<Trip[]>(tripKeys.all(repo.kind))?.find((t) => t.id === tripId);
      if (!current) return;
      const next = op(current);
      if (next === current) return;
      writeCaches(qc, repo.kind, next);
      setStatus(tripId, "saving");

      clearTimeout(timers.get(tripId));
      timers.set(
        tripId,
        setTimeout(async () => {
          timers.delete(tripId);
          const latest = qc.getQueryData<Trip>(tripKeys.one(repo.kind, tripId));
          if (!latest) return;
          try {
            await repo.save(latest);
            setStatus(tripId, "saved");
          } catch (error) {
            setStatus(tripId, "error");
            toast({ tone: "error", title: "Couldn't save your changes", description: (error as Error).message });
            void qc.invalidateQueries({ queryKey: tripKeys.one(repo.kind, tripId) });
          }
        }, SAVE_DEBOUNCE_MS),
      );
    },
    [qc, repo, tripId, setStatus],
  );
}

export function useCreateTrip() {
  const qc = useQueryClient();
  const repo = useTripRepository();
  const setPrefs = usePreferences((s) => s.set);
  return useMutation({
    mutationFn: (trip: Trip) => repo.save(trip),
    onSuccess: (trip) => {
      writeCaches(qc, repo.kind, trip);
      setPrefs({ activeTripId: trip.id });
    },
    onError: (error) => toast({ tone: "error", title: "Couldn't create trip", description: (error as Error).message }),
  });
}

export function useDeleteTrip() {
  const qc = useQueryClient();
  const repo = useTripRepository();
  const { activeTripId, set } = usePreferences();
  return useMutation({
    mutationFn: (id: string) => repo.remove(id),
    onSuccess: (_d, id) => {
      qc.setQueryData<Trip[]>(tripKeys.all(repo.kind), (list) => (list ?? []).filter((t) => t.id !== id));
      qc.removeQueries({ queryKey: tripKeys.one(repo.kind, id) });
      if (activeTripId === id) set({ activeTripId: null });
    },
    onError: (error) => toast({ tone: "error", title: "Couldn't delete trip", description: (error as Error).message }),
  });
}
