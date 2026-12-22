export type DistanceUnit = "km" | "mi";

export function formatDistance(km: number, unit: DistanceUnit = "km") {
  const value = unit === "mi" ? km * 0.621371 : km;
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit}`;
}

export function formatDuration(minutes: number) {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function formatHours(hours: number) {
  if (hours < 1) return `${Math.round(hours * 60)} min`;
  if (hours < 24) return `${hours % 1 ? hours.toFixed(1) : hours} h`;
  const d = hours / 24;
  return `${d % 1 ? d.toFixed(1) : d} day${d === 1 ? "" : "s"}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Formats month lists as compact ranges: [5,6,7,8,9,10] → "May–Oct". */
export function formatMonths(months: number[]) {
  if (months.length === 12) return "Year-round";
  const sorted = [...months].sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  for (const m of sorted) {
    const last = ranges.at(-1);
    if (last && m === last[1] + 1) last[1] = m;
    else ranges.push([m, m]);
  }
  // Join a Dec→Jan wrap.
  if (ranges.length > 1 && ranges[0][0] === 1 && ranges.at(-1)![1] === 12) {
    const first = ranges.shift()!;
    ranges.at(-1)![1] = first[1];
  }
  return ranges.map(([a, b]) => (a === b ? MONTHS[a - 1] : `${MONTHS[a - 1]}–${MONTHS[b - 1]}`)).join(", ");
}
