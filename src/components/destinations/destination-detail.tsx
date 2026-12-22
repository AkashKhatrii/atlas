"use client";

import { ArrowUpRight, BookOpen, CalendarDays, Clock, ExternalLink, Mountain, Ticket, TrainFront, Users } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { ConfidenceBadge } from "@/components/budget/confidence-badge";
import { AddToTripMenu } from "@/components/itinerary/add-to-trip-menu";
import { CategoryIcon } from "@/components/map/category-icon";
import { CATEGORY_STYLES } from "@/config/categories";
import type { PlaceDetail, PlaceSummary } from "@/features/destinations/summary";
import { FX_AS_OF, formatPriceRange } from "@/lib/money";
import { formatDistance, formatMonths } from "@/lib/units";
import { cn } from "@/lib/utils";
import { usePreferences } from "@/stores/preferences";
import { PhotoGallery } from "./photo-gallery";
import { VisitVirtuallyButton } from "./visit-virtually";

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (code: string) => {
  try {
    return code ? (regionNames.of(code) ?? code) : "";
  } catch {
    return code;
  }
};

const formatLatLng = ({ lat, lng }: { lat: number; lng: number }) =>
  `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? "N" : "S"}, ${Math.abs(lng).toFixed(4)}°${lng >= 0 ? "E" : "W"}`;

