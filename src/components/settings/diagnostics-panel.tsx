"use client";

import { ClipboardCopy, Trash } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  clearRequestRecords,
  formatDuration,
  getRequestRecords,
  subscribeRequestRecords,
  type RequestRecord,
} from "@/lib/diagnostics/request-log";
import { cn } from "@/lib/utils";
import { toast } from "@/stores/toast";

const EMPTY: RequestRecord[] = [];
const BUILD = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local";

function routeOf(path: string) {
  return path.replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "/:id");
}

function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
}

interface RouteStats {
  route: string;
  count: number;
  failed: number;
  p50: number;
  p95: number;
}

function summarize(records: RequestRecord[]): RouteStats[] {
  const groups = new Map<string, RequestRecord[]>();
  for (const r of records) {
    if (r.method === "JS") continue;
    const key = `${r.method} ${routeOf(r.path)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.entries()]
    .map(([route, list]) => {
      const ms = list.map((r) => r.ms).sort((a, b) => a - b);
      const failed = list.filter((r) => !r.ok && r.error !== "Cancelled").length;
      return { route, count: list.length, failed, p50: percentile(ms, 0.5), p95: percentile(ms, 0.95) };
    })
    .sort((a, b) => b.failed - a.failed || b.count - a.count);
}

function statusLabel(r: RequestRecord) {
  if (r.method === "JS") return "Error";
  if (r.status === null) return r.error === "Cancelled" ? "Cancelled" : "No reply";
  return String(r.status);
}

/** Recent API calls on this device, per-route timings, and a copyable report for debugging. */
export function DiagnosticsPanel() {
  const records = useSyncExternalStore(subscribeRequestRecords, getRequestRecords, () => EMPTY);
  const [showAll, setShowAll] = useState(false);
  const stats = useMemo(() => summarize(records), [records]);
  const failures = records.filter((r) => !r.ok && r.error !== "Cancelled");
  const recent = [...(showAll ? records : failures)].reverse().slice(0, 40);

  const copyReport = async () => {
    const report = {
      build: BUILD,
      generatedAt: new Date().toISOString(),
      userAgent: navigator.userAgent,
      online: navigator.onLine,
      routes: stats,
      records: records.slice(-100),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      toast({ title: "Diagnostics copied", description: "Paste it into a message to share what happened." });
    } catch (error) {
      toast({ tone: "error", title: "Couldn't copy", description: (error as Error).message });
    }
  };

  if (!records.length) {
    return <p className="text-[13px] text-muted">No requests recorded on this device yet.</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-muted">
        {records.length} recent requests on this device, <strong className={failures.length ? "text-danger" : "text-ink"}>{failures.length} failed</strong>.
        Build {BUILD}.
      </p>

      <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
        {stats.map((s) => (
          <li key={s.route} className="flex flex-col gap-0.5 px-3 py-2 text-[12px] tabular-nums">
            <span className="truncate font-mono text-[11.5px] text-ink">{s.route}</span>
            <span className="text-muted">
              {s.count} {s.count === 1 ? "call" : "calls"} ·{" "}
              <span className={cn(s.failed ? "font-bold text-danger" : undefined)}>{s.failed} failed</span> · typical{" "}
              {formatDuration(s.p50)} · slowest 5% {formatDuration(s.p95)}
            </span>
          </li>
        ))}
      </ul>

      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-bold text-ink">{showAll ? "Recent requests" : "Recent failures"}</p>
          <button type="button" className="text-[12.5px] font-bold text-muted underline-offset-2 hover:underline" onClick={() => setShowAll((v) => !v)}>
            {showAll ? "Show failures only" : "Show all requests"}
          </button>
        </div>
        {recent.length ? (
          <ul className="mt-2 flex flex-col divide-y divide-line rounded-xl border border-line">
            {recent.map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5 px-3 py-2 text-[12px]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate font-mono text-[11.5px] text-ink">
                    {r.method} {r.path}
                  </span>
                  <span className={cn("shrink-0 font-bold tabular-nums", r.ok ? "text-forest" : "text-danger")}>
                    {statusLabel(r)} · {formatDuration(r.ms)}
                  </span>
                </div>
                {r.error && <p className="break-words text-muted">{r.error}</p>}
                <p className="text-[11px] text-faint">
                  {new Date(r.at).toLocaleString()} · Ref {r.id}
                  {r.stage ? ` · step ${r.stage}` : ""}
                  {r.background ? " · app was in background" : ""}
                  {r.offline ? " · offline" : ""}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[13px] text-muted">No failures recorded.</p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={copyReport}>
          <ClipboardCopy /> Copy report
        </Button>
        <Button variant="ghost" onClick={clearRequestRecords}>
          <Trash /> Clear
        </Button>
      </div>
    </div>
  );
}
