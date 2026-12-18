# REQ-1204: staff locked out for townhalls that did not count (Dec 18)

Staff were locked out of the portal for missed townhalls. The rule from REQ-559 says a townhall with fewer than 4
attendees does not count, but it skipped a townhall where nobody reached the attendance share and someone had opened
the call: that townhall counted, with everyone absent. An unlock also did not reset the count, so one more miss locked
the person again.

Migration 7260:
- A townhall with 0 to 3 counted attendees is recorded as not held: nobody is absent.
- A lock needs three counted townhalls missed in a row, all after the person's last unlock.
- Once: every past townhall under the minimum is marked not held, and every townhall lock is lifted. Each person gets
  the "access restored" email.
- Once: the weekly townhall invite (Wednesday 6:30 pm Toronto) goes again to every staff member and Admin, so every
  calendar shows the current time.

## Guides
No guide change: the guides already say Wednesday at 6:30 pm and three missed in a row.

## For staff
- Townhall lockouts are undone. A townhall with fewer than 4 people does not count as missed
- Your calendar invite for the townhall is sent again: Wednesdays at 6:30 pm Toronto time
## For admins
- Every townhall lockout is lifted; one miss after an unlock no longer locks a person again
