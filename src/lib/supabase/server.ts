import "server-only";
import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, publicEnv } from "@/config/env";
import { ApiError } from "@/lib/api/http";

/**
 * A Supabase client acting as the requesting user. Row Level Security is
 * enforced by Postgres using the user's JWT — the service role is never used
 * for user-owned data.
 */
export async function supabaseForRequest(request: Request) {
  if (!isSupabaseConfigured) throw new ApiError(501, "Cloud sync is not configured on this deployment");
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new ApiError(401, "Sign in to sync trips");
  const db = createClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new ApiError(401, "Your session has expired — please sign in again");
  return { db, user: data.user };
}
