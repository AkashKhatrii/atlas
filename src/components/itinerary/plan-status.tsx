"use client";

import { CircleAlert, CircleCheck, Info, Sparkles, TriangleExclamationPoint } from "lucide-react";
import { useState } from "react";
import type { PlanRationale, Trip, TripValidation } from "@/features/itineraries/types";
import { cn } from "@/lib/utils";

const STATUS: Record<TripValidation["status"], { label: string; icon: typeof CircleCheck; className: string }> = {
  ready: { label: "Ready", icon: CircleCheck, className: "bg-forest/10 text-forest" },
  "ready-with-warnings": { label: "Ready with warnings", icon: Info, className: "bg-sand/30 text-ink" },
  "needs-attention": { label: "Needs attention", icon: TriangleExclamationPoint, className: "bg-danger/10 text-danger" },
  incomplete: { label: "Incomplete information", icon: CircleAlert, className: "bg-demo/10 text-ink" },
};

const SEVERITY_DOT: Record<TripValidation["issues"][number]["severity"], string> = {
  critical: "bg-danger",
  high: "bg-danger/70",
  medium: "bg-demo",
  low: "bg-line-strong",
};

/** A few seconds' grace: the trip is saved right after validation runs. */
const STALE_AFTER_MS = 60_000;

/**
 * How the generated plan checked out (both planning modes), plus the AI summary and a rationale built
 * from validated data. The status reflects the plan as generated; edits since aren't re-validated here.
 */
