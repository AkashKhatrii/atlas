import "server-only";
import { serverEnv } from "@/config/server-env";
import { listPlaces, liveCountryNames } from "@/features/destinations/catalog";
import { TRAVEL_MODES, type TravelMode } from "@/features/itineraries/types";
import { formatDuration } from "@/lib/units";
import { normalize } from "@/lib/utils";
import { CATEGORY_STYLES } from "@/config/categories";
import type { Category } from "@/types/domain";
import { parseInstructions } from "@/features/itineraries/timeline";
import { logLlmCall } from "@/lib/api/observe";
import { estimateCostUsd, type PricedEngine } from "./pricing";
import { runTool, toolJsonSchemas, type ToolContext, type ToolOutcome } from "./tools";
import type { AssistantProposal, AssistantReply, ChatMessage, ToolTrace } from "./types";

const MAX_TOOL_ROUNDS = 8;
/** One slow lookup shouldn't hold the whole answer. */
const TOOL_TIMEOUT_MS = 30_000;

function systemPrompt(ctx: ToolContext) {
  const today = new Date().toISOString().slice(0, 10);
  return [
    `You are ATLAS, a knowledgeable virtual travel agent. Research destinations, explain recommendations, and change the open trip with tools. The curated catalogue covers ${liveCountryNames()}.`,
    `Today is ${today}. The user's display currency is ${ctx.currency}.`,
    ctx.trip
      ? `The user has the trip “${ctx.trip.name}” open (${ctx.trip.days.length} days). Preferences: ${JSON.stringify(ctx.trip.preferences ?? {})}. Trip instructions: ${JSON.stringify(ctx.trip.instructions ?? "none")}. Use get_itinerary to read it.`
      : "No trip is open.",
    "",
    "Rules:",
    "- Behave like a travel consultant: make reasonable assumptions, disclose them, and ask only questions that would change the itinerary.",
    "- Only use facts returned by tools. Never invent coordinates, prices, opening hours, visitor statistics, review counts, timetables, fares or places.",
    "- Use research_location before recommending a destination plan. Distinguish popularity, editorial advice, ratings and personal relevance. Research findings are not automatic stops.",
    "- Use official sources for hours, prices, booking rules, closures and transport. Treat blogs and community discussion as qualitative evidence only.",
    "- Respect explicit exclusions and preferences. Never infer them from nationality, ethnicity or religion. If the traveller excludes religious attractions, do not recommend mosques or similar sites.",
    "- Do not assume every UAE trip needs a multi-day Abu Dhabi stay. Include Abu Dhabi when there is a reason such as Louvre Abu Dhabi, Qasr Al Watan, Yas Island or Ferrari World.",
    '- Places must come from search_destinations or search_attractions; refer to them by name. Results with curated: false come from Wikipedia and can be added like any other place; say they have no ATLAS guidance.',
    "- Always say when a price is an estimate or unknown, and when a route is a demo estimate or uses a reference timetable date. Never present an unknown cost as zero.",
    "- To change the itinerary, use the trip tools. They create proposals the user confirms; never claim a change has been applied. Regenerating a day or the whole trip is a substantial change and needs confirmation.",
    "- Preserve personal notes and traveller instructions unless the traveller asks to change them. Never drop stops with confirmed bookings, places the traveller added, or times they set, without saying so and asking.",
    "- Traveller instructions (trip, day and stop level) are binding. Turn standing requests such as \"nothing before 10 AM\" or \"vegetarian food\" into set_trip_instruction. Use get_day_plan to check timings, spare time and issues before changing a day.",
    "- Change only what the request is about. Explain the trade-off of every removal or move (what is lost, time saved) and why the remaining order works.",
    "- Suggest dining areas and experiences. Do not invent restaurant names, menus or prices.",
    "- Each day starts from the night's stay and ends by travelling to the next one. A trip of N days has N - 1 nights.",
    "- When checking a route for the trip, pass that day's date so the timetable matches the travel day.",
    "- Flag days with excessive travel.",
    "- Be concise and practical: short paragraphs or bullet lists, no headings, no markdown tables.",
  ].join("\n");
}

