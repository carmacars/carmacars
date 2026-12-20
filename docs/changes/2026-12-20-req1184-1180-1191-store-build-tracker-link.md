# REQ-1184, REQ-1180, REQ-1191: the store build, the tracker sign-in link, what is left of the Dynamic Island (Dec 20)

REQ-1184: the two store builds after 1.0.26 (Dec 18 23:33Z, Dec 19 05:52Z) stopped at check-app because
`apps/carmacars-native/src/ui/screen/css.gen.ts` was older than `web/src/styles`. It is regenerated (`node scripts/css-native.mjs`); check-app passes.
Build 1.0.26 was submitted for review on Dec 15. The next build (1.0.27 with the App Group) needs the owner's App Group step.

REQ-1180: `/trackers` now says "Already have a CarmaCars tracker? Sign in or create an account" and links to My trackers, so a tracker-only customer finds the sign-up.

REQ-1191: the requirement entries now list what is built (trip and work Live Activities, push updates) and what is not
(roadside and call activities: no roadside request or call state exists on the server to drive them).

## Guides
No guide change: the My trackers and Dynamic Island guide text lands with the guides refresh.

## For Renters
- The public trackers page links to sign in or create an account to see your tracker and earn points.
