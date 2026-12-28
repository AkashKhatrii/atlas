"use client";

import { ArrowLeft, ArrowRight, Check, Compass, LoaderCircle, Minus, Plus, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { NewTripDialog } from "@/components/itinerary/trips-overview";
import { CategoryIcon } from "@/components/map/category-icon";
import { ModeIcon, MODE_LABELS } from "@/components/routing/mode-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { CATEGORY_STYLES } from "@/config/categories";
import { bestPlanningModel, planningModelsFor, type PlanningModel } from "@/features/ai/planning-models";
import { useCountries } from "@/features/destinations/hooks";
import type { DraftResult, Pace } from "@/features/itineraries/draft";
import { useCreateTrip } from "@/features/itineraries/hooks";
import { TRAVEL_MODES, type PlanningMode, type TravelMode } from "@/features/itineraries/types";
import { isNetworkError, networkFailureMessage, updateRequest, wentToBackgroundSince } from "@/lib/diagnostics/request-log";
import { cn } from "@/lib/utils";
import { usePreferences } from "@/stores/preferences";
import { toast } from "@/stores/toast";
import { CATEGORIES, EXCLUSIONS, EXPERIENCE_TYPES, type Category, type Exclusion, type ExperienceType } from "@/types/domain";

const STEPS = ["Where", "When", "Who", "Pace", "Plan"] as const;
const MAX_COUNTRIES = 5;
const INTERESTS = CATEGORIES.filter((c) => c !== "city");

type AiStageId = "intent" | "research" | "route" | "days" | "validate" | "rate" | "review";
const AI_STAGES: { id: AiStageId; label: string }[] = [
  { id: "intent", label: "Understanding your travel preferences" },
  { id: "research", label: "Researching destinations and experiences" },
  { id: "route", label: "Designing your route and overnight stays" },
  { id: "days", label: "Building your daily itinerary" },
  { id: "validate", label: "Checking travel times and opening hours" },
  { id: "rate", label: "Rating the trip" },
  { id: "review", label: "Reviewing and refining your trip" },
];

type StageState = { status: "pending" | "running" | "done"; detail?: string };
type AiProviderOption = {
  engine: "deepseek" | "anthropic";
  label: string;
  model: string;
  models: PlanningModel[];
  configured: boolean;
};

const FALLBACK_AI_PROVIDERS: AiProviderOption[] = [
  { engine: "deepseek", label: "DeepSeek", model: bestPlanningModel("deepseek"), models: planningModelsFor("deepseek"), configured: true },
  { engine: "anthropic", label: "Claude", model: bestPlanningModel("anthropic"), models: planningModelsFor("anthropic"), configured: true },
];

const PACE_OPTIONS: { value: Pace; label: string; hint: string }[] = [
  { value: "relaxed", label: "Relaxed", hint: "Fewer stops, more breaks, lighter travel days" },
  { value: "balanced", label: "Balanced", hint: "A realistic mix of sightseeing and rest" },
  { value: "packed", label: "Packed", hint: "Longer days, still within practical travel time" },
];

const withRef = (message: string, requestId: string | null) => (requestId ? `${message} (Ref ${requestId})` : message);

async function requestDraft(body: unknown, signal?: AbortSignal): Promise<DraftResult> {
  const res = await fetch("/api/trips/draft", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as DraftResult & { error?: string };
  if (!res.ok) throw new Error(withRef(data.error ?? "Couldn't build a draft right now.", res.headers.get("x-request-id")));
  return data;
}

async function requestAiDraft(
  body: unknown,
  onProgress: (event: { stage: AiStageId; status: "running" | "done"; detail?: string; log?: string }) => void,
  signal: AbortSignal,
): Promise<DraftResult> {
  const startedAt = Date.now();
  const res = await fetch("/api/trips/draft/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const requestId = res.headers.get("x-request-id");
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(withRef(data.error ?? "AI planning couldn't start right now.", requestId));
  }
  const reader = res.body?.getReader();
  if (!reader) throw new Error("AI planning stream was unavailable.");
  const decoder = new TextDecoder();
  let buffer = "";
  let result: DraftResult | null = null;
  let stage: AiStageId | undefined;
  const fail = (error: string, extra: { background?: boolean } = {}) => {
    if (requestId) updateRequest(requestId, { ok: false, ms: Date.now() - startedAt, stage, error, ...extra });
    return new Error(error);
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line) as
          | { type: "meta" | "heartbeat" }
          | { type: "progress"; event: { stage: AiStageId; status: "running" | "done"; detail?: string; log?: string } }
          | { type: "complete"; result: DraftResult }
          | { type: "error"; error: string };
        if (msg.type === "progress") {
          stage = msg.event.stage;
          onProgress(msg.event);
        } else if (msg.type === "complete") result = msg.result;
        else if (msg.type === "error") throw fail(withRef(msg.error, requestId));
      }
    }
  } catch (error) {
    if (signal.aborted || !isNetworkError(error)) throw error;
    const background = wentToBackgroundSince(startedAt);
    const during = stage ? `“${AI_STAGES.find((s) => s.id === stage)?.label}”` : undefined;
    throw fail(networkFailureMessage({ ms: Date.now() - startedAt, requestId: requestId ?? "unknown", background, during }), { background });
  }
  if (!result) throw fail(withRef("AI planning ended without a completed itinerary.", requestId));
  if (requestId) updateRequest(requestId, { ms: Date.now() - startedAt, stage: "complete" });
  return result;
}

