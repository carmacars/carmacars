# REQ-1515: one day price for a type of car (Jan 1 2027)

Cause: with a type chosen and no dates yet, the request's summary read the lowest rate of the car picked for the type (its month rate counts there), while the list of types says the type's own day price. Two rules for one price.

Fix: `fromCentsOf` in `web/src/features/booking/category.ts` is the one rule for the summary: the type's price when a type is chosen, the car's when a car is. With dates nothing changes: the full price was right.

Test: `web/src/features/booking/wizard-car.test.ts`.

## Guides
No guide change: no button, menu or step changed, only the amount shown.

## For renters
- When you book by type, the day price beside your request is the same as in the list of types.
