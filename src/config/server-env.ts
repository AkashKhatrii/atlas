import "server-only";

/** Server-only secrets. Importing this module from client code fails the build. */
export const serverEnv = {
  googleRoutesKey: process.env.GOOGLE_ROUTES_API_KEY || "",
  amadeusClientId: process.env.AMADEUS_CLIENT_ID || "",
  amadeusClientSecret: process.env.AMADEUS_CLIENT_SECRET || "",
  amadeusBaseUrl: (process.env.AMADEUS_BASE_URL || "https://travel.api.amadeus.com").replace(/\/+$/, ""),
  /** Mapillary client token for Visit virtually fallback (server-only). */
  mapillaryToken: process.env.MAPILLARY_ACCESS_TOKEN || "",
  osrmBaseUrl: process.env.OSRM_BASE_URL || "",
  /** "swiss-opendata" (default, keyless) or "off". */
  transitProvider: process.env.TRANSIT_PROVIDER || "swiss-opendata",
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",
  anthropicModel: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-6",
  openaiKey: process.env.OPENAI_API_KEY || "",
  openaiModel: process.env.OPENAI_MODEL || "gpt-5-mini",
  deepseekKey: process.env.DEEPSEEK_API_KEY || "",
  deepseekModel: process.env.DEEPSEEK_MODEL || "deepseek-chat",
  /** Optional per-stage DeepSeek models for AI trip planning (e.g. "deepseek-reasoner"); empty uses DEEPSEEK_MODEL. */
  deepseekRouteModel: process.env.DEEPSEEK_ROUTE_MODEL || "",
  deepseekDaysModel: process.env.DEEPSEEK_DAYS_MODEL || "",
  deepseekBaseUrl: (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, ""),
  /** "anthropic", "openai", "deepseek" or "offline"; empty picks the first provider with a key. */
  aiProvider: (process.env.AI_PROVIDER || "").trim().toLowerCase(),
};
