# Missing must-visit places

## Goal

After a trip exists, ATLAS shows prominent places the itinerary left out. The traveller can select several of them. The planner then fits those places onto the existing overnight cities, and drops another stop only when a day would otherwise be too full.

This check runs for Plan with AI trips and Standard Planning trips.

## When the check runs

The list is rebuilt every time the trip page opens, from the stops on the trip at that moment. A place already on the trip as a stop or an overnight stay is not listed. A place excluded in the trip preferences is not listed.

The check does not change the trip. Adding places is a separate action.

## What the list contains

The list has two parts, in this order.

1. Unused headline sights. A headline sight is a catalogue place with editorial priority 1, in a country already represented by a stop or overnight stay on the trip, that belongs to an overnight city on the route or can be visited from one of those cities.
2. Extra places chosen by the AI, at most 6. Each extra place must be a catalogue slug that is not already on the trip, not excluded, and not already in the headline part of the list. The AI writes one short reason for each extra place.

Each item shows the place name, why it is worth adding, and the overnight city it would be visited from.

If no AI provider is configured, the headline sights still appear and the extra places are omitted.

## Adding chosen places

The traveller can select one or more listed places and ask ATLAS to add them together.

The overnight cities stay as they are. For each chosen place, the planner picks the day and the order on that day.

A stop already on the trip is removed only when that day would otherwise exceed the trip’s pace. The result names each dropped stop and why. A stop the traveller added, and a confirmed booking, is not dropped.

ATLAS then checks the revised days for travel time, opening hours, and pace. A chosen place that cannot fit without breaking those checks stays off the trip, and the result says why. Other selected places that do fit are still added.

After a successful add, the missing-place list is rebuilt from the updated stops.

Adding places needs a configured AI provider. The planner uses the trip’s saved planning model when the trip has one. Otherwise it uses the server’s best planning model for the configured provider.

## Trip page

The missing-place list sits on the trip page above the itinerary. While the check or the add is running, the list says that it is working.

If the check fails, the trip stays unchanged and the list says the check could not be completed. The traveller can try again.

The rating’s free-text missing notes stay in the plan details. This list is the one the traveller can act on.

## Testing

- Opening a trip lists unused headline sights and omits places already on the trip or excluded.
- With an AI provider, the list can include catalogue extras. Without one, only headline sights appear.
- Adding selected places keeps the overnight cities, places each stop on a day, and drops another stop only when the day would otherwise be too full.
- A user-added stop or a confirmed booking is not dropped.
- A place that fails the travel, hours, or pace check is not added, and the reason is shown.
- A failed check leaves the saved trip unchanged.