export function PlanStatusBanner({ trip }: { trip: Trip }) {
  const [open, setOpen] = useState(false);
  const meta = trip.aiPlan;
  const validation = trip.validation;
  const rationale = meta?.rationale;
  const issues = validation?.issues.filter((i) => i.severity !== "low") ?? [];
  const rating = meta?.rating;
  const hasDetails = Boolean(issues.length || rationale || meta?.tradeOffs?.length || meta?.sources?.length || rating);
  const stale = validation && new Date(trip.updatedAt).getTime() - new Date(validation.checkedAt).getTime() > STALE_AFTER_MS;
  const status = validation ? STATUS[validation.status] : null;

  return (
    <div className="border-b border-line bg-sage-50/40 px-4 py-2.5 text-[12px]">
      <div className="flex flex-wrap items-center gap-2">
        {(trip.planningMode === "ai" || meta) && (
          <span className="inline-flex items-center gap-1.5 font-semibold text-forest">
            <Sparkles className="size-3.5" /> AI-planned
            {meta?.engine && <span className="font-normal text-muted">· {meta.engine}</span>}
          </span>
        )}
        {status && validation && (
          <span
            className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", status.className)}
            title={`Quality score ${validation.score}/100 when the plan was generated`}
          >
            <status.icon className="size-3" /> {status.label}
            {issues.length > 0 && <span className="font-normal">· {issues.length} to review</span>}
          </span>
        )}
        {rating && !rating.skipped && rating.score !== undefined && (
          <span
            className="inline-flex items-center rounded-full bg-forest/10 px-2 py-0.5 text-[11px] font-semibold text-forest"
            title="Rating from the other planning model when the plan was generated"
          >
            Rating {rating.score}/100
          </span>
        )}
        {rating?.skipped && <span className="text-[11px] text-muted">Second rating skipped</span>}
        {hasDetails && (
          <button type="button" onClick={() => setOpen((o) => !o)} className="ml-auto text-[11.5px] font-semibold text-forest hover:text-pine">
            {open ? "Hide details" : rationale ? "Rationale & checks" : "Details"}
          </button>
        )}
      </div>
      {meta?.summary && <p className="mt-1 leading-relaxed text-ink/85">{meta.summary}</p>}
      {stale && <p className="mt-1 text-[11px] text-faint">Checked when the plan was generated; your edits since then aren&apos;t reflected in this status.</p>}
      {open && (
        <div className="mt-2.5 flex flex-col gap-2.5 border-t border-line pt-2 text-[11.5px] text-muted">
          {rating && (
            <Section title="Trip rating">
              {rating.skipped ? (
                <p>
                  The checklist decided this plan because the second model rating was skipped
                  {rating.log?.find((entry) => entry.kept)?.reason ? `: ${rating.log.find((entry) => entry.kept)?.reason}` : "."}
                </p>
              ) : (
                <p>
                  {rating.score}/100
                  {rating.engine ? ` · rated by ${rating.engine}` : ""}
                  {rating.model ? ` (${rating.model})` : ""}
                  {` · ${rating.attempts} attempt${rating.attempts === 1 ? "" : "s"}`}
                </p>
              )}
              {rating.reason && <p className="mt-0.5">{rating.reason}</p>}
              {rating.missing && rating.missing.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {rating.missing.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
              {rating.feedback && <p className="mt-1">Feedback: {rating.feedback}</p>}
              {rating.skipped && <p className="mt-0.5">{rating.attempts} attempt{rating.attempts === 1 ? "" : "s"}</p>}
            </Section>
          )}
          {rating?.log && rating.log.length > 0 && (
            <Section title="Planning log">
              <ol className="space-y-2">
                {rating.log.map((entry) => (
                  <li key={entry.attempt}>
                    <p className="font-medium text-ink/80">
                      Attempt {entry.attempt}
                      {entry.kept ? " · kept" : ""}
                      {` · checklist ${entry.checklistScore}/100`}
                      {entry.ratingSkipped ? " · second rating skipped" : entry.ratingScore !== undefined ? ` · rating ${entry.ratingScore}/100` : ""}
                      {entry.retry ? ` · retried the ${entry.retry}` : ""}
                    </p>
                    {entry.reason && <p className="mt-0.5">{entry.reason}</p>}
                    {entry.missing.length > 0 && (
                      <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                        {entry.missing.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    )}
                    {entry.feedback && <p className="mt-0.5">Feedback: {entry.feedback}</p>}
                  </li>
                ))}
              </ol>
            </Section>
          )}
          {issues.length > 0 && (
            <Section title="To review">
              <ul className="space-y-0.5">
                {issues.map((issue, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", SEVERITY_DOT[issue.severity])} aria-label={issue.severity} />
                    <span>{issue.message}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {rationale && <RationaleSections rationale={rationale} />}
          {!rationale && meta?.tradeOffs && meta.tradeOffs.length > 0 && <List title="Trade-offs & notes" items={meta.tradeOffs} />}
          {meta?.sources && meta.sources.length > 0 && (
            <Section title="Research sources">
              <ul className="flex flex-wrap gap-x-3 gap-y-1">
                {meta.sources.slice(0, 6).map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong hover:text-pine">
                      {s.title ?? new URL(s.url).hostname}
                    </a>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      )}
    </div>
  );
}

function RationaleSections({ rationale }: { rationale: PlanRationale }) {
  return (
    <>
      <Section title="Where you stay">
        <p>{rationale.overnight}</p>
        {rationale.destinations.length > 0 && <p className="mt-0.5">{rationale.destinations.join(" · ")}</p>}
      </Section>
      <Section title="Getting between bases">
        <p>{rationale.route}</p>
      </Section>
      <List title="Highlights" items={rationale.experiences} />
      <List title="Book ahead" items={rationale.requiresBooking ?? []} />
      <List title="Checked" items={rationale.verified ?? []} />
      <List title="Estimated or not verified" items={rationale.unverified} />
      <List title="From your instructions" items={rationale.userProvided ?? []} />
      <List title="Trade-offs" items={rationale.tradeOffs} />
      <List title="What ATLAS adjusted in the AI's draft" items={rationale.changes ?? []} />
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="font-semibold text-ink/80">{title}</p>
      <div className="mt-0.5">{children}</div>
    </div>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <Section title={title}>
      <ul className="list-disc space-y-0.5 pl-4">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </Section>
  );
}