export function DestinationDetail({
  detail,
  variant,
  onSelectRelated,
  headerActions,
}: {
  detail: PlaceDetail;
  variant: "panel" | "page";
  onSelectRelated?: (p: PlaceSummary) => void;
  headerActions?: ReactNode;
}) {
  const { place, parent, children, nearby } = detail;
  const { currency, distanceUnit } = usePreferences();
  const style = CATEGORY_STYLES[place.category];
  const typeLabel = place.settlementType ? place.settlementType[0].toUpperCase() + place.settlementType.slice(1) : style.label;
  const facts = place.facts;

  return (
    <article className="pb-10">
      <PhotoGallery
        media={place.media}
        alt={place.name}
        priority
        className={cn(variant === "panel" ? "h-60 rounded-t-[13px]" : "h-[min(52vh,520px)] rounded-2xl")}
      />

      <div className={cn(variant === "panel" ? "px-5" : "mx-auto max-w-3xl px-1")}>
        <header className="pt-5">
          <p className="eyebrow flex items-center gap-1.5">
            <span className="grid size-4 place-items-center rounded-full text-white" style={{ background: style.color }}>
              <CategoryIcon category={place.category} className="size-2.5" strokeWidth={2.6} />
            </span>
            {[typeLabel, place.openData ? null : place.region, countryName(place.countryCode)].filter(Boolean).join(" · ")}
          </p>
          <h1 className={cn("font-display mt-2 leading-[1.05] text-pine", variant === "panel" ? "text-[34px]" : "text-5xl md:text-6xl")}>
            {place.name}
          </h1>
          {place.localName && place.localName !== place.name && <p className="mt-1 text-[13px] italic text-muted">{place.localName}</p>}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <AddToTripMenu slug={place.slug} name={place.name} />
            {place.coordinates && <VisitVirtuallyButton name={place.name} coordinates={place.coordinates} />}
            {headerActions}
          </div>
        </header>

        {place.openData && (
          <p className="mt-5 flex gap-2.5 rounded-xl border border-line bg-sand-50/60 px-3.5 py-3 text-[12.5px] leading-snug text-muted">
            <BookOpen className="mt-px size-4 shrink-0 text-[#7a5a2a]" />
            <span>
              <strong className="font-semibold text-ink">Open data, not curated by ATLAS.</strong> Name, location, facts and photos come
              from Wikipedia, Wikidata and Wikimedia Commons. There’s no visit length, season or price guidance for this place yet.
            </span>
          </p>
        )}

        {place.summary && !(place.openData && place.summary === facts.wikipediaExtract) && (
          <p className={cn("mt-5 text-ink/90", variant === "panel" ? "text-[14.5px] leading-[1.65]" : "text-lg leading-relaxed")}>
            {place.summary}
          </p>
        )}

        <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line empty:hidden">
          {place.recommendedDuration && <Fact icon={<Clock />} label="Recommended time" value={place.recommendedDuration.label} />}
          {place.bestSeason && (
            <Fact icon={<CalendarDays />} label="Best season" value={formatMonths(place.bestSeason.months)} hint={place.bestSeason.note} />
          )}
          {facts.elevationM !== undefined && (
            <Fact icon={<Mountain />} label="Elevation" value={`${facts.elevationM.toLocaleString("en-GB")} m`} source="Wikidata" />
          )}
          {facts.population !== undefined && place.kind === "destination" && (
            <Fact
              icon={<Users />}
              label="Population"
              value={facts.population.toLocaleString("en-GB")}
              hint={facts.populationYear ? `As of ${facts.populationYear}` : undefined}
              source="Wikidata"
            />
          )}
        </dl>

        {place.highlights.length > 0 && (
          <Section title="Highlights">
            <ul className="space-y-2">
              {place.highlights.map((h) => (
                <li key={h} className="flex gap-3 text-[14px] leading-snug text-ink/90">
                  <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-sage" />
                  {h}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {(place.admission.length > 0 || place.costs) && (
          <Section
            title="Costs"
            aside={
              <span className="text-[11px] text-faint">
                Guidance reviewed {place.admission[0]?.asOf ?? place.costs?.lodgingPerNight.asOf}
              </span>
            }
          >
            <ul className="divide-y divide-line rounded-xl border border-line bg-white/50">
              {[...place.admission, ...(place.costs ? [place.costs.lodgingPerNight, place.costs.foodPerDay] : [])].map((p) => (
                <li key={p.label} className="flex items-start gap-3 px-3.5 py-3">
                  <Ticket className="mt-0.5 size-4 shrink-0 text-faint" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-ink">{p.label}</p>
                    {p.note && <p className="mt-0.5 text-[12px] leading-snug text-muted">{p.note}</p>}
                    {p.sourceUrl && (
                      <a
                        href={p.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-[12px] font-semibold text-forest hover:underline"
                      >
                        Check current price <ExternalLink className="size-3" />
                      </a>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[13.5px] font-bold tabular-nums text-pine">{formatPriceRange(p, currency)}</span>
                    {!(p.amount === 0 && !p.amountMax) && <ConfidenceBadge confidence={p.confidence} />}
                  </div>
                </li>
              ))}
            </ul>
            {currency !== "CHF" && (
              <p className="mt-2 text-[11px] text-faint">Converted from CHF at reference rates ({FX_AS_OF}); approximate.</p>
            )}
          </Section>
        )}

        {place.gettingThere.length > 0 && (
          <Section title="Getting there">
            <ul className="space-y-2.5">
              {place.gettingThere.map((g) => (
                <li key={g} className="flex gap-3 text-[14px] leading-snug text-ink/90">
                  <TrainFront className="mt-0.5 size-4 shrink-0 text-forest" />
                  {g}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {place.tips.length > 0 && (
          <Section title="Practical tips">
            <ul className="space-y-2.5">
              {place.tips.map((t) => (
                <li key={t} className="rounded-lg bg-sage-50/70 px-3.5 py-2.5 text-[13.5px] leading-snug text-ink/90">
                  {t}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {parent && (
          <Section title="Base yourself in">
            <RelatedList items={[parent]} onSelect={onSelectRelated} unit={distanceUnit} />
          </Section>
        )}
        {children.length > 0 && (
          <Section title={`Popular attractions${place.kind === "destination" ? ` near ${place.name}` : ""}`}>
            <RelatedList items={children} onSelect={onSelectRelated} unit={distanceUnit} />
          </Section>
        )}
        {nearby.length > 0 && (
          <Section title="Nearby">
            <RelatedList items={nearby} onSelect={onSelectRelated} unit={distanceUnit} />
          </Section>
        )}

        {facts.wikipediaExtract && (
          <Section title="From Wikipedia">
            <blockquote className="border-l-2 border-sage pl-4 text-[13.5px] leading-relaxed text-ink/80">
              {facts.wikipediaExtract}
            </blockquote>
            <p className="mt-2 text-[11px] text-faint">
              Text from{" "}
              <a className="underline underline-offset-2" href={facts.wikipediaUrl} target="_blank" rel="noopener noreferrer">
                Wikipedia
              </a>{" "}
              under{" "}
              <a
                className="underline underline-offset-2"
                href="https://creativecommons.org/licenses/by-sa/4.0/"
                target="_blank"
                rel="noopener noreferrer"
              >
                CC BY-SA 4.0
              </a>
              .
            </p>
          </Section>
        )}

        <p className="mt-8 border-t border-line pt-4 text-[11px] leading-relaxed text-faint">
          Coordinates {formatLatLng(place.coordinates)} and facts from{" "}
          <a
            className="underline underline-offset-2"
            href={`https://www.wikidata.org/wiki/${facts.wikidataId}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Wikidata {facts.wikidataId}
          </a>{" "}
          (CC0).{" "}
          {place.openData
            ? "Photos from Wikimedia Commons under the licences shown. Not reviewed by ATLAS: check details before you go."
            : "Editorial guidance by ATLAS — prices are estimates unless marked verified."}
        </p>
      </div>
    </article>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="eyebrow">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Fact({ icon, label, value, hint, source }: { icon: ReactNode; label: string; value: string; hint?: string; source?: string }) {
  return (
    <div className="bg-paper px-3.5 py-3 [&_svg]:size-3.5">
      <dt className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
        {icon}
        {label}
        {source && <span className="ml-auto text-[10px] font-medium text-faint">{source}</span>}
      </dt>
      <dd className="mt-1 text-[14px] font-bold text-pine">{value}</dd>
      {hint && <dd className="mt-0.5 text-[11.5px] leading-snug text-muted">{hint}</dd>}
    </div>
  );
}

function RelatedList({
  items,
  onSelect,
  unit,
}: {
  items: (PlaceSummary & { distanceKm?: number })[];
  onSelect?: (p: PlaceSummary) => void;
  unit: "km" | "mi";
}) {
  return (
    <ul className="grid gap-2">
      {items.map((p) => {
        const inner = (
          <>
            <span className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-sage-50">
              {p.thumbUrl && <Image src={p.thumbUrl} alt="" fill unoptimized sizes="48px" className="object-cover" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-semibold text-ink">{p.name}</span>
              <span className="block truncate text-[12px] text-muted">
                {CATEGORY_STYLES[p.category].label}
                {p.distanceKm !== undefined && ` · ${formatDistance(p.distanceKm, unit)} away`}
              </span>
            </span>
            <ArrowUpRight className="size-4 shrink-0 text-faint transition-colors group-hover:text-pine" />
          </>
        );
        const cls = "group flex w-full items-center gap-3 rounded-xl p-1.5 pr-3 text-left transition-colors hover:bg-sage-50/70";
        return (
          <li key={p.slug}>
            {onSelect ? (
              <button type="button" className={cls} onClick={() => onSelect(p)}>
                {inner}
              </button>
            ) : (
              <Link href={`/destinations/${p.slug}`} className={cls}>
                {inner}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
