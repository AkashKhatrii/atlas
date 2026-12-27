"use client";

import { CATEGORY_LABELS } from "@/components/budget/budget-panel";
import type { BudgetSummary } from "@/features/budget/compute";
import { BUDGET_CATEGORIES, type BudgetCategory } from "@/features/itineraries/types";
import { formatMoney } from "@/lib/money";

const COLORS: Record<BudgetCategory, string> = {
  accommodation: "var(--pine)",
  transport: "var(--forest)",
  food: "var(--sage)",
  attractions: "var(--lake)",
  activities: "var(--sand)",
  misc: "var(--faint)",
};

/** Whole-trip cost for the printable itinerary: total, per person, per night, and the split by category. */
export function TripCostSummary({ budget, isLoading }: { budget: BudgetSummary | null; isLoading?: boolean }) {
  if (!budget) return null;
  const c = budget.currency;
  const approx = budget.estimatedTotal > 0;
  const nothingKnown = budget.total === 0;
  const cats = BUDGET_CATEGORIES.map((k) => ({ k, amount: budget.categories[k].planned, approx: budget.categories[k].estimated > 0 })).filter((x) => x.amount > 0);

  return (
    <section className="break-inside-avoid overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="grid gap-4 p-5 sm:grid-cols-[1.1fr_1fr] sm:items-end">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-faint">Estimated trip cost</p>
          <p className="mt-2 font-display text-[40px] leading-none tracking-tight tabular-nums text-pine">
            {nothingKnown ? (isLoading ? "Calculating…" : "Not yet known") : formatMoney(budget.total, c, { approx })}
          </p>
          <p className="mt-2 text-[12.5px] text-muted">
            {budget.travelers} traveller{budget.travelers > 1 ? "s" : ""} · {budget.nights} night{budget.nights === 1 ? "" : "s"}
            {budget.incomplete && !nothingKnown ? ` · ${budget.completeness}% of items priced` : ""}
            {!nothingKnown ? ` · ${budget.rateSource} ${budget.rateDate}` : ""}
          </p>
        </div>
        {!nothingKnown && (
          <dl className="grid grid-cols-2 gap-2">
            <Stat label="Per person" value={formatMoney(budget.perPerson, c, { approx })} />
            <Stat label="Per day" value={formatMoney(budget.total / Math.max(1, budget.days), c, { approx })} />
          </dl>
        )}
      </div>

      {cats.length > 0 && (
        <div className="border-t border-line px-5 pb-5 pt-4">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-sage-50" aria-hidden>
            {cats.map(({ k, amount }) => (
              <span key={k} style={{ width: `${(amount / budget.total) * 100}%`, background: COLORS[k] }} className="h-full first:rounded-l-full last:rounded-r-full" />
            ))}
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-[12.5px] sm:grid-cols-3">
            {cats.map(({ k, amount, approx: a }) => (
              <div key={k} className="flex items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ background: COLORS[k] }} />
                <dt className="text-muted">{CATEGORY_LABELS[k]}</dt>
                <dd className="ml-auto font-semibold tabular-nums text-ink">{formatMoney(amount, c, { approx: a })}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="space-y-1 bg-paper-deep/60 px-5 py-3 text-[11.5px] leading-relaxed text-faint">
        {budget.unknownCosts.length > 0 && (
          <p>
            <span className="font-semibold text-muted">Not included (no reliable price):</span> {budget.unknownCosts.slice(0, 6).join(", ")}
            {budget.unknownCosts.length > 6 ? ` and ${budget.unknownCosts.length - 6} more` : ""}.
          </p>
        )}
        <p>
          Planning estimate from published traveller averages, not a quote. Hotels are priced per double room. Flights to and from home, and journeys with no fare guidance, are not included.
        </p>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-sage-50 px-3 py-2">
      <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-faint">{label}</dt>
      <dd className="mt-0.5 text-[15px] font-bold tabular-nums text-pine">{value}</dd>
    </div>
  );
}
