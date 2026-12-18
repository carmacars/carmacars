# Incident 696: old car addresses below a year answer 301, not 404 (Dec 18 2026)

Search Console and the site check listed 404s such as `/t/car-rental-under-25/ford/f-150/2025/xlt/<place>`,
`/t/cheap-car-rental/ford/f-150/2020/xlt/ontario/red` and `/cars/ford/f-150/2015/raptor/tillsonburg-on/white`. Each is an
old trim, place or colour address. `matrixPage` (web/src/features/vehicles/year-place.tsx) sent such an address to its
year page, and answered 404 when the database had no year page for that car (all the reported ones are the F-150).
Why the F-150 has no year page there is not yet checked in the live database.

- The address now goes to the year in the place it names when that page exists, else its year page, else its model page
  (or where that redirects to), else its make page, all with a permanent redirect (REQ-858). A 404 stays only for a car
  we have no make page for. `closestPath` in web/src/features/vehicles/data.ts.

## Guides
No guide change: no screen or button changed.

## For staff
- No change for staff.
