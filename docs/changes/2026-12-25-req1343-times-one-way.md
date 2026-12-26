# REQ-1343: a time is written the same way by the server and the browser

- The field job page drew itself twice when a deposit link had been sent: the server wrote "5:21 p.m." and the browser "5:21 PM" (React error 418). The same could happen on about 70 other screens. They now use the time words of `web/src/lib/clock.ts`.

## Guides
No guide change: no button, name or path changed.

## For Field
- A job page no longer flickers when it opens with a deposit link on it.

## For Admin
- Times read the same on every screen: Nov 8, 2026, 3:05 p.m.
