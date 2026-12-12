# 2026-12-12: "Not opened" alerts once, never a backlog burst (REQ-1124, 6723)

After 6700 the escalation job ran again and escalated a whole day of unopened alerts at once, each lead twice (one lead made alerts under two codes). Now an alert escalates once, only while it has waited less than 90 minutes; older unopened alerts make one digest alert a day; the same title and text is never escalated twice in a day. Today's escalation spam is marked read.

## Guides
No guide change: no screen, button or path changes.

## For Admins
- "Not opened" alerts come once each, and after a pause you get one summary alert instead of a flood.

## For staff
- No change for staff
