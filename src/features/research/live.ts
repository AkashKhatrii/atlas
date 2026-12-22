import "server-only";
import { researchBriefPayload } from "./index";
import type { ResearchSource } from "./types";

const OFFICIAL_HOSTS = [
  "visitdubai.com",
  "museumofthefuture.ae",
  "ticket.atthetop.ae",
  "louvreabudhabi.ae",
  "myswitzerland.com",
  "italia.it",
  "tourismthailand.org",
];

function allowed(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return OFFICIAL_HOSTS.some((allowedHost) => host === allowedHost || host.endsWith(`.${allowedHost}`));
  } catch {
    return false;
  }
}

/** Fetches an official page when possible. Never treats a failed fetch as a fact. */
export async function fetchOfficialSnippet(url: string): Promise<{ url: string; retrievedAt: string; excerpt: string | null; error?: string }> {
  const retrievedAt = new Date().toISOString().slice(0, 10);
  if (!allowed(url)) return { url, retrievedAt, excerpt: null, error: "Only official tourism or attraction pages can be fetched." };
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: "text/html" } });
    if (!res.ok) return { url, retrievedAt, excerpt: null, error: `The official page returned ${res.status}.` };
    const text = (await res.text()).replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return { url, retrievedAt, excerpt: text.slice(0, 1200) };
  } catch (error) {
    return { url, retrievedAt, excerpt: null, error: (error as Error).message };
  }
}

export async function researchLocation(args: { countries: string[]; query?: string; fetchOfficial?: boolean }) {
  const briefs = researchBriefPayload(args.countries, args.query);
  const live: { url: string; retrievedAt: string; excerpt: string | null; error?: string }[] = [];
  if (args.fetchOfficial) {
    const urls = [...new Set(briefs.flatMap((brief) => brief.sources.filter((source: ResearchSource) => source.kind.startsWith("official")).map((source) => source.url)))].slice(0, 3);
    for (const url of urls) live.push(await fetchOfficialSnippet(url));
  }
  return {
    briefs,
    live_official_pages: live,
    provenance_note: "Stored briefs keep source URLs and retrieval dates. Live excerpts are included only when an official page could be read. Missing prices or hours stay unknown.",
  };
}
