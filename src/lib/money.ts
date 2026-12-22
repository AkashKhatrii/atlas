import type { CurrencyCode, PriceInfo } from "@/types/domain";

/**
 * Reference conversion rates used only to display approximate figures in the
 * user's preferred currency. They are not live FX rates; the UI labels any
 * converted amount as approximate. Update `FX_AS_OF` when refreshing.
 */
export const FX_AS_OF = "2025-06";
const CHF_PER_UNIT: Record<CurrencyCode, number> = {
  CHF: 1,
  EUR: 0.94,
  USD: 0.82,
  GBP: 1.1,
  AED: 0.22,
};

export function convert(amount: number, from: CurrencyCode, to: CurrencyCode): number {
  if (from === to) return amount;
  return (amount * CHF_PER_UNIT[from]) / CHF_PER_UNIT[to];
}

export function formatMoney(amount: number, currency: CurrencyCode, opts: { approx?: boolean } = {}) {
  const formatted = new Intl.NumberFormat("en-CH", {
    style: "currency",
    currency,
    maximumFractionDigits: amount >= 100 ? 0 : 2,
    minimumFractionDigits: 0,
  }).format(amount);
  return opts.approx ? `≈ ${formatted}` : formatted;
}

export function formatPriceRange(price: PriceInfo, to: CurrencyCode): string {
  if (price.amount === 0 && !price.amountMax) return "Free";
  const approx = price.confidence !== "verified" || price.currency !== to;
  const lo = convert(price.amount, price.currency, to);
  if (price.amountMax && price.amountMax !== price.amount) {
    const hi = convert(price.amountMax, price.currency, to);
    return `${approx ? "≈ " : ""}${formatMoney(lo, to)}–${formatMoney(hi, to).replace(/^[^\d]*/, "")}`;
  }
  return formatMoney(lo, to, { approx });
}

export const midpoint = (p: PriceInfo) => (p.amountMax ? (p.amount + p.amountMax) / 2 : p.amount);
