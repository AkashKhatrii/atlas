import type { Place } from "@/types/domain";

type Relations = Partial<Pick<Place, "partOf" | "complex" | "combinedWith" | "sameAs" | "timedEntry" | "components">>;

/**
 * How catalogue attractions relate to each other, merged onto places at build time.
 * Entry rules record what a ticket covers, not prices. Reviewed 2026-12 against the sites' official pages
 * (museivaticani.va, colosseo.it, opapisa.it, duomo.firenze.it, palazzoducale.visitmuve.it, basilicasanmarco.it).
 */
export const PLACE_RELATIONS: Record<string, Relations> = {
  // ── Rome / Vatican ──
  "vatican-museums": {
    timedEntry: true,
    combinedWith: ["st-peters-basilica"],
    components: [
      { name: "Sistine Chapel", slug: "sistine-chapel", entry: "included", note: "The museum route ends in the chapel." },
      { name: "Raphael Rooms", entry: "included" },
    ],
  },
  "sistine-chapel": { partOf: "vatican-museums" },
  "st-peters-basilica": {
    combinedWith: ["vatican-museums"],
    components: [
      { name: "Basilica", entry: "free", note: "Security queue; shoulders and knees covered." },
      { name: "Dome climb", entry: "separate" },
    ],
  },
  colosseum: {
    timedEntry: true,
    combinedWith: ["roman-forum"],
    components: [
      { name: "Colosseum", entry: "included", timedEntry: true },
      { name: "Roman Forum", slug: "roman-forum", entry: "included", note: "The standard ticket covers the Colosseum, Roman Forum and Palatine Hill." },
      { name: "Palatine Hill", entry: "included" },
    ],
  },
  "roman-forum": { combinedWith: ["colosseum"] },
  // ── Florence ──
  "florence-cathedral": {
    complex: "florence-duomo",
    components: [
      { name: "Cathedral (Santa Maria del Fiore)", entry: "free", note: "Free entry; queues can be long." },
      { name: "Brunelleschi's Dome", entry: "separate", timedEntry: true, note: "Climb needs a pass with a booked time slot." },
      { name: "Giotto's Bell Tower", entry: "separate" },
      { name: "Baptistery of San Giovanni", entry: "separate" },
      { name: "Opera del Duomo Museum", entry: "separate" },
    ],
  },
  uffizi: { timedEntry: true },
  "galleria-dell-accademia": { timedEntry: true },
  // ── Pisa ──
  "piazza-dei-miracoli": {
    complex: "piazza-dei-miracoli",
    components: [
      { name: "Leaning Tower", slug: "leaning-tower-of-pisa", entry: "separate", timedEntry: true },
      { name: "Cathedral", entry: "free", timedEntry: true, note: "Free with a timed entry coupon from the ticket office." },
      { name: "Baptistery", entry: "separate" },
      { name: "Camposanto", entry: "separate" },
    ],
  },
  "leaning-tower-of-pisa": { complex: "piazza-dei-miracoli", timedEntry: true },
  // ── Venice ──
  "piazza-san-marco": { complex: "san-marco" },
  "st-marks-basilica": { complex: "san-marco" },
  "doges-palace": { complex: "san-marco", timedEntry: true },
  "st-marks-campanile": { complex: "san-marco" },
  "bridge-of-sighs": { partOf: "doges-palace" },
  // ── Dubai ──
  "burj-khalifa": { complex: "downtown-dubai", timedEntry: true },
  "dubai-mall": { complex: "downtown-dubai" },
  "dubai-fountain": { complex: "downtown-dubai" },
  "dubai-aquarium": { complex: "downtown-dubai" },
  "al-fahidi": { complex: "al-fahidi" },
  "dubai-museum": { complex: "al-fahidi" },
  // ── Switzerland ──
  jungfraujoch: { timedEntry: true },
  // Peaks seen rather than visited: the classic way to experience them is the excursion they face.
  matterhorn: { partOf: "gornergrat" },
  eiger: { partOf: "jungfraujoch" },
  "chapel-bridge": { combinedWith: ["lion-monument"] },
  "lion-monument": { combinedWith: ["chapel-bridge"] },
  // ── Vietnam ──
  "golden-bridge-vietnam": { partOf: "ba-na-hills" },
  "notre-dame-cathedral-saigon": { combinedWith: ["saigon-central-post-office"] },
  "saigon-central-post-office": { combinedWith: ["notre-dame-cathedral-saigon"] },
};
