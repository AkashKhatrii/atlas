"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CloudUpload, Download, LoaderCircle, LogIn, LogOut, Mail, Monitor, Moon, Sun, Trash } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { MODE_LABELS } from "@/components/routing/mode-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { DiagnosticsPanel } from "./diagnostics-panel";
import { isSupabaseConfigured } from "@/config/env";
import { useAssistantEngine } from "@/features/ai/hooks";
import type { BudgetStyle } from "@/features/budget/compute";
import { tripKeys, useTrips } from "@/features/itineraries/hooks";
import { cloudTripRepository, localTripRepository } from "@/features/itineraries/repository";
import { TRAVEL_MODES, type TravelMode } from "@/features/itineraries/types";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import type { DistanceUnit } from "@/lib/units";
import { clamp } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { usePreferences } from "@/stores/preferences";
import { useThemeStore, type ThemePreference } from "@/stores/theme";
import { toast } from "@/stores/toast";
import { CURRENCIES, type CurrencyCode } from "@/types/domain";

export function SettingsView() {
  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="mx-auto max-w-3xl px-5 pb-28 pt-8 md:px-10 md:pt-12">
        <p className="eyebrow">Preferences & account</p>
        <h1 className="mt-1 font-display text-[42px] leading-none text-pine">Settings</h1>
        <div className="mt-8 flex flex-col gap-5">
          <AccountSection />
          <AppearanceSection />
          <PreferencesSection />
          <DeviceDataSection />
          <Section
            title="Diagnostics"
            description="Every request this device made to ATLAS, with how long it took and why it failed. Each has a Ref that matches the server logs."
          >
            <DiagnosticsPanel />
          </Section>
          <AboutSection />
        </div>
      </div>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white/60 p-5 md:p-6">
      <h2 className="font-display text-[24px] leading-tight text-pine">{title}</h2>
      {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-line py-3 first:border-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-[13.5px] font-bold text-ink">{label}</p>
        {hint && <p className="text-[12px] text-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

// ── Account ─────────────────────────────────────────────────────────────────

function AccountSection() {
  const { session, ready } = useAuth();

  if (!isSupabaseConfigured) {
    return (
      <Section
        title="Account"
        description="You're in guest mode: trips are saved in this browser only. Cloud sync isn't configured on this deployment (it needs the Supabase environment variables)."
      >
        <p className="text-[12.5px] text-faint">
          Your full trip is only sent to the server when you message the assistant; route requests include just the two places of each leg.
        </p>
      </Section>
    );
  }
  if (!ready) {
    return (
      <Section title="Account">
        <LoaderCircle className="size-4 animate-spin text-faint" aria-label="Checking sign-in" />
      </Section>
    );
  }
  return session ? <SignedIn email={session.user.email ?? "your account"} /> : <SignInForm />;
}

function linkErrorFromUrl() {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search + window.location.hash.replace(/^#/, "&"));
  const description = params.get("error_description");
  if (description) return `${description}. Request a new code below.`;
  if (params.has("code")) {
    return "That sign-in link opened in a different browser from the one that asked for it. Request a new link here, then open it in this browser.";
  }
  return null;
}

function SignInForm() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "verifying">("idle");
  const [error, setError] = useState<string | null>(linkErrorFromUrl);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseBrowser();
    if (!supabase) return;
    setError(null);
    setState("sending");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/settings` },
    });
    if (error) {
      setError(error.message);
      setState("idle");
    } else setState("sent");
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseBrowser();
    if (!supabase) return;
    setError(null);
    setState("verifying");
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    if (error) {
      setError(error.message);
      setState("sent");
    }
  };

  return (
    <Section
      title="Account"
      description="Sign in to keep your trips in sync across devices. We'll email you a one-time sign-in link; no password needed."
    >
      {state === "sent" || state === "verifying" ? (
        <form onSubmit={verify} className="flex flex-col gap-3" noValidate>
          <p role="status" className="rounded-xl bg-sage-50 p-3 text-[13px] text-pine">
            We emailed <strong>{email}</strong>. Open the link in this same browser, or type the code here if the email shows one.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Label htmlFor="otp" className="sr-only">
              Sign-in code
            </Label>
            <Input
              id="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Code from the email"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 10))}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "email-error" : undefined}
              className="tracking-[0.3em] sm:flex-1"
            />
            <Button type="submit" variant="primary" disabled={state === "verifying" || code.length < 6}>
              {state === "verifying" ? <LoaderCircle className="animate-spin" /> : <LogIn />} Sign in
            </Button>
          </div>
          <button
            type="button"
            className="self-start text-[12.5px] font-bold text-muted underline-offset-2 hover:underline"
            onClick={() => {
              setCode("");
              setError(null);
              setState("idle");
            }}
          >
            Use a different email or resend
          </button>
        </form>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row" noValidate>
          <Label htmlFor="email" className="sr-only">
            Email
          </Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "email-error" : undefined}
            className="sm:flex-1"
          />
          <Button type="submit" variant="primary" disabled={state === "sending" || !/^\S+@\S+\.\S+$/.test(email.trim())}>
            {state === "sending" ? <LoaderCircle className="animate-spin" /> : <Mail />} Email me a sign-in link
          </Button>
        </form>
      )}
      {error && (
        <p id="email-error" role="alert" className="mt-2 text-[12.5px] text-danger">
          {error}
        </p>
      )}
    </Section>
  );
}

function SignedIn({ email }: { email: string }) {
  const qc = useQueryClient();
  // The trips query points at the cloud while signed in, so read device trips directly.
  const { data: localCount } = useQuery({
    queryKey: tripKeys.all("local"),
    queryFn: () => localTripRepository.list(),
    select: (t) => t.length,
  });
  const [copying, setCopying] = useState(false);

  const copyDeviceTrips = async () => {
    setCopying(true);
    const trips = await localTripRepository.list();
    const failed: string[] = [];
    for (const trip of trips) {
      try {
        await cloudTripRepository.save(trip);
      } catch (error) {
        failed.push(`${trip.name}: ${(error as Error).message}`);
      }
    }
    setCopying(false);
    await qc.invalidateQueries({ queryKey: tripKeys.all("cloud") });
    if (failed.length)
      toast({
        tone: "error",
        title: `${failed.length} trip${failed.length > 1 ? "s" : ""} couldn't be copied`,
        description: failed.join("\n"),
      });
    else
      toast({
        title: `Copied ${trips.length} trip${trips.length === 1 ? "" : "s"} to your account`,
        description: "They're still on this device too.",
      });
  };

  const signOut = async () => {
    const { error } = (await getSupabaseBrowser()?.auth.signOut({ scope: "local" })) ?? { error: null };
    if (error) toast({ tone: "error", title: "Couldn't sign out", description: error.message });
  };

  return (
    <Section
      title="Account"
      description={
        <>
          Signed in as <strong className="text-ink">{email}</strong>. Trips and preferences sync to your account.
        </>
      }
    >
      <div className="flex flex-wrap gap-2">
        {Boolean(localCount) && (
          <Button variant="secondary" onClick={copyDeviceTrips} disabled={copying}>
            {copying ? <LoaderCircle className="animate-spin" /> : <CloudUpload />} Copy {localCount} trip{localCount === 1 ? "" : "s"} from
            this device
          </Button>
        )}
        <Button variant="ghost" onClick={signOut}>
          <LogOut /> Sign out
        </Button>
      </div>
    </Section>
  );
}

