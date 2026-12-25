# REQ-1309, REQ-1318: a slow card form, and one time on the ready check

- After 15 seconds without an answer from the card processor the pay window said the form "did not open" and asked for a reload, while the form often still came. It now says that the form is slow, and to wait a few seconds or reload.
- The time a deposit link was sent, on the ready check of a field job, came from each browser's own words, so the page was drawn twice (React error 418). It uses the shared Toronto clock.

## Guides

No guide change: no button, path or step changed.

## For renters

- If the card form is slow to open, the pay page says so and tells you what to do. Nothing is charged while you wait.
