# Plan a trip quality loop

## Goal

Plan with AI keeps a generated trip only when it clears two bars. ATLAS's fixed checklist must show no critical or high issue, and the other planning model must rate the trip at least 75 out of 100. A trip that misses is retried up to 4 extra times. If none clear both bars, ATLAS returns the best attempt.

Standard Planning keeps its current checklist score and base search.

## Who rates

The traveller picks Claude or DeepSeek to plan. The other of those two models rates the trip.

- A DeepSeek plan is rated by Claude.
- A Claude plan is rated by DeepSeek.
- If the planner is another configured provider, DeepSeek rates when its key exists, otherwise Claude.

The rating model receives the traveller's request, the route, the day-by-day stops, the checklist score, and the remaining checklist issues. It returns JSON: a score from 0 to 100, a short reason, and whether the weak part is the route or the days.

The rating covers fit to the request, pace, and whether the days make sense. Feasibility stays with the checklist: closed days, impossible transfers, excluded places, and the other fixed rules.

## When a trip is kept

The first plan still runs as it does today, including the existing route revision and up to 2 day repairs while a critical or high issue remains.

After that repair, ATLAS rates the trip. The trip is kept when both are true:

1. The checklist has no critical or high issue.
2. The rating is 75 or higher.

A clean checklist with a rating of 74 is retried. A rating of 90 with a high checklist issue is retried.

## Retries

A miss starts a targeted retry, not a full plan from the beginning. Intent and research stay as they are.

A retry redesigns the route and then the days when any of these is true:

- The checklist has a critical or high issue for `transport-burden`, `route-order`, or `stranded-excursion`.
- The rating names the route as the weak part.

Any other miss rebuilds the days on the same route. The rating reason and the remaining checklist issues are sent with the retry.

Each new trip goes through the same repair, checklist, and rating. The first trip that clears both bars is kept. After 4 extra attempts, ATLAS stops and returns the best trip it built.

Best means, in order:

1. A trip that cleared the bar used for that attempt.
2. The higher rating, when both trips were rated.
3. The higher checklist score.

A later trip replaces the current best only when it ranks higher. A retry that fails leaves the earlier trip in place.

## When the rating cannot run

If the rating model has no key, or the rating call fails or returns unusable JSON, that attempt is judged by the checklist alone. A checklist with no critical or high issue can be kept, and the trip notes that the second rating was skipped. A trip that still has a critical or high issue is retried.

The same fallback applies when every attempt's rating was skipped: the best checklist result is returned.

If the first plan itself fails, the current error and the offer to use Standard Planning stay as they are. Cancel still stops the plan.

## What the traveller sees

Planning progress adds a rating step. The step shows the attempt number, the checklist score, and the rating when one was made.

The finished trip keeps the checklist status and score. When a rating exists, the trip also shows that rating. Details can show the reason, which model rated the trip, and how many attempts were used.

The written trip review runs once, after the final trip is chosen, so it describes the plan that was kept.

## Saved data

The rating lives on the AI plan record: score, reason, weak part, rating model, attempt count, and whether the rating was skipped. Existing trips without these fields keep working. Later edits do not change the stored rating. The trip already says the check was made when the plan was generated.

Usage totals include the rating calls and any retry calls.

## Tests

Tests use fixed model responses and do not call Claude or DeepSeek.

- A clean checklist and a rating of 75 is kept on the first attempt.
- A clean checklist and a rating of 74 is retried.
- A high checklist issue is retried even when the rating is high.
- A route issue redesigns the route; a day issue rebuilds the days.
- After 4 extra attempts, the best trip is returned.
- A missing rating model falls back to the checklist and records that the rating was skipped.
- A failed retry returns the earlier trip.
- The returned trip still passes the existing trip schema.

## Out of scope

Standard Planning, budget prices, and a traveller-facing control for the threshold stay as they are. The threshold is 75, and the extra-attempt limit is 4.
