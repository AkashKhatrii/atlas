/** Minutes after midnight, [open, close). */
export type MinuteRange = [number, number];

/** One weekly pattern and the months it applies to. `week[0]` is Monday. */
export interface OpeningSchedule {
  months: number[];
  week: MinuteRange[][];
}

export interface RecordedHours {
  label: string;
  sourceUrl?: string;
  asOf?: string;
  schedule?: OpeningSchedule[];
}

export type DayHours = { status: "open"; ranges: MinuteRange[]; dated: boolean } | { status: "closed" };

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** 0 = Monday … 6 = Sunday, for an ISO date. */
export function weekdayOf(date: string): number {
  return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
}

export const weekdayName = (date: string) => WEEKDAYS[weekdayOf(date)];

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Recorded hours on a date. Without a date the weekday is unknown, so the widest
 * daily window is used and no day is ruled out. Null means hours are unknown.
 */
export function hoursOn(hours: RecordedHours | undefined, date: string | null): DayHours | null {
  const schedule = hours?.schedule;
  if (!schedule?.length) return null;
  if (date) {
    const month = Number(date.slice(5, 7));
    const entry = schedule.find((s) => s.months.includes(month));
    if (!entry) return null;
    const ranges = entry.week[weekdayOf(date)] ?? [];
    return ranges.length ? { status: "open", ranges, dated: true } : { status: "closed" };
  }
  const all = schedule.flatMap((s) => s.week.flat());
  if (!all.length) return null;
  return { status: "open", ranges: [[Math.min(...all.map((r) => r[0])), Math.max(...all.map((r) => r[1]))]], dated: false };
}

/**
 * Earliest start at or after `arrive` at which the visit finishes inside one open range.
 * A visit longer than the whole range only needs that whole range.
 */
export function earliestFit(day: DayHours, arrive: number, minutes: number): { start: number; range: MinuteRange } | null {
  if (day.status === "closed") return null;
  for (const range of day.ranges) {
    const [open, close] = range;
    const start = Math.max(arrive, open);
    if (start + Math.min(minutes, close - open) <= close) return { start, range };
  }
  return null;
}

/** Weekdays closed in every month of the schedule, e.g. ["Monday"]. */
export function weeklyClosures(hours: RecordedHours | undefined): string[] {
  const schedule = hours?.schedule;
  if (!schedule?.length) return [];
  return WEEKDAYS.filter((_, d) => schedule.every((s) => !(s.week[d]?.length)));
}
