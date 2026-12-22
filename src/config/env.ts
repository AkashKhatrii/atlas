/**
 * Public (browser-safe) configuration. Server-only secrets are read in
 * `src/config/server-env.ts` and must never be imported from client code.
 */
export const publicEnv = {
  maptilerKey: process.env.NEXT_PUBLIC_MAPTILER_KEY || "",
  /** Public Maps key for Street View Embed (restrict to your domains). */
  googleMapsKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
};

export const isSupabaseConfigured = Boolean(publicEnv.supabaseUrl && publicEnv.supabaseAnonKey);