// ── Preferences ─────────────────────────────────────────────────────────────

function AppearanceSection() {
  const { theme, setTheme } = useThemeStore();
  return (
    <Section title="Appearance" description="Dark mode also switches the Classic and Terrain maps to a night palette.">
      <Row label="Theme" hint="System follows your device setting.">
        <Segmented<ThemePreference>
          label="Theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: "light", label: <><Sun /> Light</> },
            { value: "dark", label: <><Moon /> Dark</> },
            { value: "system", label: <><Monitor /> System</> },
          ]}
        />
      </Row>
    </Section>
  );
}

function PreferencesSection() {
  const prefs = usePreferences();
  return (
    <Section title="Travel preferences" description="Used as defaults for new trips, routes and budget estimates.">
      <Row label="Currency" hint="Converted amounts use reference exchange rates and stay marked as estimates.">
        <Select
          aria-label="Currency"
          value={prefs.currency}
          onChange={(e) => prefs.set({ currency: e.target.value as CurrencyCode })}
          className="w-28"
        >
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
      </Row>
      <Row label="Distance">
        <Segmented<DistanceUnit>
          label="Distance unit"
          value={prefs.distanceUnit}
          onChange={(v) => prefs.set({ distanceUnit: v })}
          options={[
            { value: "km", label: "Kilometres" },
            { value: "mi", label: "Miles" },
          ]}
        />
      </Row>
      <Row label="Default travel mode" hint="New trips start with this mode; you can change any leg.">
        <Select
          aria-label="Default travel mode"
          value={prefs.defaultMode}
          onChange={(e) => prefs.set({ defaultMode: e.target.value as TravelMode })}
          className="w-44"
        >
          {TRAVEL_MODES.map((m) => (
            <option key={m} value={m}>
              {MODE_LABELS[m]}
            </option>
          ))}
        </Select>
      </Row>
      <Row label="Travellers" hint="Default party size for new trips.">
        <Input
          type="number"
          aria-label="Default travellers"
          min={1}
          max={20}
          value={prefs.travelers}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) prefs.set({ travelers: clamp(Math.round(n), 1, 20) });
          }}
          className="w-24"
        />
      </Row>
      <Row label="Travel style" hint="Sets the lodging and food tier used for estimates.">
        <Segmented<BudgetStyle>
          label="Travel style"
          value={prefs.budgetStyle}
          onChange={(v) => prefs.set({ budgetStyle: v })}
          options={[
            { value: "budget", label: "Budget" },
            { value: "mid", label: "Comfortable" },
            { value: "premium", label: "Premium" },
          ]}
        />
      </Row>
    </Section>
  );
}

