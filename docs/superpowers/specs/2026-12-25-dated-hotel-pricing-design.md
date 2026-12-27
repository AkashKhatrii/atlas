# Dated hotel pricing

## Goal

Hotel nights use a dated price when ATLAS can get one. The itinerary still only names the overnight city. The calculator stays deterministic.

## Price order

For each night, use the first available source:

1. A nightly room price the traveller entered.
2. A live Amadeus quote for that city, check-in date, stay length, occupancy and hotel tier.
3. The existing city or catalogue reference rate, labelled as not date-specific.

A missing live quote never becomes zero. The reference rate remains, and the budget says the hotel price is not date-specific.

## Dates

`trip.startDate` sets the check-in date of night 1. Consecutive nights in the same city are one stay. An undated trip does not request a live quote.

## Amadeus

Amadeus Self-Service was decommissioned on 17 July 2026. Live lookup runs only when Enterprise credentials are configured: `AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET`, and optionally `AMADEUS_BASE_URL` (default `https://travel.api.amadeus.com`).

The server lists hotels near the stay coordinates, requests offers for the stay dates, and keeps the cheapest available offer from each hotel. Budget uses the lower quartile of those room rates, Comfortable the median, and Premium the upper quartile. The quote stores the original currency, whether tax is included, the source, and the time it was checked.

A returned currency that ATLAS cannot convert is ignored, and the night falls back to the reference rate.

## Saved data

Entered hotel prices live on `trip.budget.hotelNightly`, keyed by night index. Existing trips without that field keep working. No database migration is required.

## Out of scope

Attraction tickets, non-Swiss fares, and exchange-rate refresh stay on the current sources. Month-by-month reference rates are not invented.
