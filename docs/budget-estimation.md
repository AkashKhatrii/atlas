# Budget estimation

ATLAS calculates a trip budget from the itinerary. The planner, including the AI, only proposes places, nights, travellers and transport legs. It does not set the total or invent ticket prices.

## What is priced

| Item | Rule |
| --- | --- |
| Hotel | A traveller-entered nightly price, otherwise a live Amadeus quote for the stay dates when Enterprise credentials are configured, otherwise the published double-room rate. The amount is multiplied by nights and rooms, never by travellers. Undated trips keep the reference rate. |
| Food | Published daily food figure × travellers × days. Breakfast, lunch and dinner are not split, because the sources do not publish meal prices. Hotel breakfast is not deducted, because inclusion is not recorded. |
| Local transport | Published daily local-transport figure × travellers × days. |
| Sightseeing allowance | Published daily sightseeing figure × travellers, only on days with no individually priced admission. |
| Attractions | Each recorded admission × eligible visitors. A per-vehicle or per-booking price is charged once. Free places are recorded as free. Missing prices stay unpriced. |
| Journeys | A provider fare or the Swiss per-km estimate, multiplied by travellers only when the fare is per person. A short hop inside a city is covered by that day's local-transport average. Other journeys without a fare stay unpriced. |
| Your expenses | Added as entered. A user entry is a fixed amount, not multiplied by travellers. |

Visa, travel insurance and mobile data are listed as unpriced optional items. No price is invented for them. Contingency is added only when the traveller sets a percentage.

If the traveller marks hotel breakfast as included, ATLAS records that and does not deduct a breakfast amount. The published sources give a daily food figure, not a breakfast price, so reducing the total would invent a meal price. Breakfast, lunch and dinner are likewise not split.

## Scenarios

Budget, comfortable and premium use different published figures where the source publishes them. Dubai, Abu Dhabi and the UAE have Budget Your Trip tiers. Swiss catalogue costs are ranges: budget uses the low end, comfortable the midpoint, premium the high end. Where a tier is not published, that scenario is left unpriced rather than scaled from the mid-range total.

## Reliability

- **Verified live**: a provider returned the fare for that journey.
- **Reference**: a published figure with a source URL and retrieval date.
- **Estimated**: guidance without a verification date, including Swiss distance estimates.
- **Unknown**: no usable price. Unknown amounts are omitted from the total and listed as unpriced. They are never stored as zero.

A budget is fully verified only when every mandatory item is a live verified price. Estimated prices are never labelled verified.

The screen shows the known subtotal, the estimated subtotal, unpriced items, the rate date, and the percentage of mandatory items that have a price.

## Currencies

Each expense keeps its original amount and currency. Totals are converted with the Xe mid-market rates dated in `FX_AS_OF` (`src/lib/money.ts`). Converted lines show the original amount, the rate and the rate date. Category totals are sums of already converted lines, so the trip total reconciles with the categories.

## Sources

- City and country averages: Budget Your Trip, cited on each baseline in `src/data/catalog/country-costs.ts`.
- Attraction tickets: the source URL on the catalogue admission, where one was recorded.
- Exchange rates: Xe, 24 Dec 2026.

Taxes are marked unknown. The published averages do not say whether hotel tax is included, and ATLAS does not add an unsourced tax rate.

## What the old engine got wrong

- Travel style multiplied one total by 0.7 or 1.6. Budget, comfortable and premium were the same trip scaled, not different hotel, food and transport assumptions.
- Hotel averages were applied per room from a UAE-wide figure even when the night was in Dubai, and the room rate could be confused with a per-person rate.
- A missing ticket or fare could disappear from the total, which reads as free.
- The planner total and the budget used different exchange rates, so the same Dubai trip did not reconcile.
- Unknown UAE costs could be shown as a zero-cost trip.

The calculator now builds one expense per item, converts each line, and sums those lines. Category totals are those sums.

## Dubai example

Three travellers, 7 days, 6 nights: 4 nights in Dubai and 2 in Abu Dhabi. Stops follow the printed itinerary used to check this engine: Dubai Marina; Burj Khalifa, Dubai Mall and Dubai Fountain; the souks, Al Fahidi and Dubai Creek; Burj Al Arab, Palm Jumeirah and Atlantis; Louvre Abu Dhabi and Yas Island; Qasr Al Watan and Saadiyat Island; departure from Abu Dhabi. Display currency INR. Comfortable tier. Routes were not loaded, so journeys stay unpriced.

- Rooms: 2. Dubai night 2 × $340 = $680. Abu Dhabi night 2 × $196 = $392.
- Accommodation ₹3,25,417. Food ₹1,72,181. Local transport ₹31,204. Attractions ₹19,649 (Burj Khalifa and Louvre Abu Dhabi; free places recorded as free). Sightseeing allowance ₹37,612 on days with no priced ticket.
- Known subtotal is the reference-priced lines. Estimated subtotal is zero until a distance fare is calculated. Atlantis, Qasr Al Watan and Saadiyat admissions, and every unrouted journey, stay unpriced and are not counted as free.
- Scenarios, using published tiers rather than a percentage: budget ₹2,42,630, comfortable ₹5,86,064, premium ₹14,61,645. Completeness is 61% until routes are priced. The total is not fully verified.
- Exchange: Xe mid-market, 24 Dec 2026. Each line keeps USD or AED and shows the converted rupee amount.
