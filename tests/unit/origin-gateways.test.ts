import { describe, expect, it } from "vitest";
import { listCountries, listPlaces } from "@/features/destinations/catalog";
import { buildTripProfile } from "@/features/ai/planner/profile";
import { validateProposedItinerary } from "@/features/ai/planner/validate";
import { loadFlightRoutes } from "@/features/planning/flight-routes";
import { planTrip } from "@/features/planning/engine";
import { interpretRequest } from "@/features/planning/interpret";
import { chooseGateways, matchOrigin } from "@/features/planning/origin-gateways";
import { draftRequestSchema } from "@/lib/validation/api";
import { flightFixture } from "./origin-gateways.fixture";

const places = listPlaces();
const swiss = { countries: ["CH"], places, data: flightFixture };
const countryNames = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));

describe("origin gateways", () => {
  it("uses Zurich both ways from Mumbai when Zurich is the listed nonstop", () => {
    const choice = chooseGateways({ ...swiss, originPlace: "Mumbai" });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.departure?.slug).toBe("zurich");
    expect(choice.assumptions.join(" ")).toMatch(/Mumbai and Zurich/);
    expect(choice.assumptions.join(" ")).toMatch(/2026-12-24/);
  });

  it("matches Delhi to New Delhi and India to any Indian airport", () => {
    expect(chooseGateways({ ...swiss, originPlace: "Delhi" }).arrival?.slug).toBe("zurich");
    const india = chooseGateways({ ...swiss, originPlace: "India" });
    expect(india.departure?.slug).toBe("zurich");
    expect(india.assumptions.join(" ")).toMatch(/Mumbai|Delhi|Bengaluru/);
  });

  it("uses two cities when no single city has a listed nonstop both ways", () => {
    const choice = chooseGateways({ ...swiss, originPlace: "AAA" });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.departure?.slug).toBe("geneva");
  });

  it("falls back to destination gateways when no nonstop is listed", () => {
    const choice = chooseGateways({
      ...swiss,
      originPlace: "Mumbai",
      data: { ...flightFixture, routes: [] },
    });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.departure?.slug).toBe("zurich");
    expect(choice.assumptions.join(" ")).toMatch(/connection may be needed/);
  });

  it("keeps a typed arrival city", () => {
    const choice = chooseGateways({ ...swiss, originPlace: "Mumbai", arrivalPlace: "geneva" });
    expect(choice.arrival?.slug).toBe("geneva");
    expect(choice.departure?.slug).toBe("zurich");
    const assumptions = choice.assumptions.join(" ");
    expect(assumptions).not.toMatch(/connection may be needed/);
    expect(assumptions).not.toMatch(/no listed nonstop/i);
    expect(assumptions).toMatch(/typed/i);
    expect(assumptions).toMatch(/kept/i);
    expect(assumptions).toMatch(/Geneva/);
    expect(assumptions).toMatch(/Zurich/);
    expect(assumptions).toMatch(/Mumbai/);
  });

  it("keeps a typed local name", () => {
    const geneva = chooseGateways({ ...swiss, originPlace: "Mumbai", arrivalPlace: "Genève" });
    expect(geneva.arrival?.slug).toBe("geneva");
    const zurich = chooseGateways({ ...swiss, originPlace: "AAA", departurePlace: "Zürich" });
    expect(zurich.departure?.slug).toBe("zurich");
  });

  it("chooses destination gateways when travelling from is blank", () => {
    const choice = chooseGateways({ ...swiss, originPlace: null });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.assumptions.join(" ")).toMatch(/direct flights were not checked/);
  });

  it("reports an unmatched origin and claims no direct flight", () => {
    const choice = chooseGateways({ ...swiss, originPlace: "Atlantis" });
    expect(choice.assumptions.join(" ")).toMatch(/could not be placed/);
    expect(choice.assumptions.join(" ")).not.toMatch(/listed nonstop/);
  });

  it("matches Sao Paulo to São Paulo and keeps Geneve as Genève", () => {
    const data = {
      ...flightFixture,
      airports: [...flightFixture.airports, { iata: "GRU", city: "São Paulo", countryCode: "BR" }],
      routes: [...flightFixture.routes, "GRU>ZRH", "ZRH>GRU"],
    };
    const saoPaulo = chooseGateways({ ...swiss, originPlace: "Sao Paulo", data });
    expect(saoPaulo.arrival?.slug).toBe("zurich");
    expect(saoPaulo.departure?.slug).toBe("zurich");
    expect(saoPaulo.assumptions.join(" ")).toMatch(/São Paulo and Zurich/);
    const geneve = chooseGateways({ ...swiss, originPlace: "Mumbai", arrivalPlace: "Geneve" });
    expect(geneve.arrival?.slug).toBe("geneva");
  });

  it("uses a one-way listed inbound and does not deny that nonstop", () => {
    const choice = chooseGateways({
      ...swiss,
      originPlace: "Mumbai",
      data: { ...flightFixture, routes: ["BOM>GVA"] },
    });
    expect(choice.arrival?.slug).toBe("geneva");
    expect(choice.departure?.slug).toBe("zurich");
    const assumptions = choice.assumptions.join(" ");
    expect(assumptions).toMatch(/listed nonstop/i);
    expect(assumptions).toMatch(/Mumbai/);
    expect(assumptions).toMatch(/Geneva/);
    expect(assumptions).toMatch(/no listed nonstop/i);
    expect(assumptions).toMatch(/connection may be needed/);
    expect(assumptions).not.toMatch(/no listed nonstop flight was found/i);
    expect(assumptions).toMatch(/2026-12-24/);
    expect(assumptions).toMatch(/WhatFliesWhere/);
  });

  it("says the typed city was kept when a both-ways city still exists", () => {
    const choice = chooseGateways({
      ...swiss,
      originPlace: "Mumbai",
      arrivalPlace: "geneva",
      data: { ...flightFixture, routes: [...flightFixture.routes, "BOM>GVA"] },
    });
    expect(choice.arrival?.slug).toBe("geneva");
    expect(choice.departure?.slug).toBe("zurich");
    const assumptions = choice.assumptions.join(" ");
    expect(assumptions).not.toMatch(/No single city had a listed nonstop both ways/);
    expect(assumptions).toMatch(/typed/i);
    expect(assumptions).toMatch(/kept/i);
    expect(assumptions).toMatch(/Geneva/);
    expect(assumptions).toMatch(/Zurich/);
    expect(assumptions).toMatch(/Mumbai/);
    expect(assumptions).toMatch(/2026-12-24/);
    expect(assumptions).toMatch(/WhatFliesWhere/);
  });

  it("names a listed inbound when typed Geneva arrival has no listed direction of its own", () => {
    const choice = chooseGateways({
      ...swiss,
      originPlace: "Mumbai",
      arrivalPlace: "geneva",
      data: { ...flightFixture, routes: ["BOM>ZRH"] },
    });
    expect(choice.arrival?.slug).toBe("geneva");
    expect(choice.departure?.slug).toBe("zurich");
    const assumptions = choice.assumptions.join(" ");
    expect(assumptions).not.toMatch(/no listed nonstop flight was found/i);
    expect(assumptions).toMatch(/listed nonstop/i);
    expect(assumptions).toMatch(/Mumbai/);
    expect(assumptions).toMatch(/Zurich/);
    expect(assumptions).toMatch(/Geneva/);
    expect(assumptions).toMatch(/no listed nonstop/i);
    expect(assumptions).toMatch(/connection may be needed/);
    expect(assumptions).toMatch(/2026-12-24/);
    expect(assumptions).toMatch(/WhatFliesWhere/);
  });

  it("names a listed outbound when typed Geneva departure has no listed direction of its own", () => {
    const choice = chooseGateways({
      ...swiss,
      originPlace: "Mumbai",
      departurePlace: "geneva",
      data: { ...flightFixture, routes: ["ZRH>BOM"] },
    });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.departure?.slug).toBe("geneva");
    const assumptions = choice.assumptions.join(" ");
    expect(assumptions).not.toMatch(/no listed nonstop flight was found/i);
    expect(assumptions).toMatch(/listed nonstop/i);
    expect(assumptions).toMatch(/Mumbai/);
    expect(assumptions).toMatch(/Zurich/);
    expect(assumptions).toMatch(/Geneva/);
    expect(assumptions).toMatch(/no listed nonstop/i);
    expect(assumptions).toMatch(/connection may be needed/);
    expect(assumptions).toMatch(/2026-12-24/);
    expect(assumptions).toMatch(/WhatFliesWhere/);
  });

  it("names a listed Geneva inbound when typed Zurich keeps both ways", () => {
    const choice = chooseGateways({
      ...swiss,
      originPlace: "Mumbai",
      arrivalPlace: "zurich",
      data: { ...flightFixture, routes: ["BOM>GVA"] },
    });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.departure?.slug).toBe("zurich");
    const assumptions = choice.assumptions.join(" ");
    expect(assumptions).not.toMatch(/no listed nonstop flight was found/i);
    expect(assumptions).toMatch(/listed nonstop/i);
    expect(assumptions).toMatch(/Mumbai/);
    expect(assumptions).toMatch(/Geneva/);
    expect(assumptions).toMatch(/Zurich/);
    expect(assumptions).toMatch(/no listed nonstop/i);
    expect(assumptions).toMatch(/connection may be needed/);
    expect(assumptions).toMatch(/2026-12-24/);
    expect(assumptions).toMatch(/WhatFliesWhere/);
  });

  it("says the missing departure direction when Zurich is used both ways with only an inbound", () => {
    const choice = chooseGateways({
      ...swiss,
      originPlace: "Mumbai",
      data: { ...flightFixture, routes: ["BOM>ZRH"] },
    });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.departure?.slug).toBe("zurich");
    const assumptions = choice.assumptions.join(" ");
    expect(assumptions).toMatch(/listed nonstop/i);
    expect(assumptions).toMatch(/Mumbai/);
    expect(assumptions).toMatch(/Zurich/);
    expect(assumptions).not.toMatch(/the other end/i);
    expect(assumptions).not.toMatch(/Zurich has no listed nonstop(?! for)/i);
    expect(assumptions).toMatch(/from Zurich to Mumbai|no listed nonstop for departure|outbound/i);
    expect(assumptions).toMatch(/connection may be needed/);
    expect(assumptions).not.toMatch(/no listed nonstop flight was found/i);
    expect(assumptions).toMatch(/2026-12-24/);
    expect(assumptions).toMatch(/WhatFliesWhere/);
  });

  it("does not deny Zurich's listed inbound when typed Geneva arrival leaves from Zurich", () => {
    const choice = chooseGateways({
      ...swiss,
      originPlace: "Mumbai",
      arrivalPlace: "geneva",
      data: { ...flightFixture, routes: ["BOM>GVA", "BOM>ZRH"] },
    });
    expect(choice.arrival?.slug).toBe("geneva");
    expect(choice.departure?.slug).toBe("zurich");
    const assumptions = choice.assumptions.join(" ");
    expect(assumptions).toMatch(/typed/i);
    expect(assumptions).toMatch(/kept/i);
    expect(assumptions).toMatch(/Geneva/);
    expect(assumptions).toMatch(/from Mumbai to Geneva/);
    expect(assumptions).toMatch(/from Mumbai to Zurich/);
    expect(assumptions).not.toMatch(/the other end has no listed nonstop/i);
    expect(assumptions).not.toMatch(/Zurich has no listed nonstop(?! for)/i);
    expect(assumptions).toMatch(/from Zurich to Mumbai|no listed nonstop for departure|outbound/i);
    expect(assumptions).toMatch(/connection may be needed/);
    expect(assumptions).not.toMatch(/no listed nonstop flight was found/i);
    expect(assumptions).toMatch(/2026-12-24/);
    expect(assumptions).toMatch(/WhatFliesWhere/);
  });

  it("gives Standard Planning the chosen Swiss ends before the route", () => {
    const request = interpretRequest(
      {
        countries: ["CH"],
        days: 8,
        startDate: "2027-06-14",
        travelers: 2,
        mode: "transit",
        pace: "balanced",
        interests: [],
        originPlace: "Mumbai",
      },
      places,
    );
    expect(request.arrival?.slug).toBe("zurich");
    expect(request.departure?.slug).toBe("zurich");
  });

  it("gives Plan with AI the same chosen ends", async () => {
    const { profile } = await buildTripProfile(
      {
        countries: ["CH"],
        days: 8,
        startDate: "2027-06-14",
        travelers: 2,
        mode: "transit",
        pace: "balanced",
        interests: [],
        originPlace: "Mumbai",
      },
      places,
    );
    expect(profile.request.arrival?.slug).toBe("zurich");
    expect(profile.request.departure?.slug).toBe("zurich");
  });

  it("accepts a travelling-from city or country", () => {
    const parsed = draftRequestSchema.parse({
      countries: ["CH"],
      days: 8,
      startDate: null,
      travelers: 2,
      mode: "transit",
      pace: "balanced",
      interests: [],
      originPlace: "Mumbai",
    });
    expect(parsed.originPlace).toBe("Mumbai");
  });

  it("counts a Paris nonstop at CDG even though the town airport match is ORY", () => {
    const data = {
      ...flightFixture,
      airports: [
        ...flightFixture.airports,
        { iata: "CDG", city: "Paris (Roissy-en-France, Val-d'Oise)", countryCode: "FR" },
        { iata: "ORY", city: "Paris (Orly, Val-de-Marne)", countryCode: "FR" },
      ],
      routes: ["BOM>CDG", "CDG>BOM"],
    };
    const choice = chooseGateways({ originPlace: "Mumbai", countries: ["FR"], places, data });
    expect(choice.arrival?.slug).toBe("paris");
    expect(choice.departure?.slug).toBe("paris");
    expect(choice.assumptions.join(" ")).toMatch(/listed nonstop/i);
    expect(choice.assumptions.join(" ")).toMatch(/Paris/);
    expect(choice.assumptions.join(" ")).not.toMatch(/no listed nonstop flight was found/i);
  });

  it("does not treat Cologne as linked when the origin only lists a Düsseldorf nonstop", () => {
    const data = {
      ...flightFixture,
      airports: [
        ...flightFixture.airports,
        { iata: "DUS", city: "Düsseldorf", countryCode: "DE" },
        { iata: "CGN", city: "Cologne", countryCode: "DE" },
      ],
      routes: ["BOM>DUS", "DUS>BOM"],
    };
    const choice = chooseGateways({ originPlace: "Mumbai", countries: ["DE"], places, data });
    const assumptions = choice.assumptions.join(" ");
    expect(assumptions).not.toMatch(/listed nonstop flight runs between Mumbai and Cologne/i);
    expect(assumptions).not.toMatch(/from Mumbai to Cologne/);
    expect(assumptions).not.toMatch(/from Cologne to Mumbai/);
    expect(assumptions).toMatch(/no listed nonstop flight was found|connection may be needed/i);
  });

  it("chooses Italy by gateway score among towns linked through FCO or MXP, not Como by default", () => {
    const data = {
      ...flightFixture,
      airports: [
        ...flightFixture.airports,
        { iata: "FCO", city: "Rome", countryCode: "IT" },
        { iata: "CIA", city: "Rome", countryCode: "IT" },
        { iata: "MXP", city: "Ferno (VA)", countryCode: "IT" },
        { iata: "LIN", city: "Segrate (MI)", countryCode: "IT" },
      ],
      routes: ["DEL>FCO", "FCO>DEL", "DEL>MXP", "MXP>DEL"],
    };
    const choice = chooseGateways({ originPlace: "Delhi", countries: ["IT"], places, data });
    expect(choice.arrival?.slug).toBe("rome");
    expect(choice.departure?.slug).toBe("rome");
    expect(choice.arrival?.slug).not.toBe("como");
    expect(choice.assumptions.join(" ")).toMatch(/listed nonstop/i);
    expect(choice.assumptions.join(" ")).toMatch(/Rome/);
    expect(choice.assumptions.join(" ")).not.toMatch(/Como/);
  });

  it("re-chooses a blank departure after Standard Planning drops a country", () => {
    const result = planTrip(
      {
        countries: ["IT", "CH", "FR"],
        days: 3,
        startDate: "2027-06-14",
        travelers: 2,
        mode: "transit",
        pace: "balanced",
        interests: [],
      },
      places,
      countryNames,
    );
    expect(result.plan.request.countries).toEqual(["IT"]);
    expect(result.trip.arrivalSlug).toBe("rome");
    expect(result.trip.departureSlug).not.toBe("paris");
    expect(result.trip.departureSlug).toBe("rome");
    expect(result.assumptions.join(" ")).not.toMatch(/Paris/);
    expect(result.assumptions.join(" ")).toMatch(/Rome/);
    expect(result.trip.notes).not.toMatch(/leaves from Paris/);
  });

  it("keeps a typed departure city after Standard Planning drops that country", () => {
    const result = planTrip(
      {
        countries: ["IT", "CH", "FR"],
        days: 3,
        startDate: "2027-06-14",
        travelers: 2,
        mode: "transit",
        pace: "balanced",
        interests: [],
        departurePlace: "paris",
      },
      places,
      countryNames,
    );
    expect(result.trip.departureSlug).toBe("paris");
  });

  it("rebuilds gateway assumptions from the ends kept after a typed Paris arrival drops to Italy", () => {
    const result = planTrip(
      {
        countries: ["IT", "CH", "FR"],
        days: 3,
        startDate: "2027-06-14",
        travelers: 2,
        mode: "transit",
        pace: "balanced",
        interests: [],
        arrivalPlace: "paris",
      },
      places,
      countryNames,
    );
    expect(result.plan.request.countries).toEqual(["IT"]);
    expect(result.trip.arrivalSlug).toBe("paris");
    expect(result.trip.departureSlug).toBe("rome");
    const assumptions = result.assumptions.join(" ");
    expect(assumptions).toMatch(/leaves from Rome/);
    expect(assumptions).not.toMatch(/leaves from Paris/);
    expect(result.trip.notes).toMatch(/leaves from Rome/);
    expect(result.trip.notes).not.toMatch(/leaves from Paris/);
  });

  it("matches the country code IN before Algerian city words, and still matches Delhi to New Delhi", () => {
    const data = {
      ...flightFixture,
      airports: [
        ...flightFixture.airports,
        { iata: "IAM", city: "In Aménas", countryCode: "DZ" },
        { iata: "INF", city: "In Guezzam", countryCode: "DZ" },
        { iata: "INZ", city: "In Salah", countryCode: "DZ" },
      ],
    };
    expect(matchOrigin("IN", data).every((airport) => airport.countryCode === "IN")).toBe(true);
    expect(matchOrigin("IN", data).map((airport) => airport.iata).sort()).toEqual(["BLR", "BOM", "DEL"]);
    const india = chooseGateways({ ...swiss, originPlace: "IN", data });
    expect(india.arrival?.slug).toBe("zurich");
    expect(india.departure?.slug).toBe("zurich");
    expect(india.assumptions.join(" ")).toMatch(/listed nonstop/i);
    expect(india.assumptions.join(" ")).not.toMatch(/no listed nonstop flight was found/i);
    expect(chooseGateways({ ...swiss, originPlace: "Delhi", data }).arrival?.slug).toBe("zurich");
  });

  it("matches Goa to GOI and GOX and still treats BOM as an airport code", () => {
    const data = loadFlightRoutes();
    expect(matchOrigin("Goa", data).map((airport) => airport.iata).sort()).toEqual(["GOI", "GOX"]);
    expect(matchOrigin("Goa", data).some((airport) => airport.iata === "GOA")).toBe(false);
    expect(matchOrigin("BOM", data).map((airport) => airport.iata)).toEqual(["BOM"]);
  });

  it("matches DEL and SHA as airport codes on the local route list", () => {
    const data = loadFlightRoutes();
    expect(matchOrigin("DEL", data).map((airport) => airport.iata)).toEqual(["DEL"]);
    expect(matchOrigin("DEL", data).some((airport) => /del/i.test(airport.city) && airport.iata !== "DEL")).toBe(false);
    expect(matchOrigin("SHA", data).map((airport) => airport.iata)).toEqual(["SHA"]);
    expect(matchOrigin("SHA", data).some((airport) => airport.iata === "SQJ")).toBe(false);
    expect(matchOrigin("BOM", data).map((airport) => airport.iata)).toEqual(["BOM"]);
    expect(matchOrigin("Goa", data).map((airport) => airport.iata).sort()).toEqual(["GOI", "GOX"]);
  });

  it("names the listed Delhi-Zurich nonstop for a Switzerland trip from DEL", () => {
    const data = loadFlightRoutes();
    const choice = chooseGateways({ originPlace: "DEL", countries: ["CH"], places, data });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.departure?.slug).toBe("zurich");
    const assumptions = choice.assumptions.join(" ");
    expect(assumptions).toMatch(/listed nonstop/i);
    expect(assumptions).toMatch(/Delhi/);
    expect(assumptions).toMatch(/Zurich/);
    expect(assumptions).not.toMatch(/no listed nonstop flight was found/i);
    expect(assumptions).toMatch(/https:\/\/whatflieswhere\.com\/data\/routes/);
  });

  it("keeps chosen-end assumptions, including the WhatFliesWhere credit, on a saved AI trip", async () => {
    const { profile } = await buildTripProfile(
      {
        countries: ["CH"],
        days: 2,
        startDate: "2027-06-14",
        travelers: 2,
        mode: "transit",
        pace: "balanced",
        interests: [],
        originPlace: "Mumbai",
      },
      places,
    );
    const validated = validateProposedItinerary({
      proposedDays: [
        { dayIndex: 0, baseSlug: "zurich", staySlug: "zurich", summary: "Arrival", stops: [{ slug: "zurich", why: "Old town" }] },
        { dayIndex: 1, baseSlug: "zurich", staySlug: null, summary: "Departure", stops: [{ slug: "lucerne", why: "Lake" }] },
      ],
      route: {
        bases: [{ baseSlug: "zurich", nights: 1, regionName: "Zurich", why: "Central base" }],
        excluded: [],
        routeRationale: "One base in Zurich keeps travel light.",
        challenges: [],
      },
      profile,
      places,
      countryNames,
    });
    expect(validated.trip.notes).toMatch(/One base in Zurich keeps travel light/);
    expect(validated.trip.notes).toMatch(/WhatFliesWhere/);
    expect(validated.trip.notes).toMatch(/https:\/\/whatflieswhere\.com\/data\/routes/);
    expect(validated.trip.notes).toMatch(/Zurich/);
    expect(profile.request.assumptions.join(" ")).toMatch(/WhatFliesWhere/);
    expect(profile.request.assumptions.join(" ")).toMatch(/https:\/\/whatflieswhere\.com\/data\/routes/);
  });
});