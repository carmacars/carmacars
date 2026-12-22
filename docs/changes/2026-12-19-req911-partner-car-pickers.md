# REQ-911: partner car fields search

The partner portal's Block days and Insurance policy forms pick a car with the shared CarPicker (search box once a partner
has more than 6 cars) instead of a plain select. The owner portal keeps its plain select on purpose: the staff car index
carries owner and partner names, so no owner page may use CarPicker (guard test in features/partner/supply.test.ts).

Test: web/src/features/partner/supply.test.ts. No migration.

## Guides
No guide change: the field keeps its name and place; it only gains a search box.

## For partners
- The car field in Block days and Insurance policy now has a search box when you have many cars.
