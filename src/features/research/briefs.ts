import type { DestinationBrief, ResearchSource } from "./types";

const RETRIEVED = "2026-12-20";

const source = (
  url: string,
  title: string,
  kind: ResearchSource["kind"],
  confidence: ResearchSource["confidence"] = "high",
): ResearchSource => ({ url, title, kind, retrievedAt: RETRIEVED, confidence });

const VISIT_DUBAI = source(
  "https://www.visitdubai.com/en/things-to-do/itineraries/a-first-timers-guide-to-dubai",
  "A First-Timer's Guide to Dubai",
  "official-tourism",
);
const VISIT_DUBAI_TIPS = source(
  "https://www.visitdubai.com/en/articles/top-tips-for-your-first-visit-in-dubai",
  "Top tips for your first visit to Dubai",
  "official-tourism",
);
const VISIT_DUBAI_HOME = source("https://www.visitdubai.com/en/", "Visit Dubai", "official-tourism");
const AT_THE_TOP = source("https://ticket.atthetop.ae/tickets/", "At the Top tickets", "official-attraction");
const MUSEUM_FUTURE = source("https://museumofthefuture.ae/en/get-help", "Museum of the Future FAQs", "official-attraction");
const LOUVRE = source("https://www.louvreabudhabi.ae/en/visit-us", "Louvre Abu Dhabi visit information", "official-attraction");
const WIKI_DUBAI_ATTRACTIONS = source(
  "https://en.wikipedia.org/wiki/Tourist_attractions_in_Dubai",
  "Tourist attractions in Dubai",
  "publication",
  "medium",
);

