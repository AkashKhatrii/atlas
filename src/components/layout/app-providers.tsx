"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { usePreferenceSync } from "@/features/preferences/sync";
import { installRequestLog } from "@/lib/diagnostics/request-log";
import { getSupabaseBrowser, renewAuthCookies, supabaseSessionReady } from "@/lib/supabase/client";
import { useAuth } from "@/stores/auth";
import { useApplyTheme } from "@/stores/theme";
import { Toaster } from "./toaster";

// Before any child effect runs, so the first API calls are recorded too.
if (typeof window !== "undefined") installRequestLog();

function ThemeSync() {
  useApplyTheme();
  return null;
}

function AuthListener() {
  const setSession = useAuth((s) => s.setSession);
  useEffect(() => {
    const supabase = getSupabaseBrowser();
    if (!supabase) {
      setSession(null);
      return;
    }
    let cancelled = false;
    let unsubscribe = () => {};
    supabaseSessionReady().then(() => {
      if (cancelled) return;
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        setSession(session);
        if (session && (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "TOKEN_REFRESHED")) {
          renewAuthCookies();
        }
      });
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [setSession]);
  usePreferenceSync();
  return null;
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <AuthListener />
        <ThemeSync />
        {children}
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