// ── Device data ─────────────────────────────────────────────────────────────

function DeviceDataSection() {
  const qc = useQueryClient();
  const session = useAuth((s) => s.session);
  const { data: trips } = useTrips();
  const [confirm, setConfirm] = useState(false);

  const exportTrips = async () => {
    const all = session ? (trips ?? []) : await localTripRepository.list();
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), trips: all }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: "atlas-trips.json" });
    a.click();
    URL.revokeObjectURL(url);
  };

  const clearDevice = async () => {
    try {
      for (const t of await localTripRepository.list()) await localTripRepository.remove(t.id);
      usePreferences.getState().set({ activeTripId: null });
      await qc.invalidateQueries({ queryKey: tripKeys.all("local") });
      toast({ title: "Trips removed from this device" });
    } catch (error) {
      toast({ tone: "error", title: "Couldn't clear this device", description: (error as Error).message });
    }
    setConfirm(false);
  };

  return (
    <Section title="Your data" description="Export your trips as JSON at any time.">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={exportTrips}>
          <Download /> Export trips
        </Button>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          <Trash /> Delete trips on this device
        </Button>
      </div>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent
          title="Delete trips on this device?"
          description="Every trip stored in this browser will be permanently removed. Trips synced to an account are not affected."
        >
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="primary" className="bg-danger hover:bg-danger/90" onClick={clearDevice}>
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

// ── About ───────────────────────────────────────────────────────────────────

function AboutSection() {
  const engine = useAssistantEngine(true);
  const engineLabel = engine.data
    ? {
        anthropic: "Anthropic Claude",
        openai: "OpenAI",
        deepseek: "DeepSeek",
        offline: "Offline (built-in planner, no AI provider configured)",
      }[engine.data]
    : "…";
  return (
    <Section title="Data & sources">
      <ul className="flex flex-col gap-2 text-[13px] leading-relaxed text-muted">
        <li>
          <strong className="text-ink">Places:</strong> curated by ATLAS; coordinates and facts from Wikidata and Wikipedia; photos from
          Wikimedia Commons under the license shown on each image.
        </li>
        <li>
          <strong className="text-ink">Public transport:</strong> Swiss timetables from transport.opendata.ch. Fares are not provided by the
          timetable service and are shown as estimates.
        </li>
        <li>
          <strong className="text-ink">Driving, walking & cycling:</strong> Google Routes or an OSRM server (driving) when configured;
          otherwise straight-line demo estimates, always labelled “Demo”.
        </li>
        <li>
          <strong className="text-ink">Maps:</strong> OpenFreeMap / OpenMapTiles © OpenStreetMap contributors; terrain from Mapzen/AWS
          Terrain Tiles. Globe imagery: NASA Blue Marble Next Generation and GIBS (NASA EOSDIS).
        </li>
        <li>
          <strong className="text-ink">Assistant:</strong> {engineLabel}
        </li>
      </ul>
    </Section>
  );
}