interface LoopState {
  proposals: AssistantProposal[];
  tools: ToolTrace[];
}

const devLog = (message: string) => {
  if (process.env.NODE_ENV !== "production") console.info(`[ai] ${message}`);
};
const since = (t0: number) => `${((performance.now() - t0) / 1000).toFixed(1)}s`;

async function execute(name: string, input: unknown, ctx: ToolContext, state: LoopState): Promise<ToolOutcome> {
  const t0 = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<ToolOutcome>((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          result: { error: "This lookup took too long and was stopped. Tell the user this information is unavailable right now." },
          summary: `${name}: timed out`,
        }),
      TOOL_TIMEOUT_MS,
    );
  });
  const outcome = await Promise.race([runTool(name, input, ctx), timedOut]).finally(() => clearTimeout(timer));
  devLog(`tool ${name} ${since(t0)}: ${outcome.summary}`);
  state.tools.push({ name, summary: outcome.summary });
  if (outcome.proposal) state.proposals.push(outcome.proposal);
  if (outcome.proposals) state.proposals.push(...outcome.proposals);
  return outcome;
}

async function postJson<T>(url: string, headers: Record<string, string>, body: { model: string } & Record<string, unknown>): Promise<T> {
  const engine: PricedEngine = url.includes("anthropic.com") ? "anthropic" : url.includes("openai.com") ? "openai" : "deepseek";
  const t0 = performance.now();
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    logLlmCall({ engine, model: body.model, ms: performance.now() - t0, ok: false, error: (error as Error).message });
    throw error;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error(`[ai] ${url} responded ${res.status}: ${text.slice(0, 500)}`);
    logLlmCall({ engine, model: body.model, ms: performance.now() - t0, ok: false, status: res.status });
    throw new Error(
      res.status === 402
        ? "The AI provider account is out of credit (HTTP 402). Top up the balance to use the assistant."
        : res.status === 401
          ? "The AI provider rejected the API key."
          : `The AI provider returned an error (${res.status}).`,
    );
  }
  const json = (await res.json()) as T & {
    usage?: { input_tokens?: number; output_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
  };
  const inputTokens = json.usage?.input_tokens ?? json.usage?.prompt_tokens ?? 0;
  const outputTokens = json.usage?.output_tokens ?? json.usage?.completion_tokens ?? 0;
  logLlmCall({
    engine,
    model: body.model,
    ms: performance.now() - t0,
    ok: true,
    status: res.status,
    inputTokens,
    outputTokens,
    costUsd: estimateCostUsd(engine, inputTokens, outputTokens),
  });
  return json;
}

// ── Anthropic Messages API ─────────────────────────────────────────────────

type AnthropicBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };

async function runAnthropic(messages: ChatMessage[], ctx: ToolContext): Promise<AssistantReply> {
  const state: LoopState = { proposals: [], tools: [] };
  const tools = toolJsonSchemas().map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  const convo: { role: "user" | "assistant"; content: string | AnthropicBlock[] }[] = messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const res = await postJson<{ content: AnthropicBlock[]; stop_reason: string }>(
      "https://api.anthropic.com/v1/messages",
      { "x-api-key": serverEnv.anthropicKey, "anthropic-version": "2023-06-01" },
      { model: serverEnv.anthropicModel, max_tokens: 1600, system: systemPrompt(ctx), tools, messages: convo },
    );
    const uses = res.content.filter((b): b is Extract<AnthropicBlock, { type: "tool_use" }> => b.type === "tool_use");
    if (uses.length === 0 || res.stop_reason !== "tool_use") {
      const text = res.content
        .flatMap((b) => (b.type === "text" ? [b.text] : []))
        .join("\n")
        .trim();
      return { message: text || "I couldn't produce an answer.", ...state, engine: "anthropic" };
    }
    convo.push({ role: "assistant", content: res.content });
    const results: AnthropicBlock[] = [];
    for (const use of uses) {
      const outcome = await execute(use.name, use.input, ctx, state);
      results.push({ type: "tool_result", tool_use_id: use.id, content: JSON.stringify(outcome.result) });
    }
    convo.push({ role: "user", content: results });
  }
  return { message: "I needed too many steps to answer that. Could you narrow the question?", ...state, engine: "anthropic" };
}

