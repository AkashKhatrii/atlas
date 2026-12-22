import { dayDate } from "./operations";
import type { NightStay, Trip } from "./types";

/** iCalendar text values escape backslashes, semicolons, commas and newlines. */
function escapeText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lines longer than 75 octets continue on the next line after a space (RFC 5545 §3.1). */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const charSize = new TextEncoder().encode(char).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (size + charSize > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += charSize;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const compactDate = (iso: string) => iso.replace(/-/g, "");

function nextDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function stamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/**
 * One all-day event per trip day, listing its stops and where the night is spent.
 * Returns null for undated trips — there's nothing to put in a calendar.
 */
export function buildIcs(
  trip: Trip,
  nameOf: (slug: string) => string,
  stays: (NightStay | null)[] = [],
  now: Date = new Date(),
): string | null {
  if (!trip.startDate) return null;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ATLAS//Trip planner//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  lines.push(`X-WR-CALNAME:${escapeText(trip.name)}`);

  trip.days.forEach((day, i) => {
    const date = dayDate(trip, i)!;
    const names = day.stops.map((s) => nameOf(s.placeSlug));
    const stay = stays[i];
    const summary = `${trip.name} · Day ${i + 1}${names.length ? `: ${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}` : ""}`;
    const description = [
      ...(names.length ? names.map((n, k) => `${k + 1}. ${n}`) : ["No stops planned."]),
      ...(day.note ? ["", day.note] : []),
      ...(stay ? ["", `Night in ${nameOf(stay.slug)}`] : []),
    ].join("\n");

    lines.push(
      "BEGIN:VEVENT",
      `UID:${day.id}@atlas`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${compactDate(date)}`,
      `DTEND;VALUE=DATE:${compactDate(nextDay(date))}`,
      `SUMMARY:${escapeText(summary)}`,
      `DESCRIPTION:${escapeText(description)}`,
      ...(stay ? [`LOCATION:${escapeText(nameOf(stay.slug))}`] : names[0] ? [`LOCATION:${escapeText(names[0])}`] : []),
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  });

  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

/** "Switzerland in June" → "switzerland-in-june.ics" */
export function icsFileName(trip: Trip): string {
  const base = trip.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${base || "trip"}.ics`;
}
