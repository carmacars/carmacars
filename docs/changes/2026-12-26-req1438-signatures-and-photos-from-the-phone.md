# A handover on the phone keeps its signatures and photos

REQ-1438. In the phone app the driver's check-in could not be finished: "Use this signature" did nothing, a photo sent on
the one screen check-in was answered as not uploaded, and "use the last check-out photos" always said there was nothing to
reuse. The website's own upload answers its key, path and list beside `ok`; the mobile API passed on only `data`, so the
phone never received them. The API now passes them on. Phones that already have the app work again as soon as this is
live: no store update is needed.

Test: `web/src/features/mobile-api/contract.test.ts`.

## Guides
No guide change: no button or page changed.

## For Staff
- In the app, signatures and photos at a check-in or check-out are saved again.

## For Admin
- In the app, signatures and photos at a check-in or check-out are saved again.
