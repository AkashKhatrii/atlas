# Origin-based arrival and departure cities

## Goal

When the traveller leaves the arrival city or the departure city blank, ATLAS chooses those cities itself. The choice uses where the traveller is coming from, and whether a nonstop flight is listed between that origin and a destination airport.

Standard Planning and Plan with AI use the same choice. A city the traveller typed is kept.

## What the traveller enters

The When step adds an optional **Travelling from** field. A city, a country, or an airport code is enough, for example Mumbai, India, or BOM.

Arrival city and departure city stay optional.

## Route data

ATLAS imports two public files from WhatFliesWhere, under CC BY 4.0:

- Airport data: IATA code, city, and country for airports with nonstop flights.
- Flight routes: nonstop airport pairs, each direction as its own row, with the date the list is for.

The import stores a local copy. Planning reads that copy. The plan credits WhatFliesWhere and links to the route list.

A listed route means a nonstop flight was on sale when the list was checked. It does not mean a seat exists on the traveller's dates. ATLAS does not invent fares, airlines, or flight times.

Destination towns still use ATLAS's existing airport match: the airport a traveller would use for that town. A listed nonstop to that airport counts for the town. Zurich counts when the listed airport is ZRH. Geneva counts when the listed airport is GVA.

## Reading the origin

ATLAS matches the travelling-from text in this order:

1. An airport code, such as BOM.
2. A city name, such as Mumbai or Delhi. A city matches when the airport's city is that name, or the name is a whole word in that city, so Delhi matches New Delhi. Every matching airport counts.
3. A country name or country code, such as India or IN. Every airport in that country counts.

If the text matches none of these, ATLAS says the origin could not be placed and chooses the trip ends without a direct-flight claim.

A country origin counts as a listed nonstop when any airport in that country has the route. The plan names the origin airports that have the route, for example Mumbai, Delhi, or Bengaluru.

## Choosing the cities

The choice runs before the route is designed, so both planners build the trip around the chosen ends.

If the traveller typed both cities, ATLAS keeps them.

Candidate towns are gateway towns in the selected countries.

If one city was typed, ATLAS keeps it. For the blank end, ATLAS uses that same city when its airport has the needed listed nonstop: inbound for a blank arrival, outbound for a blank departure. Otherwise ATLAS chooses the blank end with the rules below.

If both cities are blank:

1. Prefer one city for both arrival and departure when that city's airport has a listed nonstop from the origin and a listed nonstop back to the origin.
2. If no single city has both directions, choose an arrival city with a listed nonstop from the origin and a departure city with a listed nonstop back to the origin.
3. If no listed nonstop exists, or the origin is blank or unmatched, choose gateway towns from the destination airports. Arrival uses the gateway of the first selected country with the highest gateway score. Departure uses the gateway of the last selected country with the highest gateway score. If those are the same town, both ends use it.

When several cities satisfy the same rule, ATLAS picks the one with the higher gateway score, then the earlier slug. Gateway score is the existing ATLAS score: popularity, city, transit stop, and editorial priority.

## What the plan records

The saved trip keeps the chosen arrival and departure towns. The assumptions say why those towns were chosen.

Examples:

- Travelling from was not given, so direct flights were not checked. The plan arrives in Zurich and leaves from Zurich.
- A listed nonstop flight runs between Mumbai and Zurich in both directions, so the plan arrives in Zurich and leaves from Zurich.
- No single city had a listed nonstop both ways. The plan arrives in Zurich and leaves from Geneva.
- No listed nonstop flight was found from the origin to a Swiss airport, so the plan uses Zurich for arrival and departure and a connection may be needed.

The assumptions name the route-list date. They do not claim a flight on the travel dates.

## Current behaviour this replaces

Standard Planning currently fills a blank arrival city with the first country's strongest gateway before the route is chosen, and it leaves a blank departure city unset.

Plan with AI currently leaves both ends open when neither city is given, then after the route it takes the airport nearest the first and last overnight bases. That can send the traveller out of a city with no listed nonstop home.

Both paths use the choice above instead.

## Out of scope

- Live seat availability, fares, airlines, and flight times.
- Changing a city the traveller typed.
- Adding a flight price to the budget.

## Tests

Tests use a fixed route list and do not call the network.

- A blank arrival and departure from Mumbai chooses Zurich for both ends of a Switzerland trip when the list has Mumbai–Zurich nonstops both ways and no Mumbai–Geneva nonstop.
- A country origin, India, uses the same rule when any Indian airport has the Zurich nonstop both ways.
- When no single city has a listed nonstop both ways, ATLAS chooses one arrival city and a different departure city that each have the needed direction.
- When no listed nonstop exists, ATLAS chooses destination gateways and says a connection may be needed.
- A typed arrival city is kept.
- A blank origin still chooses destination gateways and says direct flights were not checked.
- An unmatched origin is reported and does not claim a direct flight.
- Standard Planning and Plan with AI both receive the chosen cities before the route is built.