export function GuidedStart() {
  const router = useRouter();
  const params = useSearchParams();
  const prefs = usePreferences();
  const create = useCreateTrip();
  const { data: countries } = useCountries();
  const live = (countries ?? []).filter((c) => c.status === "live").sort((a, b) => a.name.localeCompare(b.name));

  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<string[]>(() => {
    const code = params.get("country")?.toUpperCase();
    return code && /^[A-Z]{2}$/.test(code) ? [code] : [];
  });
  const [startDate, setStartDate] = useState("");
  const [days, setDays] = useState(6);
  const [travelers, setTravelers] = useState(prefs.travelers);
  const [mode, setMode] = useState<TravelMode>(prefs.defaultMode);
  const [pace, setPace] = useState<Pace>("balanced");
  const [interests, setInterests] = useState<Category[]>([]);
  const [exclusions, setExclusions] = useState<Exclusion[]>([]);
  const [preferences, setPreferences] = useState<ExperienceType[]>([]);
  const [firstVisit, setFirstVisit] = useState(true);
  const [party, setParty] = useState<"solo" | "couple" | "family" | "friends">("couple");
  const [originPlace, setOriginPlace] = useState("");
  const [arrivalPlace, setArrivalPlace] = useState("");
  const [departurePlace, setDeparturePlace] = useState("");
  const [arrivalTime, setArrivalTime] = useState("");
  const [departureTime, setDepartureTime] = useState("");
  const [walkingTolerance, setWalkingTolerance] = useState<"low" | "moderate" | "high">("moderate");
  const [stayStyle, setStayStyle] = useState<"one-base" | "few-bases" | "flexible">("few-bases");
  const [visitAllCountries, setVisitAllCountries] = useState(true);
  const [maxTravelMin, setMaxTravelMin] = useState<number | "">("");
  const [instructions, setInstructions] = useState("");
  const [planningMode, setPlanningMode] = useState<PlanningMode>("ai");
  const [aiEngine, setAiEngine] = useState<"deepseek" | "anthropic">("deepseek");
  const [aiModel, setAiModel] = useState(bestPlanningModel("deepseek"));
  const [aiProviders, setAiProviders] = useState<AiProviderOption[]>(FALLBACK_AI_PROVIDERS);

  useEffect(() => {
    let active = true;
    fetch("/api/trips/draft/ai")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { defaultEngine?: "deepseek" | "anthropic"; providers?: AiProviderOption[] } | null) => {
        if (!active || !data) return;
        const providers = data.providers?.filter((provider) => provider.models?.length) ?? [];
        if (providers.length) setAiProviders(providers);
        const engine = data.defaultEngine ?? "deepseek";
        const chosen = (providers.length ? providers : FALLBACK_AI_PROVIDERS).find((provider) => provider.engine === engine);
        setAiEngine(engine);
        setAiModel(chosen?.models.find((model) => model.bestForPlanning)?.id ?? bestPlanningModel(engine));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [stages, setStages] = useState<Record<AiStageId, StageState>>(() =>
    Object.fromEntries(AI_STAGES.map((s) => [s.id, { status: "pending" }])) as Record<AiStageId, StageState>,
  );
  const [planLog, setPlanLog] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiFailed, setAiFailed] = useState(false);
  const [emptyOpen, setEmptyOpen] = useState(false);

  const toggleCountry = (code: string) =>
    setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : p.length < MAX_COUNTRIES ? [...p, code] : p));
  const toggleInterest = (c: Category) => setInterests((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
  const toggleExclusion = (value: Exclusion) => setExclusions((p) => (p.includes(value) ? p.filter((x) => x !== value) : [...p, value]));
  const togglePreference = (value: ExperienceType) =>
    setPreferences((p) => (p.includes(value) ? p.filter((x) => x !== value) : [...p, value]));

  const canNext = step !== 0 || picked.length > 0;

  const build = async (modeOverride?: PlanningMode) => {
    const activeMode = modeOverride ?? planningMode;
    setBuilding(true);
    setError(null);
    setAiFailed(false);
    const controller = new AbortController();
    abortRef.current = controller;
    if (activeMode === "ai") {
      setStages(Object.fromEntries(AI_STAGES.map((s) => [s.id, { status: "pending" }])) as Record<AiStageId, StageState>);
      setPlanLog([]);
    }
    const payload = {
      countries: picked,
      days,
      startDate: startDate || null,
      travelers,
      mode,
      pace,
      interests,
      exclusions,
      preferences,
      firstVisit,
      party,
      originPlace: originPlace.trim() || null,
      arrivalPlace: arrivalPlace.trim() || null,
      departurePlace: departurePlace.trim() || null,
      arrivalTime: arrivalTime || null,
      departureTime: departureTime || null,
      walkingTolerance,
      stayStyle,
      visitAllCountries: picked.length > 1 ? visitAllCountries : true,
      maxTravelMin: maxTravelMin === "" ? null : maxTravelMin,
      instructions: instructions.trim() || undefined,
      planningMode: activeMode,
      ...(activeMode === "ai" ? { aiEngine, aiModel } : {}),
    };
    try {
      const { trip, warnings, assumptions } =
        activeMode === "ai"
          ? await requestAiDraft(
              payload,
              (ev) => {
                setStages((prev) => ({ ...prev, [ev.stage]: { status: ev.status, detail: ev.detail } }));
                if (ev.log) setPlanLog((prev) => (prev.at(-1) === ev.log ? prev : [...prev, ev.log!]));
              },
              controller.signal,
            )
          : await requestDraft(payload, controller.signal);
      create.mutate(trip, {
        onSuccess: (saved) => {
          router.push(`/trips/${saved.id}`);
          toast({
            title: activeMode === "ai" ? "Your AI-planned trip is ready" : "Your draft is ready",
            description:
              [...(assumptions ?? []), ...warnings].slice(0, 3).join(" ") ||
              "Built from your answers. Change anything — drag stops, swap stays, add days.",
          });
        },
        onSettled: () => setBuilding(false),
      });
    } catch (e) {
      const aborted = controller.signal.aborted;
      setError(aborted ? "Planning cancelled. Your answers are still here." : (e as Error).message);
      if (activeMode === "ai" && !aborted) setAiFailed(true);
      setBuilding(false);
    } finally {
      abortRef.current = null;
    }
  };

  const cancelBuild = () => abortRef.current?.abort();

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="mx-auto max-w-2xl px-5 pb-28 pt-8 md:px-10 md:pt-12">
        <p className="eyebrow">Plan a trip</p>
        <h1 className="mt-1 font-display text-[40px] leading-none text-pine">{TITLES[step]}</h1>

        <ol className="mt-5 flex gap-1.5" aria-label="Progress">
          {STEPS.map((label, i) => (
            <li key={label} className="flex-1">
              <span className={cn("block h-1 rounded-full", i <= step ? "bg-forest" : "bg-sage-50")} />
              <span className={cn("mt-1.5 block text-[11px] font-semibold", i === step ? "text-pine" : "text-faint")}>{label}</span>
            </li>
          ))}
        </ol>

        {/* A steady height keeps Back / Next in place as the steps change. */}
        <section className="mt-7 min-h-[300px]" aria-live="polite">
          {step === 0 && (
            <>
              <p className="text-[13.5px] text-muted">Pick up to {MAX_COUNTRIES} countries. ATLAS plans with its curated places only.</p>
              <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {live.map((c) => {
                  const on = picked.includes(c.code);
                  return (
                    <li key={c.code}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleCountry(c.code)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-left transition-colors",
                          on ? "border-forest bg-sage-50" : "border-line bg-white/70 hover:border-forest/40",
                        )}
                      >
                        <span>
                          <span className="block text-[14px] font-semibold text-ink">{c.name}</span>
                          <span className="block text-[11.5px] text-muted">{c.placeCount} places</span>
                        </span>
                        {on && <Check className="size-4 text-forest" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {!countries && <p className="mt-4 text-[13px] text-muted">Loading countries…</p>}
              {picked.length > 1 && (
                <label className="mt-4 flex items-start gap-2 text-[13px] text-ink">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={visitAllCountries}
                    onChange={(e) => setVisitAllCountries(e.target.checked)}
                  />
                  <span>Visit every selected country if the days allow. Uncheck to treat them as preferences.</span>
                </label>
              )}
            </>
          )}

          {step === 1 && (
            <div className="grid gap-5 sm:grid-cols-2 [&>*]:min-w-0">
              <div>
                <Label htmlFor="start-date">Start date</Label>
                <Input id="start-date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                <p className="mt-1.5 text-[12px] text-muted">Optional. With a date, ATLAS favours places in season.</p>
              </div>
              <div>
                <Label htmlFor="origin-place">Travelling from</Label>
                <Input id="origin-place" value={originPlace} onChange={(e) => setOriginPlace(e.target.value)} placeholder="Optional, e.g. Mumbai or India" />
              </div>
              <div>
                <Label htmlFor="arrival-place">Arrival city</Label>
                <Input id="arrival-place" value={arrivalPlace} onChange={(e) => setArrivalPlace(e.target.value)} placeholder="Optional, e.g. Zurich" />
              </div>
              <div>
                <Label htmlFor="departure-place">Departure city</Label>
                <Input id="departure-place" value={departurePlace} onChange={(e) => setDeparturePlace(e.target.value)} placeholder="Optional" />
              </div>
              <div>
                <Label htmlFor="arrival-time">Arrival time</Label>
                <Input id="arrival-time" type="time" value={arrivalTime} onChange={(e) => setArrivalTime(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="departure-time">Departure time</Label>
                <Input id="departure-time" type="time" value={departureTime} onChange={(e) => setDepartureTime(e.target.value)} />
              </div>
              <div>
                <Label>How many days</Label>
                <Stepper value={days} min={1} max={21} onChange={setDays} unit={days === 1 ? "day" : "days"} label="days" />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid gap-6">
              <div>
                <Label>Travellers</Label>
                <Stepper
                  value={travelers}
                  min={1}
                  max={20}
                  onChange={setTravelers}
                  unit={travelers === 1 ? "traveller" : "travellers"}
                  label="travellers"
                />
              </div>
              <div>
                <Label>Getting around</Label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {TRAVEL_MODES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                      className={cn(
                        "flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3 text-[12.5px] font-semibold transition-colors",
                        mode === m ? "border-forest bg-sage-50 text-pine" : "border-line bg-white/70 text-muted hover:border-forest/40",
                      )}
                    >
                      <ModeIcon mode={m} className="size-5" />
                      {MODE_LABELS[m]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="grid gap-6">
              <div className="grid gap-2 sm:grid-cols-3">
                {PACE_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    aria-pressed={pace === o.value}
                    onClick={() => setPace(o.value)}
                    className={cn(
                      "rounded-xl border px-3.5 py-3 text-left transition-colors",
                      pace === o.value ? "border-forest bg-sage-50" : "border-line bg-white/70 hover:border-forest/40",
                    )}
                  >
                    <span className="block text-[14px] font-semibold text-ink">{o.label}</span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-muted">{o.hint}</span>
                  </button>
                ))}
              </div>
              <div>
                <Label>Interests (optional)</Label>
                <div className="flex flex-wrap gap-2">
                  {INTERESTS.map((c) => {
                    const on = interests.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleInterest(c)}
                        className={cn(
                          "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-semibold transition-colors",
                          on ? "border-forest bg-sage-50 text-pine" : "border-line bg-white/70 text-muted hover:border-forest/40",
                        )}
                      >
                        <CategoryIcon category={c} className="size-3.5" style={{ color: CATEGORY_STYLES[c].color }} />
                        {CATEGORY_STYLES[c].plural}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <Label>What you enjoy (optional)</Label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {EXPERIENCE_TYPES.filter((value) => value !== "religious" && value !== "theme-park" && value !== "museum").map((value) => {
                    const on = preferences.includes(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={on}
                        onClick={() => togglePreference(value)}
                        className={cn(
                          "inline-flex h-8 items-center rounded-full border px-3 text-[12.5px] font-semibold capitalize",
                          on ? "border-forest bg-sage-50 text-pine" : "border-line bg-white/70 text-muted hover:border-forest/40",
                        )}
                      >
                        {value.replace("-", " ")}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <Label>Leave out (optional)</Label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {EXCLUSIONS.map((value) => {
                    const on = exclusions.includes(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleExclusion(value)}
                        className={cn(
                          "inline-flex h-8 items-center rounded-full border px-3 text-[12.5px] font-semibold",
                          on ? "border-forest bg-sage-50 text-pine" : "border-line bg-white/70 text-muted hover:border-forest/40",
                        )}
                      >
                        {value === "religious" ? "Religious attractions" : value === "theme-park" ? "Theme parks" : "Museums"}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-[13px] text-ink">
                  <input type="checkbox" checked={firstVisit} onChange={(e) => setFirstVisit(e.target.checked)} />
                  First visit
                </label>
                <label className="grid gap-1 text-[13px] text-ink">
                  Travelling as
                  <select
                    value={party}
                    onChange={(e) => setParty(e.target.value as typeof party)}
                    className="h-9 rounded-lg border border-line bg-white px-2"
                  >
                    <option value="solo">Solo</option>
                    <option value="couple">Couple</option>
                    <option value="family">Family</option>
                    <option value="friends">Friends</option>
                  </select>
                </label>
              </div>
              <div>
                <Label>Walking</Label>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(["low", "moderate", "high"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={walkingTolerance === value}
                      onClick={() => setWalkingTolerance(value)}
                      className={cn(
                        "rounded-xl border px-3 py-2 text-[12.5px] font-semibold capitalize",
                        walkingTolerance === value ? "border-forest bg-sage-50 text-pine" : "border-line bg-white/70 text-muted",
                      )}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <Label>Overnight bases</Label>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(
                    [
                      ["one-base", "One base"],
                      ["few-bases", "Few bases"],
                      ["flexible", "Flexible"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={stayStyle === value}
                      onClick={() => setStayStyle(value)}
                      className={cn(
                        "rounded-xl border px-3 py-2 text-[12.5px] font-semibold",
                        stayStyle === value ? "border-forest bg-sage-50 text-pine" : "border-line bg-white/70 text-muted",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <Label htmlFor="max-travel">Most travel in a day (minutes, optional)</Label>
                <Input
                  id="max-travel"
                  type="number"
                  min={30}
                  max={360}
                  value={maxTravelMin}
                  onChange={(e) => setMaxTravelMin(e.target.value === "" ? "" : Number(e.target.value))}
                  placeholder="Leave blank for the pace default"
                />
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="flex flex-col gap-6">
              <div>
                <Label htmlFor="trip-instructions">Anything else we should know? (optional)</Label>
                <textarea
                  id="trip-instructions"
                  rows={3}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  disabled={building}
                  placeholder="e.g. First time in Italy — iconic sights, great food, relaxed pace, not too many museums. Skip Gornergrat."
                  className="mt-1.5 w-full rounded-xl border border-line-strong bg-white/80 px-3.5 py-2.5 text-[13.5px] text-ink placeholder:text-faint focus:border-forest focus:outline-none"
                />
              </div>

              <div>
                <Label>How should ATLAS plan your trip?</Label>
                <div className="mt-2 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Planning mode">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={planningMode === "ai"}
                    disabled={building}
                    onClick={() => {
                      setPlanningMode("ai");
                      setError(null);
                      setAiFailed(false);
                    }}
                    className={cn(
                      "flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-colors",
                      planningMode === "ai"
                        ? "border-forest bg-sage-50/70 ring-1 ring-forest/30"
                        : "border-line-strong bg-white/60 hover:border-forest/40",
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[14px] font-bold text-pine">
                        <Sparkles className="size-4 text-forest" /> AI-Powered Planning
                      </span>
                      <Badge tone="live">Recommended</Badge>
                    </div>
                    <p className="text-[12.5px] leading-relaxed text-muted">
                      Let ATLAS research your destination and design a personalized itinerary based on your interests, travel style and preferences.
                    </p>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={planningMode === "standard"}
                    disabled={building}
                    onClick={() => {
                      setPlanningMode("standard");
                      setError(null);
                      setAiFailed(false);
                    }}
                    className={cn(
                      "flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-colors",
                      planningMode === "standard"
                        ? "border-forest bg-sage-50/70 ring-1 ring-forest/30"
                        : "border-line-strong bg-white/60 hover:border-forest/40",
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5 text-[14px] font-bold text-pine">
                      <Compass className="size-4 text-forest" /> Standard Planning
                    </span>
                    <p className="text-[12.5px] leading-relaxed text-muted">
                      Create a trip quickly using ATLAS’s destination data and itinerary planning engine.
                    </p>
                  </button>
                </div>

                {planningMode === "ai" && (
                  <div className="mt-4">
                    <Label>AI provider</Label>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="AI provider">
                      {aiProviders.map((provider) => {
                        const selected = aiEngine === provider.engine;
                        return (
                          <button
                            key={provider.engine}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            disabled={building}
                            onClick={() => {
                              setAiEngine(provider.engine);
                              setAiModel(provider.models.find((model) => model.bestForPlanning)?.id ?? provider.model);
                              setError(null);
                              setAiFailed(false);
                            }}
                            className={cn(
                              "flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition-colors",
                              selected
                                ? "border-forest bg-sage-50/70 ring-1 ring-forest/30"
                                : "border-line-strong bg-white/60 hover:border-forest/40",
                              !provider.configured && "opacity-70",
                            )}
                          >
                            <span className="text-[13px] font-bold text-pine">{provider.label}</span>
                            <Badge tone={provider.configured ? "live" : "estimate"}>
                              {provider.configured ? "Ready" : "Add API key"}
                            </Badge>
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-3">
                      <Label>AI model</Label>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="AI model">
                        {(aiProviders.find((provider) => provider.engine === aiEngine)?.models ?? []).map((model) => {
                          const selected = aiModel === model.id;
                          return (
                            <button
                              key={model.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={building}
                              onClick={() => {
                                setAiModel(model.id);
                                setError(null);
                                setAiFailed(false);
                              }}
                              className={cn(
                                "flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition-colors",
                                selected
                                  ? "border-forest bg-sage-50/70 ring-1 ring-forest/30"
                                  : "border-line-strong bg-white/60 hover:border-forest/40",
                              )}
                            >
                              <div className="min-w-0">
                                <span className="block text-[13px] font-bold text-pine">{model.label}</span>
                                <span className="block truncate text-[11.5px] text-muted">{model.id}</span>
                              </div>
                              {model.bestForPlanning && <Badge tone="live">Best for planning</Badge>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {building && planningMode === "ai" && (
                <div className="rounded-2xl border border-line-strong bg-paper-deep/60 p-4" aria-live="polite">
                  <div className="flex items-center justify-between gap-2">
                    <p className="eyebrow">AI planning in progress</p>
                    <Button variant="ghost" size="sm" onClick={cancelBuild}>
                      <X className="size-3.5" /> Cancel
                    </Button>
                  </div>
                  <ol className="mt-3 flex flex-col gap-2">
                    {AI_STAGES.map((s) => {
                      const st = stages[s.id];
                      return (
                        <li key={s.id} className="flex items-start gap-2.5 text-[13px]">
                          <span className="mt-0.5 grid size-4 shrink-0 place-items-center">
                            {st.status === "done" ? (
                              <Check className="size-3.5 text-forest" />
                            ) : st.status === "running" ? (
                              <LoaderCircle className="size-3.5 animate-spin text-forest" />
                            ) : (
                              <span className="size-1.5 rounded-full bg-line-strong" />
                            )}
                          </span>
                          <span className={cn(st.status === "pending" ? "text-faint" : "text-ink")}>
                            {s.label}
                            {st.detail && <span className="ml-1.5 text-[12px] text-muted">· {st.detail}</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                  {planLog.length > 0 && (
                    <div className="mt-3 border-t border-line pt-3">
                      <p className="eyebrow">Planning log</p>
                      <ol className="mt-2 flex max-h-48 flex-col gap-1.5 overflow-y-auto text-[12px] leading-relaxed text-muted">
                        {planLog.map((line, i) => (
                          <li key={i} className="whitespace-pre-wrap">{line}</li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {error && (
            <div role="alert" className="mt-5 flex flex-col gap-3 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-[13px] text-danger">
              <p>{error}</p>
              {aiFailed && (
                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setPlanningMode("standard");
                      void build("standard");
                    }}
                  >
                    <Compass className="size-3.5" /> Use Standard Planning instead
                  </Button>
                </div>
              )}
            </div>
          )}
        </section>

        <div className="mt-8 flex items-center gap-2">
          {step > 0 ? (
            <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={building}>
              <ArrowLeft /> Back
            </Button>
          ) : (
            <Button variant="ghost" asChild>
              <Link href="/explore">Just explore the map</Link>
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {step < STEPS.length - 1 ? (
              <Button variant="primary" size="lg" onClick={() => setStep(step + 1)} disabled={!canNext}>
                Next <ArrowRight />
              </Button>
            ) : (
              <Button variant="primary" size="lg" onClick={() => void build()} disabled={building}>
                {building ? <LoaderCircle className="animate-spin" /> : planningMode === "ai" ? <Sparkles /> : <Compass />}
                {building
                  ? planningMode === "ai"
                    ? "Planning with AI…"
                    : "Building your draft…"
                  : planningMode === "ai"
                    ? "Plan with AI"
                    : "Build standard draft"}
              </Button>
            )}
          </div>
        </div>
        <p className="mt-4 text-center text-[12.5px] text-muted">
          Prefer a blank page?{" "}
          <button type="button" onClick={() => setEmptyOpen(true)} className="font-semibold text-forest hover:text-pine">
            Start from an empty trip
          </button>
        </p>
      </div>
      <NewTripDialog open={emptyOpen} onOpenChange={setEmptyOpen} />
    </div>
  );
}

const TITLES = ["Where to?", "When, and for how long?", "Who’s coming?", "What pace suits you?", "How should ATLAS plan it?"];

function Stepper({
  value,
  min,
  max,
  onChange,
  unit,
  label,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  unit: string;
  label: string;
}) {
  return (
    <div className="flex h-11 w-fit items-center rounded-[10px] border border-line-strong bg-white/80" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`Fewer ${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        className="grid h-full w-10 place-items-center text-muted hover:text-pine disabled:opacity-30"
      >
        <Minus className="size-4" />
      </button>
      <span className="min-w-[110px] text-center text-[14px] font-semibold tabular-nums">
        {value} {unit}
      </span>
      <button
        type="button"
        aria-label={`More ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
        className="grid h-full w-10 place-items-center text-muted hover:text-pine disabled:opacity-30"
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}