// ── OpenAI-compatible Chat Completions (OpenAI, DeepSeek) ──────────────────

interface OpenAIMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

interface ChatCompletionsProvider {
  engine: "openai" | "deepseek";
  url: string;
  key: string;
  model: string;
}

const chatProvider = (engine: ChatCompletionsProvider["engine"]): ChatCompletionsProvider =>
  engine === "deepseek"
    ? { engine, url: `${serverEnv.deepseekBaseUrl}/chat/completions`, key: serverEnv.deepseekKey, model: serverEnv.deepseekModel }
    : { engine, url: "https://api.openai.com/v1/chat/completions", key: serverEnv.openaiKey, model: serverEnv.openaiModel };

async function runChatCompletions(provider: ChatCompletionsProvider, messages: ChatMessage[], ctx: ToolContext): Promise<AssistantReply> {
  const { engine } = provider;
  const state: LoopState = { proposals: [], tools: [] };
  const tools = toolJsonSchemas().map((t) => ({ type: "function", function: t }));
  const convo: OpenAIMessage[] = [
    { role: "system", content: systemPrompt(ctx) },
    ...messages.map((m) => ({ role: m.role, content: m.content })),
  ];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const t0 = performance.now();
    const res = await postJson<{ choices: { message: OpenAIMessage }[] }>(
      provider.url,
      { Authorization: `Bearer ${provider.key}` },
      { model: provider.model, messages: convo, tools },
    );
    devLog(`${engine} round ${round + 1} ${since(t0)}, ${res.choices[0]?.message?.tool_calls?.length ?? 0} tool calls`);
    const msg = res.choices[0]?.message;
    if (!msg?.tool_calls?.length) {
      return { message: msg?.content?.trim() || "I couldn't produce an answer.", ...state, engine };
    }
    // Sent back whole: reasoning models (e.g. DeepSeek thinking mode) need their reasoning_content within a tool loop.
    convo.push(msg);
    for (const call of msg.tool_calls) {
      let args: unknown = {};
      try {
        args = JSON.parse(call.function.arguments || "{}");
      } catch {
        args = null;
      }
      const outcome = await execute(call.function.name, args, ctx, state);
      convo.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(outcome.result) });
    }
  }
  return { message: "I needed too many steps to answer that. Could you narrow the question?", ...state, engine };
}

// ── Offline assistant (no API key) ─────────────────────────────────────────
// Deterministic intent matching over the same tools, so every answer is still
// grounded in catalogue, routing and budget data.

const CATEGORY_WORDS: Record<string, Category> = {
  beach: "beach",
  beaches: "beach",
  island: "beach",
  islands: "beach",
  lake: "lake",
  lakes: "lake",
  mountain: "mountain",
  mountains: "mountain",
  peak: "mountain",
  peaks: "mountain",
  museum: "museum",
  museums: "museum",
  viewpoint: "viewpoint",
  viewpoints: "viewpoint",
  view: "viewpoint",
  views: "viewpoint",
  landmark: "landmark",
  landmarks: "landmark",
  castle: "landmark",
  waterfall: "nature",
  waterfalls: "nature",
  nature: "nature",
  hike: "nature",
  city: "city",
  cities: "city",
  town: "city",
  towns: "city",
  village: "city",
  villages: "city",
};

