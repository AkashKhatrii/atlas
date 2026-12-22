import { ArrowRight, Map as MapIcon, Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { LandingHero } from "@/components/globe/landing-hero";
import { AtlasMark } from "@/components/layout/app-shell";
import { ContinueTrip } from "@/components/start/continue-trip";
import { Button } from "@/components/ui/button";
import { getPlace, listCountries } from "@/features/destinations/catalog";
import { countryCardData } from "@/lib/globe/country-card-data";

const COVER_SLUGS = ["lauterbrunnen", "hallstatt", "florence"];

export default function Home() {
  const covers = COVER_SLUGS.map((slug) => getPlace(slug)).flatMap((p) => (p?.media[0] ? [{ place: p, photo: p.media[0] }] : []));
  const countries = listCountries();
  const liveCount = countries.filter((c) => c.status === "live").length;
  const cards = Object.fromEntries(countries.map((c) => [c.code, countryCardData(c.code, c.name)]));
  const liveCodes = countries.filter((c) => cards[c.code]?.live).map((c) => c.code);

  return (
    <>
      <link rel="preload" href="/globe/earth-globe-still.webp" as="image" />
      <LandingHero
        liveCodes={liveCodes}
        cards={cards}
        overlay={
          <div className="pointer-events-none mx-auto flex max-w-6xl flex-col px-5 pt-8 text-white md:px-10">
            <header className="flex items-center gap-2">
              <AtlasMark />
              <span className="font-display text-[22px] tracking-[0.06em] text-white">ATLAS</span>
            </header>
            <section data-landing-copy="" className="mt-10 max-w-md md:mt-16 md:max-w-[min(32rem,40vw)]">
              <p className="eyebrow text-white/80">Explore the world · Plan your journey</p>
              <h1 className="mt-2 font-display text-[40px] leading-[1.02] text-white md:text-[56px]">
                A trip that makes sense, from the first idea to the last train.
              </h1>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/85">
                Answer four quick questions and ATLAS drafts a day-by-day route through {liveCount} countries of curated places — with
                night stays, real timetables where they exist, and nothing invented.
              </p>
              <div className="pointer-events-auto mt-7 flex flex-wrap gap-2">
                <Button asChild variant="primary" size="lg">
                  <Link href="/start">
                    <Sparkles /> Plan a trip
                  </Link>
                </Button>
                <Button asChild size="lg">
                  <Link href="/explore">
                    <MapIcon /> Explore the map
                  </Link>
                </Button>
              </div>
              <div className="pointer-events-auto w-fit">
                <ContinueTrip />
              </div>
            </section>
          </div>
        }
      />
      <div className="bg-paper">
        <div className="mx-auto flex max-w-5xl flex-col px-5 pb-16 pt-12 md:px-10">
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3" aria-label="Places in ATLAS">
            {covers.map(({ place, photo }) => (
              <li key={place.slug}>
                <Link href={`/destinations/${place.slug}`} className="group block">
                  <figure className="relative h-40 overflow-hidden rounded-2xl md:h-56">
                    <Image
                      src={photo.url}
                      alt={place.name}
                      fill
                      unoptimized
                      sizes="(min-width: 768px) 480px, 100vw"
                      className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                    <figcaption className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/55 to-transparent px-3 pb-2 pt-8 text-white">
                      <span className="text-[13.5px] font-semibold">{place.name}</span>
                      <span className="truncate text-[10px] opacity-80">
                        {photo.author} · {photo.license}
                      </span>
                    </figcaption>
                  </figure>
                </Link>
              </li>
            ))}
          </ul>

          <section className="mt-16 grid gap-4 sm:grid-cols-3" aria-label="How it works">
            {[
              ["1", "Tell us the basics", "Where, when, who's coming and how you like to travel."],
              ["2", "Get a draft", "Base towns, sights per day and night stays, ordered to avoid back-tracking."],
              ["3", "Make it yours", "Drag stops, check routes and budget, then share it or add it to your calendar."],
            ].map(([n, title, body]) => (
              <div key={n} className="rounded-2xl border border-line bg-white/60 p-5">
                <span className="grid size-7 place-items-center rounded-full bg-pine text-[12px] font-bold text-paper">{n}</span>
                <h2 className="mt-3 text-[15px] font-semibold text-ink">{title}</h2>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">{body}</p>
              </div>
            ))}
          </section>

          <p className="mt-10 text-[13px] text-muted">
            <Link href="/trips" className="inline-flex items-center gap-1 font-semibold text-forest hover:text-pine">
              My Trips <ArrowRight className="size-3.5" />
            </Link>
          </p>
        </div>
      </div>
    </>
  );
}
