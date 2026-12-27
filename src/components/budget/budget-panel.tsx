"use client";

import { ChevronDown, Info, LoaderCircle, Plus, Trash } from "lucide-react";
import { useState } from "react";
import { ConfidenceBadge } from "@/components/budget/confidence-badge";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import type { BudgetSummary } from "@/features/budget/compute";
import { addExpense, removeExpense, roomsFor, setRooms } from "@/features/itineraries/operations";
import { BUDGET_CATEGORIES, type BudgetCategory, type BudgetTier, type Trip } from "@/features/itineraries/types";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { usePreferences } from "@/stores/preferences";
import { CURRENCIES, type CurrencyCode } from "@/types/domain";

export const CATEGORY_LABELS: Record<BudgetCategory, string> = {
  transport: "Transport",
  accommodation: "Accommodation",
  food: "Food & drink",
  attractions: "Attractions",
  activities: "Activities",
  misc: "Miscellaneous",
};

const CATEGORY_COLORS: Record<BudgetCategory, string> = {
  transport: "var(--color-forest)",
  accommodation: "var(--color-pine)",
  food: "var(--color-sage)",
  attractions: "var(--color-lake)",
  activities: "var(--color-sand)",
  misc: "var(--color-faint)",
};

export function BudgetPanel({
  trip,
  budget,
  isLoading,
  edit,
}: {
  trip: Trip;
  budget: BudgetSummary | null;
  isLoading: boolean;
  edit: (op: (t: Trip) => Trip) => void;
}) {
  const { set } = usePreferences();
  const [open, setOpen] = useState<BudgetCategory | null>(null);
  const [showLines, setShowLines] = useState(false);

  if (!budget) return null;
  const c = budget.currency;
  const tier = trip.budget?.tier ?? budget.tier;
  const patchBudget = (patch: NonNullable<Trip["budget"]>) => edit((t) => ({ ...t, budget: { ...t.budget, ...patch }, updatedAt: new Date().toISOString() }));
  const max = Math.max(1, ...BUDGET_CATEGORIES.map((k) => budget.categories[k].planned));
  const empty = trip.days.every((d) => d.stops.length === 0) && trip.expenses.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <section className="atlas-hero rounded-2xl bg-pine p-4 text-paper">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sage">Estimated trip cost</p>
            <p className="mt-1 font-display text-[34px] leading-none tabular-nums">
              {budget.incomplete && budget.total === 0
                ? "Cost incomplete"
                : formatMoney(budget.total, c, { approx: budget.estimatedTotal > 0 })}
            </p>
            <p className="mt-1.5 text-[12.5px] text-paper/75">
              {budget.incomplete && budget.total === 0
                ? "Known costs are missing, so ATLAS is not showing zero."
                : `${formatMoney(budget.perPerson, c, { approx: budget.estimatedTotal > 0 })} per person · ${formatMoney(budget.perDay, c, { approx: budget.estimatedTotal > 0 })} per day`}
              {" · "}
              {budget.travelers} traveller
              {budget.travelers > 1 ? "s" : ""} · {budget.rooms} room{budget.rooms === 1 ? "" : "s"} · {budget.nights} night{budget.nights === 1 ? "" : "s"}
            </p>
            <p className="mt-1 text-[12px] text-paper/70">
              {budget.completeness}% of mandatory items priced
              {budget.fullyVerified ? "" : " · not fully verified"}
              {budget.optionalTotal > 0 ? ` · optional ${formatMoney(budget.optionalTotal, c, { approx: true })}` : ""}
              {budget.contingency > 0 ? ` · contingency ${formatMoney(budget.contingency, c)}` : ""}
            </p>
          </div>
          {isLoading && <LoaderCircle className="size-4 animate-spin text-sage" aria-label="Loading cost data" />}
        </div>
        <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-paper/15 pt-3 text-[11.5px]">
          <div>
            <dt className="text-paper/60">Known</dt>
            <dd className="font-bold tabular-nums">{formatMoney(budget.knownSubtotal, c)}</dd>
          </div>
          <div>
            <dt className="text-paper/60">Estimated</dt>
            <dd className="font-bold tabular-nums">{formatMoney(budget.estimatedSubtotal, c, { approx: true })}</dd>
          </div>
          <div>
            <dt className="text-paper/60">Unpriced</dt>
            <dd className="font-bold tabular-nums">{budget.unknownCosts.length}</dd>
          </div>
        </dl>
        <p className="mt-2 text-[11.5px] text-paper/70">
          Prices checked {budget.priceDate ?? "not dated"} · {budget.rateSource} {budget.rateDate}
          {budget.verifiedTotal > 0 ? ` · verified ${formatMoney(budget.verifiedTotal, c)}` : ""}
          {budget.userTotal > 0 ? ` · your entries ${formatMoney(budget.userTotal, c)}` : ""}
        </p>
        {budget.paidTotal > 0 && <p className="mt-2 text-[11.5px] text-paper/70">{formatMoney(budget.paidTotal, c)} already paid</p>}
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented<BudgetTier>
          label="Budget tier"
          size="sm"
          value={tier}
          onChange={(v) => {
            patchBudget({ tier: v, hotelTier: v, foodTier: v, transportTier: v });
            set({ budgetStyle: v === "comfortable" ? "mid" : v });
          }}
          options={[
            { value: "budget", label: "Budget" },
            { value: "comfortable", label: "Comfortable" },
            { value: "premium", label: "Premium" },
          ]}
        />
        <Select
          aria-label="Currency"
          value={c}
          onChange={(e) => set({ currency: e.target.value as CurrencyCode })}
          className="ml-auto h-8 w-auto text-[12.5px]"
        >
          {CURRENCIES.map((cur) => (
            <option key={cur}>{cur}</option>
          ))}
        </Select>
      </div>

      {empty ? (
        <p className="rounded-xl border border-dashed border-line p-4 text-center text-[13px] text-muted">
          Add stops to see an estimate for lodging, food, admissions and transport.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {BUDGET_CATEGORIES.map((k) => {
            const cat = budget.categories[k];
            const isOpen = open === k;
            return (
              <li key={k} className="rounded-xl border border-line bg-white/60">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : k)}
                  className="w-full px-3 py-2.5 text-left"
                >
                  <span className="flex items-center gap-2 text-[13px]">
                    <span className="size-2.5 rounded-sm" style={{ background: CATEGORY_COLORS[k] }} />
                    <span className="font-bold text-ink">{CATEGORY_LABELS[k]}</span>
                    <span className="ml-auto font-bold tabular-nums">
                      {cat.planned === 0 && cat.lines.length === 0 && budget.incomplete ? "Unknown" : formatMoney(cat.planned, c, { approx: cat.estimated > 0 })}
                    </span>
                    <ChevronDown className={cn("size-3.5 text-faint transition-transform", isOpen && "rotate-180")} />
                  </span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-sage-50">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${(cat.planned / max) * 100}%`, background: CATEGORY_COLORS[k] }}
                    />
                  </span>
                </button>
                {isOpen && (
                  <ul className="border-t border-line px-3 py-2">
                    {cat.lines.length === 0 && <li className="py-1 text-[12px] text-faint">Nothing in this category yet.</li>}
                    {cat.lines.map((l, i) => (
                      <li key={i} className="flex items-center gap-2 py-1 text-[12.5px]">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-ink">{l.label}</span>
                          {l.detail && <span className="block text-[11px] text-faint">{l.detail}</span>}
                        </span>
                        <ConfidenceBadge confidence={l.confidence} />
                        <span className="w-20 text-right font-semibold tabular-nums">
                          {formatMoney(l.amount, c, { approx: l.confidence === "estimate" })}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="grid grid-cols-2 gap-2 text-[12.5px]">
        <TierSelect label="Hotels" value={trip.budget?.hotelTier ?? tier} onChange={(hotelTier) => patchBudget({ hotelTier })} />
        <TierSelect label="Food" value={trip.budget?.foodTier ?? tier} onChange={(foodTier) => patchBudget({ foodTier })} />
        <TierSelect label="Transport" value={trip.budget?.transportTier ?? tier} onChange={(transportTier) => patchBudget({ transportTier })} />
        <label className="col-span-2 flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-[12.5px]">
          <input
            type="checkbox"
            checked={Boolean(trip.budget?.breakfastIncluded)}
            onChange={(e) => patchBudget({ breakfastIncluded: e.target.checked })}
          />
          Hotel breakfast included
        </label>
        <label className="rounded-xl border border-line px-3 py-2">
          <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Contingency %</span>
          <Input
            aria-label="Contingency percent"
            className="mt-1 h-8"
            type="number"
            min={0}
            max={50}
            value={trip.budget?.contingencyPercent ?? ""}
            onChange={(e) => {
              const n = Number(e.target.value);
              patchBudget({ contingencyPercent: e.target.value === "" || !Number.isFinite(n) ? undefined : Math.min(50, Math.max(0, n)) });
            }}
          />
        </label>
        {budget.nights > 0 && (
          <label className="col-span-2 rounded-xl border border-line px-3 py-2">
            <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Your hotel price / room / night</span>
            <span className="mt-1 flex gap-2">
              <Input
                aria-label="Hotel price per room per night"
                className="h-8"
                type="number"
                min={0}
                step="0.01"
                placeholder="Optional"
                defaultValue={trip.budget?.hotelNightly?.["0"]?.amount ?? ""}
                onBlur={(e) => {
                  const amount = Number(e.target.value);
                  const hotelNightly = { ...trip.budget?.hotelNightly };
                  if (!e.target.value || !Number.isFinite(amount) || amount <= 0) {
                    for (let i = 0; i < budget.nights; i++) delete hotelNightly[String(i)];
                  } else {
                    for (let i = 0; i < budget.nights; i++) hotelNightly[String(i)] = { amount, currency: c };
                  }
                  patchBudget({ hotelNightly });
                }}
              />
            </span>
          </label>
        )}
        <label className="rounded-xl border border-line px-3 py-2">
          <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Rooms</span>
          <span className="mt-1 flex items-center gap-2">
            <button type="button" className="font-bold" disabled={roomsFor(trip) <= 1} onClick={() => edit((t) => setRooms(t, roomsFor(t) - 1))}>−</button>
            <span className="tabular-nums">{roomsFor(trip)}</span>
            <button type="button" className="font-bold" disabled={roomsFor(trip) >= trip.travelers} onClick={() => edit((t) => setRooms(t, roomsFor(t) + 1))}>+</button>
          </span>
        </label>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[12px]">
        {budget.scenarios.map((s) => (
          <button
            key={s.tier}
            type="button"
            onClick={() => patchBudget({ tier: s.tier, hotelTier: s.tier, foodTier: s.tier, transportTier: s.tier })}
            className={cn("rounded-xl border px-2 py-2 text-left", s.tier === tier ? "border-forest bg-sage-50" : "border-line")}
          >
            <span className="block text-[10.5px] font-bold uppercase tracking-[0.12em] text-faint">{s.tier}</span>
            <span className="font-bold tabular-nums">{s.total === null ? "Unpriced" : formatMoney(s.total, c, { approx: true })}</span>
          </button>
        ))}
      </div>

      <button type="button" className="text-left text-[12.5px] font-semibold text-forest" onClick={() => setShowLines((v) => !v)}>
        {showLines ? "Hide" : "Show"} every expense
      </button>
      {showLines && (
        <ul className="grid gap-1">
          {budget.expenses.map((e) => (
            <li key={e.id} className="rounded-lg border border-line px-3 py-2 text-[12px]">
              <span className="flex justify-between gap-2">
                <span className="font-semibold text-ink">{e.label}{e.optional ? " · optional" : ""}</span>
                <span className="tabular-nums">{e.amount === null ? "Unpriced" : formatMoney(e.amount, c, { approx: e.reliability !== "verified-live" })}</span>
              </span>
              <span className="mt-0.5 block text-faint">
                {e.reliability.replace("-", " ")}
                {e.originalCurrency ? ` · ${e.originalAmount} ${e.originalCurrency}` : ""}
                {e.exchangeRate && e.originalCurrency !== c ? ` · rate ${e.exchangeRate} on ${e.rateDate}` : ""}
                {e.sourceUrl ? " · sourced" : ""}
              </span>
              {e.subcategory === "admission" && (
                <label className="mt-1 flex items-center gap-1.5 text-muted">
                  <input
                    type="checkbox"
                    checked={e.optional}
                    onChange={(ev) => {
                      const stop = trip.days.flatMap((d) => d.stops).find((s) => e.id === `admission-${s.placeSlug}`);
                      if (!stop) return;
                      const current = new Set(trip.budget?.optionalStopIds ?? []);
                      if (ev.target.checked) current.add(stop.id);
                      else current.delete(stop.id);
                      patchBudget({ optionalStopIds: [...current] });
                    }}
                  />
                  Optional
                </label>
              )}
            </li>
          ))}
        </ul>
      )}

      {budget.unknownCosts.length > 0 && (
        <p className="rounded-xl bg-sand-50 px-3 py-2 text-[12px] text-ink/80">
          Unpriced, not counted as free: {budget.unknownCosts.slice(0, 8).join(", ")}
          {budget.unknownCosts.length > 8 ? "…" : ""}.
        </p>
      )}

      {budget.pendingRoutes > 0 && (
        <p className="flex items-center gap-1.5 text-[12px] text-muted">
          <LoaderCircle className="size-3 animate-spin" /> Waiting for {budget.pendingRoutes} route{budget.pendingRoutes > 1 ? "s" : ""} to
          price transport…
        </p>
      )}

      <ExpenseSection trip={trip} edit={edit} currency={c} />

      <div className="flex gap-2 rounded-xl bg-sand-50 p-3 text-[12px] leading-relaxed text-ink/75">
        <Info className="mt-0.5 size-3.5 shrink-0 text-[var(--tint-note)]" />
        <div className="space-y-1">
          <p>
            Estimates use published lodging, food and admission prices, and distance-based transport only where ATLAS has a fare rule.
            They are planning guidance, not quotes. Unknown prices are left unpriced.
          </p>
          {budget.notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      </div>
    </div>
  );
}

function TierSelect({ label, value, onChange }: { label: string; value: BudgetTier; onChange: (tier: BudgetTier) => void }) {
  return (
    <label className="rounded-xl border border-line px-3 py-2">
      <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-faint">{label}</span>
      <Select aria-label={label} className="mt-1 h-8 text-[12.5px]" value={value} onChange={(e) => onChange(e.target.value as BudgetTier)}>
        <option value="budget">Budget</option>
        <option value="comfortable">Comfortable</option>
        <option value="premium">Premium</option>
      </Select>
    </label>
  );
}

function ExpenseSection({ trip, edit, currency }: { trip: Trip; edit: (op: (t: Trip) => Trip) => void; currency: CurrencyCode }) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <section>
      <div className="mb-2 flex items-center">
        <h3 className="eyebrow">Your expenses</h3>
        {!adding && (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setAdding(true)}>
            <Plus /> Add expense
          </Button>
        )}
      </div>
      {trip.expenses.length === 0 && !adding && (
        <p className="text-[12.5px] text-faint">Record bookings and actual spend — they’re added on top of the estimates above.</p>
      )}
      <ul className="flex flex-col gap-1">
        {trip.expenses.map((e) => (
          <li key={e.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] hover:bg-sage-50/60">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{e.label}</span>
              <span className="text-[11px] text-faint">
                {CATEGORY_LABELS[e.category]} · {e.paid ? "Paid" : "Planned"}
              </span>
            </span>
            <span className="font-semibold tabular-nums">{formatMoney(e.amount, e.currency)}</span>
            <button
              type="button"
              aria-label={`Remove ${e.label}`}
              onClick={() => edit((t) => removeExpense(t, e.id))}
              className="grid size-7 place-items-center rounded-md text-faint hover:bg-danger/10 hover:text-danger"
            >
              <Trash className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      {adding && (
        <form
          className="mt-2 grid grid-cols-2 gap-2 rounded-xl border border-line bg-white/70 p-3"
          onSubmit={(ev) => {
            ev.preventDefault();
            const f = new FormData(ev.currentTarget);
            const label = String(f.get("label") ?? "").trim();
            const amount = Number(f.get("amount"));
            if (!label) return setError("Add a short description.");
            if (!Number.isFinite(amount) || amount <= 0) return setError("Enter an amount greater than zero.");
            edit((t) =>
              addExpense(t, {
                label,
                amount: Math.round(amount * 100) / 100,
                currency: f.get("currency") as CurrencyCode,
                category: f.get("category") as BudgetCategory,
                paid: f.get("paid") === "on",
              }),
            );
            setError(null);
            setAdding(false);
          }}
        >
          <div className="col-span-2">
            <Label htmlFor="exp-label">Description</Label>
            <Input id="exp-label" name="label" autoFocus placeholder="e.g. Hotel Silberhorn, 2 nights" maxLength={120} />
          </div>
          <div>
            <Label htmlFor="exp-amount">Amount</Label>
            <Input id="exp-amount" name="amount" type="number" inputMode="decimal" step="0.01" min="0" />
          </div>
          <div>
            <Label htmlFor="exp-currency">Currency</Label>
            <Select id="exp-currency" name="currency" defaultValue={currency}>
              {CURRENCIES.map((cur) => (
                <option key={cur}>{cur}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="exp-category">Category</Label>
            <Select id="exp-category" name="category" defaultValue="accommodation">
              {BUDGET_CATEGORIES.map((k) => (
                <option key={k} value={k}>
                  {CATEGORY_LABELS[k]}
                </option>
              ))}
            </Select>
          </div>
          <label className="flex items-end gap-2 pb-2 text-[13px]">
            <input type="checkbox" name="paid" className="size-4 accent-forest" /> Already paid
          </label>
          {error && (
            <p role="alert" className="col-span-2 text-[12px] text-danger">
              {error}
            </p>
          )}
          <div className="col-span-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Save expense
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