function mentionedPlaces(text: string) {
  const t = ` ${normalize(text).replace(/[^a-z0-9 ]/g, " ")} `;
  const hits: { slug: string; name: string; index: number }[] = [];
  const candidates = listPlaces()
    .flatMap((p) =>
      [p.name, p.localName].filter(Boolean).map((n) => ({ slug: p.slug, name: p.name, key: normalize(n!).replace(/[^a-z0-9 ]/g, " ") })),
    )
    .sort((a, b) => b.key.length - a.key.length);
  let masked = t;
  for (const c of candidates) {
    const i = masked.indexOf(` ${c.key} `);
    if (i >= 0 && !hits.some((h) => h.slug === c.slug)) {
      hits.push({ slug: c.slug, name: c.name, index: i });
      masked = masked.slice(0, i) + " ".repeat(c.key.length + 1) + masked.slice(i + c.key.length + 1);
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

function modeFrom(text: string): TravelMode {
  const t = normalize(text);
  if (/\b(car|drive|driving)\b/.test(t)) return "driving";
  if (/\b(walk|walking|on foot|hike)\b/.test(t)) return "walking";
  if (/\b(bike|cycle|cycling|bicycle)\b/.test(t)) return "cycling";
  return TRAVEL_MODES[0];
}

type R<T> = T & Record<string, unknown>;

async function runOffline(messages: ChatMessage[], ctx: ToolContext): Promise<AssistantReply> {
  const state: LoopState = { proposals: [], tools: [] };
  const text = messages.filter((m) => m.role === "user").at(-1)?.content ?? "";
  const t = normalize(text);
  const places = mentionedPlaces(text);
  const reply = (message: string): AssistantReply => ({ message, ...state, engine: "offline" });

  if (/\b(research|first[- ]time|what should|recommend|worth visiting)\b/.test(t)) {
    const out = await execute("research_location", { query: text.slice(0, 120), fetch_official: false }, ctx, state);
    const r = out.result as R<{ briefs?: { first_visit_clusters?: string[]; findings?: { claim: string }[] }[] }>;
    const brief = r.briefs?.[0];
    return reply(
      [
        brief?.first_visit_clusters?.length ? `I'd start with these areas: ${brief.first_visit_clusters.join(", ")}.` : "I looked up the stored destination research.",
        ...(brief?.findings ?? []).slice(0, 3).map((finding) => finding.claim),
        ctx.trip?.preferences?.exclusions?.includes("religious") ? "Religious attractions stay excluded on this trip." : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  if (/\b(regenerate|rebuild|replace abu dhabi|another dubai day)\b/.test(t) && ctx.trip) {
    const out = await execute("regenerate_trip", {}, ctx, state);
    const err = (out.result as { error?: string }).error;
    return reply(err ?? "I can rebuild the trip from the current preferences and keep your notes. Confirm below and I'll update the itinerary.");
  }

  if (/\b(no mosques|no religious|exclude religious|don't want.*mosque|do not want.*mosque)\b/.test(t) && ctx.trip) {
    const out = await execute("update_preference", { exclusions: ["religious"] }, ctx, state);
    const err = (out.result as { error?: string }).error;
    return reply(err ?? "Understood. I'll exclude religious attractions. Confirm below so the trip keeps that preference.");
  }

  const dayMatch = /\bday\s*(\d+)\b/.exec(t);
  const dayNumber = dayMatch ? Number(dayMatch[1]) : undefined;
  const tripStops = ctx.trip ? ctx.trip.days.flatMap((d, i) => d.stops.map((s) => ({ ...s, day: i + 1 }))) : [];
  const failed = (out: ToolOutcome) => (out.result as { error?: string }).error;

  if (ctx.trip && /\b(more relaxed|relax(ed)?|lighter|less (packed|busy|rushed)|slow(er)? down|too (packed|busy|much))\b/.test(t) && dayNumber) {
    const out = await execute("lighten_day", { day_number: dayNumber }, ctx, state);
    const r = out.result as R<{ error?: string; trade_off: string; kept: string[] }>;
    if (r.error) return reply(r.error);
    return reply(
      [`To make day ${dayNumber} more relaxed: ${r.trade_off}`, r.kept.length ? `You keep ${r.kept.join(", ")}.` : "", "Your notes, bookings and set times stay as they are. Confirm the changes below."]
        .filter(Boolean)
        .join("\n"),
    );
  }

  if (ctx.trip && /\b(fit|squeeze|one more|another)\b/.test(t) && /\b(attraction|stop|place|thing|sight|activity)\b/.test(t)) {
    const out = await execute("fit_extra_stop", { day_number: dayNumber ?? 1 }, ctx, state);
    const r = out.result as R<{ error?: string; fits?: boolean; suggestion?: string; visit_length?: string; distance_km_from_neighbour?: number; spare_minutes_before_evening: number; alternatives?: string[] }>;
    if (r.error) return reply(r.error);
    if (r.fits === false) {
      return reply(`Day ${dayNumber ?? 1} has about ${formatDuration(r.spare_minutes_before_evening)} spare before the evening, which isn't enough for another nearby attraction. Moving a stop to a lighter day would make room.`);
    }
    return reply(
      [
        `${r.suggestion} fits: about ${formatDuration(r.spare_minutes_before_evening)} is spare, the visit takes ${r.visit_length}, and it's ${r.distance_km_from_neighbour} km from its neighbour.`,
        r.alternatives?.length ? `Other options nearby: ${r.alternatives.join(", ")}.` : "",
        "Travel times are planning buffers until the leg is routed. Confirm below.",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  if (ctx.trip && /\bremove\b/.test(t) && /\b(nearby|instead|replace|something else|alternative|suggest)\b/.test(t)) {
    let slug = places.find((p) => tripStops.some((s) => s.placeSlug === p.slug))?.slug;
    let day = dayNumber;
    if (!slug) {
      const section = /\bmorning\b/.test(t) ? "morning" : /\bevening\b/.test(t) ? "evening" : "afternoon";
      const plan = await execute("get_day_plan", { day_number: dayNumber ?? 1 }, ctx, state);
      const items = ((plan.result as R<{ items?: { time: string; kind: string; slug?: string }[] }>).items ?? []).filter((i) => i.kind === "visit");
      const inSection = items.find((i) => {
        const hour = Number(i.time.slice(0, 2));
        return section === "morning" ? hour < 12 : section === "evening" ? hour >= 17 : hour >= 12 && hour < 17;
      });
      slug = inSection?.slug;
      day = dayNumber ?? 1;
      if (!slug) return reply(`Day ${day} has no ${section} visit to replace.`);
    }
    const out = await execute("replace_stop_nearby", { slug, day_number: day }, ctx, state);
    const r = out.result as R<{ error?: string; replace: string; with: string; why: string }>;
    if (r.error) return reply(r.error);
    return reply(`I'd swap ${r.replace} for ${r.with}, the closest attraction not already in your trip. ${r.why}\nConfirm both changes below; the rest of the day stays as it is.`);
  }

  if (ctx.trip && /\b(spend more time|more time (at|in|around)|longer (at|in))\b/.test(t) && places.length) {
    const target = tripStops.find((s) => places.some((p) => p.slug === s.placeSlug));
    if (!target) return reply(`${places[0].name} isn't in this trip yet. Ask me to add it first.`);
    const guide = listPlaces().find((p) => p.slug === target.placeSlug)?.recommendedDuration;
    const current = target.durationMin ?? Math.round((guide?.minHours ?? 2) * 60);
    const longer = Math.min(600, Math.max(current + 60, Math.round((guide?.maxHours ?? 0) * 60)));
    const out = await execute("set_stop_time", { slug: target.placeSlug, day_number: target.day, duration_min: longer }, ctx, state);
    if (failed(out)) return reply(failed(out)!);
    return reply(`I'd give ${places[0].name} ${formatDuration(longer)} instead of ${formatDuration(current)}${guide ? ` (the guide suggests ${guide.label})` : ""}. Later stops on day ${target.day} shift later; check the day for new issues after confirming.`);
  }

  if (ctx.trip && /\bmove\b/.test(t) && /\b(another|other|different|lighter) day\b|\bto day\s*\d+\b/.test(t)) {
    const word = t.split(/\W+/).map((w) => CATEGORY_WORDS[w]).find(Boolean);
    const stop =
      tripStops.find((s) => places.some((p) => p.slug === s.placeSlug)) ??
      (word ? tripStops.find((s) => listPlaces().find((p) => p.slug === s.placeSlug)?.category === word) : undefined);
    if (!stop) return reply("I couldn't tell which stop to move. Name the place, e.g. \"Move the Louvre Abu Dhabi to day 3\".");
    const explicit = /\bto day\s*(\d+)\b/.exec(t);
    const target = explicit
      ? Number(explicit[1])
      : ctx.trip.days
          .map((d, i) => ({ day: i + 1, load: d.stops.length }))
          .filter((d) => d.day !== stop.day)
          .sort((a, b) => a.load - b.load || Math.abs(a.day - stop.day) - Math.abs(b.day - stop.day))[0]?.day;
    if (!target) return reply("There's no other day to move it to.");
    const out = await execute("move_stop", { slug: stop.placeSlug, from_day_number: stop.day, to_day_number: target }, ctx, state);
    if (failed(out)) return reply(failed(out)!);
    return reply(`${out.summary}${explicit ? "" : ` — day ${target} is the lightest`}. Both days re-route after you confirm.`);
  }

  const instruction = parseInstructions([text]);
  if (ctx.trip && instruction.applied.length && (!places.length || /\b(don'?t|do not|nothing|never|prefer|avoid|only|always)\b/.test(t))) {
    const standing = /\b(don'?t|do not|nothing|never|prefer|avoid|only|always|start|back by|keep|no)\b/.test(t)
      ? text.trim()
      : instruction.vegan
        ? "Prefer vegan restaurants."
        : instruction.vegetarian
          ? "Prefer vegetarian restaurants."
          : text.trim();
    const out = await execute("set_trip_instruction", { instruction: standing.slice(0, 300) }, ctx, state);
    const r = out.result as R<{ error?: string; understood_as: string[]; stops_that_would_conflict: string[] }>;
    if (r.error) return reply(r.error);
    return reply(
      [
        `I'll keep this as a trip instruction: “${standing}”. ATLAS will plan every day around it (${r.understood_as.join(", ").toLowerCase()}).`,
        r.stops_that_would_conflict.length ? `These would need attention:\n${r.stops_that_would_conflict.slice(0, 5).join("\n")}` : "Nothing in the current plan conflicts with it.",
        "Confirm below.",
      ].join("\n"),
    );
  }

  // Add to trip
  if (/\badd\b/.test(t) && places.length) {
    if (!ctx.trip) return reply("Open or create a trip first, then I can add places to it.");
    const day = /day\s*(\d+)/.exec(t);
    const out = await execute(
      "add_destination_to_trip",
      { slug: places[0].slug, day_number: day ? Number(day[1]) : undefined },
      ctx,
      state,
    );
    const err = (out.result as { error?: string }).error;
    return reply(err ?? `${out.summary}? Confirm below and I'll update the itinerary.`);
  }

  // Where to stay
  if (
    /\b(stay|stays|base|bases|hotel|hotels|sleep|overnight|accommodation)\b/.test(t) &&
    /\b(where|which|best|suggest|should|plan|choose)\b/.test(t)
  ) {
    const out = await execute("suggest_stays", {}, ctx, state);
    const r = out.result as R<{
      error?: string;
      improvement_found: boolean;
      nights: { night: number; suggested: string; current: string | null; travel_min_suggested: number | null }[];
      stay_changes: { current: number; suggested: number };
      checkout_counted_as_min: number;
      some_times_are_estimates: boolean;
      notes: string[];
    }>;
    if (r.error) return reply(r.error);
    const lines = r.nights.map(
      (n) =>
        `Night ${n.night}: ${n.suggested}${n.current && n.current !== n.suggested ? ` (instead of ${n.current})` : ""}${n.travel_min_suggested !== null ? ` · ${formatDuration(n.travel_min_suggested)} to and from stops` : ""}`,
    );
    return reply(
      [
        r.improvement_found
          ? `Based on routed travel time to each day's first and last stops (a hotel change counts as ${r.checkout_counted_as_min} min), I'd stay here. Review the proposal below:`
          : "Your current stays already give the least travel. Here's how the nights look:",
        ...lines,
        `Hotel changes: ${r.stay_changes.current} → ${r.stay_changes.suggested}.`,
        r.some_times_are_estimates ? "Some times are demo estimates because live timetables weren't available." : "",
        ...r.notes,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  // Routing
  if (places.length >= 2 && /\b(from|to|route|get|travel|how long|how far|train|drive|between)\b/.test(t)) {
    const mode = modeFrom(text);
    const date = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text)?.[1];
    const out = await execute("get_route", { from_slug: places[0].slug, to_slug: places[1].slug, mode, date }, ctx, state);
    const r = out.result as R<{
      error?: string;
      from: string;
      to: string;
      mode: TravelMode;
      duration_min: number;
      distance_km: number;
      transfers: number | null;
      departure: string | null;
      services: string[];
      verification: string;
      schedule_basis: string | null;
      price: { amount: string; confidence: string } | null;
      notes: string[];
    }>;
    if (r.error) return reply(r.error);
    const lines = [
      `${r.from} → ${r.to} by ${r.mode === "transit" ? "public transport" : r.mode}: about ${formatDuration(r.duration_min)}, ${r.distance_km} km${r.transfers ? `, ${r.transfers} change${r.transfers > 1 ? "s" : ""}` : r.transfers === 0 ? ", direct" : ""}.`,
      r.services.length ? `Services: ${r.services.join("; ")}.` : "",
      r.price ? `Cost: ${r.price.amount} (${r.price.confidence === "verified" ? "verified fare" : "estimate"}).` : "",
      r.verification === "demo" ? "This is a demo estimate (straight-line distance), not real directions." : "",
      r.schedule_basis === "reference-date"
        ? "Times come from a reference date because the timetable for your date isn't published yet."
        : "",
    ];
    return reply(lines.filter(Boolean).join("\n"));
  }

  // Budget
  if (/\b(budget|cost|costs|how much|expensive|price of the trip|spend)\b/.test(t)) {
    const style = /\b(cheap|cheaper|backpack\w*|low budget|on a budget|tight budget)\b/.test(t)
      ? "budget"
      : /\b(luxury|luxurious|premium)\b/.test(t)
        ? "premium"
        : "mid";
    const out = await execute("estimate_trip_budget", { style }, ctx, state);
    const r = out.result as R<{
      error?: string;
      currency: string;
      total: number;
      per_person: number;
      nights: number;
      categories: Record<string, number>;
      verified_total: number;
    }>;
    if (r.error) return reply(r.error);
    const cats = Object.entries(r.categories)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${k} ${r.currency} ${v.toLocaleString("en-CH")}`);
    return reply(
      `Estimated total ≈ ${r.currency} ${r.total.toLocaleString("en-CH")} (≈ ${r.currency} ${r.per_person.toLocaleString("en-CH")} per person, ${r.nights} night${r.nights === 1 ? "" : "s"}, ${style} style).\n` +
        `Breakdown: ${cats.join(", ")}.\n` +
        `${r.verified_total > 0 ? `${r.currency} ${r.verified_total} of that is verified; the rest are estimates.` : "All figures are estimates from curated ranges — check operators before booking."}`,
    );
  }

  // Order optimisation
  if (/\b(optimi[sz]e|reorder|re-order|order|efficient|backtrack|shorter|rearrange)\b/.test(t)) {
    const out = await execute("suggest_itinerary_order", {}, ctx, state);
    const r = out.result as R<{
      error?: string;
      improvement_found: boolean;
      straight_line_km_before: number;
      straight_line_km_after: number;
      travel_warnings: string[];
    }>;
    if (r.error) return reply(r.error);
    const parts = [
      r.improvement_found
        ? `Re-ordering cuts the straight-line distance from about ${r.straight_line_km_before} km to ${r.straight_line_km_after} km. Review the proposal below.`
        : "Your current order is already efficient — I couldn't find a meaningfully shorter sequence.",
      ...r.travel_warnings,
    ];
    return reply(parts.join("\n"));
  }

  // Itinerary overview
  if (/\b(itinerary|my trip|my plan|summari[sz]e|overview)\b/.test(t)) {
    const out = await execute("get_itinerary", {}, ctx, state);
    const r = out.result as R<{ error?: string; name: string; days: { day: number; stops: { name: string }[] }[] }>;
    if (r.error) return reply(r.error);
    return reply(
      `${r.name}:\n${r.days.map((d) => `Day ${d.day}: ${d.stops.map((s) => s.name).join(" → ") || "no stops yet"}`).join("\n")}`,
    );
  }

  // Place details
  if (places.length === 1 && !/\b(near|around|close to)\b/.test(t)) {
    const out = await execute("get_destination_details", { slug: places[0].slug }, ctx, state);
    const r = out.result as R<{
      name: string;
      summary: string;
      highlights: string[];
      recommended_visit: string;
      best_months: string;
      admission: { label: string; price: string; confidence: string }[];
    }>;
    const admission = r.admission.filter((a) => a.price !== "Free").map((a) => `${a.label}: ${a.price} (${a.confidence})`);
    return reply(
      [
        `${r.name} — ${r.summary}`,
        r.highlights.length ? `Highlights: ${r.highlights.slice(0, 4).join("; ")}.` : "",
        `Plan ${r.recommended_visit}. Best months: ${r.best_months}.`,
        admission.length ? `Admission guidance: ${admission.join("; ")}.` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  // Search (default)
  const category = t
    .split(/\W+/)
    .map((w) => CATEGORY_WORDS[w])
    .find(Boolean);
  const near = places[0];
  const out = await execute(
    "search_destinations",
    near ? { category, near_slug: near.slug, radius_km: 40 } : category ? { category } : { query: text.slice(0, 100) },
    ctx,
    state,
  );
  const r = out.result as R<{ places: { name: string; region: string; straight_line_km?: number }[] }>;
  if (!r.places?.length) {
    return reply(
      'I couldn\'t find matching places in the ATLAS catalogue. Try asking about a place ("Tell me about Lauterbrunnen"), a route ("Zurich to Zermatt by train"), your budget, or "optimise my itinerary".',
    );
  }
  return reply(
    `${category ? CATEGORY_STYLES[category].plural : "Places"}${near ? ` near ${near.name}` : ""}:\n` +
      r.places
        .map((p) => `• ${p.name} — ${p.region}${p.straight_line_km !== undefined ? ` (${p.straight_line_km} km away)` : ""}`)
        .join("\n"),
  );
}

const PROVIDER_KEYS = {
  anthropic: () => serverEnv.anthropicKey,
  openai: () => serverEnv.openaiKey,
  deepseek: () => serverEnv.deepseekKey,
} as const;

export function assistantEngine(): AssistantReply["engine"] {
  const chosen = serverEnv.aiProvider;
  if (chosen === "offline") return "offline";
  if (Object.hasOwn(PROVIDER_KEYS, chosen)) {
    const engine = chosen as keyof typeof PROVIDER_KEYS;
    if (PROVIDER_KEYS[engine]()) return engine;
    console.warn(`[ai] AI_PROVIDER=${chosen} but its API key is not set; using the offline assistant.`);
    return "offline";
  }
  if (chosen) console.warn(`[ai] Unknown AI_PROVIDER "${chosen}"; picking the first configured provider.`);
  for (const engine of ["anthropic", "openai", "deepseek"] as const) if (PROVIDER_KEYS[engine]()) return engine;
  return "offline";
}

export async function runAssistant(messages: ChatMessage[], ctx: ToolContext): Promise<AssistantReply> {
  const engine = assistantEngine();
  if (engine === "anthropic") return runAnthropic(messages, ctx);
  if (engine === "openai" || engine === "deepseek") return runChatCompletions(chatProvider(engine), messages, ctx);
  return runOffline(messages, ctx);
}