export const RESEARCH_BRIEFS: DestinationBrief[] = [
  {
    countryCode: "AE",
    destinationSlug: "dubai",
    retrievedAt: RETRIEVED,
    firstVisitClusters: ["Downtown Dubai", "Palm Jumeirah", "Dubai Marina and JBR", "Old Dubai and the Creek", "Desert"],
    recommendedSlugs: [
      "burj-khalifa",
      "dubai-fountain",
      "dubai-mall",
      "palm-jumeirah",
      "dubai-marina",
      "jumeirah-beach-residence",
      "dubai-creek",
      "al-fahidi",
      "dubai-gold-souk",
      "dubai-spice-souk",
      "jumeirah-beach",
      "burj-al-arab",
      "dubai-desert-conservation-reserve",
    ],
    optionalSlugs: [
      "atlantis-the-palm",
      "dubai-aquarium",
      "dubai-frame",
      "dubai-miracle-garden",
      "global-village",
      "museum-of-the-future",
      "louvre-abu-dhabi",
      "qasr-al-watan",
      "yas-island",
    ],
    skipUnlessInterested: ["sheikh-zayed-grand-mosque", "jumeirah-mosque", "ferrari-world", "ski-dubai", "ras-al-khaimah"],
    commonlyCombined: [
      ["burj-khalifa", "dubai-mall", "dubai-fountain"],
      ["dubai-creek", "al-fahidi", "dubai-gold-souk", "dubai-spice-souk"],
      ["palm-jumeirah", "atlantis-the-palm"],
      ["dubai-marina", "jumeirah-beach-residence"],
    ],
    diningAreas: [
      {
        name: "Dubai Marina and JBR waterfront",
        note: "A practical area for an evening meal with marina or sea views. Individual restaurant availability and prices are not stored.",
        sources: [VISIT_DUBAI_HOME, VISIT_DUBAI_TIPS],
        nearSlugs: ["dubai-marina", "jumeirah-beach-residence", "palm-jumeirah", "atlantis-the-palm", "jumeirah-beach"],
      },
      {
        name: "Downtown Dubai",
        note: "Useful after Burj Khalifa or the fountain, especially if you want a skyline setting. Check current restaurant listings rather than relying on a stored name.",
        sources: [VISIT_DUBAI],
        nearSlugs: ["burj-khalifa", "dubai-mall", "dubai-fountain", "dubai-opera", "dubai-aquarium", "dubai-frame", "museum-of-the-future"],
      },
      {
        name: "Old Dubai around the Creek",
        note: "Better for casual local meals after the souks than for a formal view dinner.",
        sources: [VISIT_DUBAI],
        nearSlugs: ["dubai-creek", "al-fahidi", "dubai-museum", "al-shindagha", "dubai-spice-souk", "dubai-gold-souk"],
      },
    ],
    findings: [
      {
        claim:
          "Visit Dubai's first-timer guidance treats Dubai as a city of distinct areas rather than a checklist of every attraction: Downtown, older Creek districts, the Palm and a desert experience are recurring first-visit themes.",
        kind: "itinerary",
        slugs: ["burj-khalifa", "dubai-creek", "palm-jumeirah", "dubai-desert-conservation-reserve"],
        sources: [VISIT_DUBAI, VISIT_DUBAI_TIPS],
      },
      {
        claim: "Burj Khalifa, the Dubai Fountain and Dubai Mall sit together in Downtown and are commonly visited as one cluster.",
        kind: "editorial",
        slugs: ["burj-khalifa", "dubai-fountain", "dubai-mall"],
        sources: [VISIT_DUBAI, AT_THE_TOP, WIKI_DUBAI_ATTRACTIONS],
      },
      {
        claim:
          "The official At the Top booking site listed the Silver observation-deck ticket at AED 189 when checked. Timed entry is required. This is an official price, not a review average.",
        kind: "practical",
        slugs: ["burj-khalifa"],
        sources: [AT_THE_TOP],
      },
      {
        claim:
          "The Museum of the Future closed to visitors at the start of September 2026 and the official site says it is due to reopen in the first quarter of 2027, with tickets released closer to reopening. Do not schedule a visit before a confirmed reopening, and do not invent a 2027 ticket price.",
        kind: "seasonal",
        slugs: ["museum-of-the-future"],
        sources: [MUSEUM_FUTURE],
      },
      {
        claim:
          "Palm Jumeirah, Dubai Marina and JBR are separate from Downtown and are usually given their own half-day or evening rather than squeezed into the Burj Khalifa visit.",
        kind: "itinerary",
        slugs: ["palm-jumeirah", "dubai-marina", "jumeirah-beach-residence"],
        sources: [VISIT_DUBAI, WIKI_DUBAI_ATTRACTIONS],
      },
      {
        claim:
          "Old Dubai is a different experience from the glass towers: Creek crossings, Al Fahidi lanes, and the Gold and Spice Souks. These combine well on one slower day.",
        kind: "editorial",
        slugs: ["dubai-creek", "al-fahidi", "dubai-gold-souk", "dubai-spice-souk"],
        sources: [VISIT_DUBAI, WIKI_DUBAI_ATTRACTIONS],
      },
      {
        claim:
          "Abu Dhabi is a separate city about a day-trip away. Louvre Abu Dhabi, Qasr Al Watan and Yas Island are reasons to go; a first six-day Dubai trip does not automatically need three nights there.",
        kind: "itinerary",
        slugs: ["louvre-abu-dhabi", "qasr-al-watan", "yas-island", "abu-dhabi"],
        sources: [LOUVRE, VISIT_DUBAI_HOME],
      },
      {
        claim: "Louvre Abu Dhabi lists an adult ticket of AED 70 including VAT on its official visit pages.",
        kind: "practical",
        slugs: ["louvre-abu-dhabi"],
        sources: [LOUVRE],
      },
      {
        claim:
          "Miracle Garden and Global Village are seasonal. They are worth considering in the cooler months and should not be treated as year-round defaults.",
        kind: "seasonal",
        slugs: ["dubai-miracle-garden", "global-village"],
        sources: [VISIT_DUBAI_HOME],
      },
      {
        claim:
          "Sheikh Zayed Grand Mosque is a major Abu Dhabi sight, but it is a religious attraction and should be omitted when the traveller excludes religious places.",
        kind: "value",
        slugs: ["sheikh-zayed-grand-mosque"],
        sources: [LOUVRE],
      },
    ],
    sources: [VISIT_DUBAI, VISIT_DUBAI_TIPS, VISIT_DUBAI_HOME, AT_THE_TOP, MUSEUM_FUTURE, LOUVRE, WIKI_DUBAI_ATTRACTIONS],
  },
  {
    countryCode: "CH",
    retrievedAt: RETRIEVED,
    firstVisitClusters: ["Zurich", "Lucerne", "Jungfrau region", "Zermatt"],
    recommendedSlugs: ["zurich", "lucerne", "grindelwald", "jungfraujoch", "zermatt", "gornergrat"],
    optionalSlugs: ["mount-pilatus", "lauterbrunnen"],
    skipUnlessInterested: ["matterhorn"],
    commonlyCombined: [
      ["lucerne", "mount-pilatus"],
      ["grindelwald", "jungfraujoch"],
    ],
    diningAreas: [],
    findings: [
      {
        claim: "A first Swiss week usually works better with a few overnight bases than with a new town every night.",
        kind: "itinerary",
        sources: [source("https://www.myswitzerland.com/en-ch/", "Switzerland Tourism", "official-tourism")],
      },
    ],
    sources: [source("https://www.myswitzerland.com/en-ch/", "Switzerland Tourism", "official-tourism")],
  },
  {
    countryCode: "IT",
    retrievedAt: RETRIEVED,
    firstVisitClusters: ["Rome", "Florence", "Venice"],
    recommendedSlugs: ["rome", "florence", "venice"],
    optionalSlugs: [],
    skipUnlessInterested: [],
    commonlyCombined: [],
    diningAreas: [],
    findings: [
      {
        claim: "A first Italian week is usually built around a small number of cities rather than a new overnight stop every day.",
        kind: "itinerary",
        sources: [source("https://www.italia.it/en", "Italia.it", "official-tourism")],
      },
    ],
    sources: [source("https://www.italia.it/en", "Italia.it", "official-tourism")],
  },
  {
    countryCode: "TH",
    retrievedAt: RETRIEVED,
    firstVisitClusters: ["Bangkok", "Islands or beaches", "Northern culture"],
    recommendedSlugs: ["bangkok"],
    optionalSlugs: [],
    skipUnlessInterested: [],
    commonlyCombined: [],
    diningAreas: [],
    findings: [
      {
        claim: "A first Thailand trip that asks for beaches and culture usually needs both a city or cultural base and a coastal stay, with travel time between them.",
        kind: "itinerary",
        sources: [source("https://www.tourismthailand.org/", "Tourism Authority of Thailand", "official-tourism")],
      },
    ],
    sources: [source("https://www.tourismthailand.org/", "Tourism Authority of Thailand", "official-tourism")],
  },
];
