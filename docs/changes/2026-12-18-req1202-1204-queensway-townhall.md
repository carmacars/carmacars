# REQ-1202, REQ-1204: new unit address and the townhall minimum (migration 7240)

- Our unit is 1571 The Queensway, Unit D, Toronto (REQ-1202). The site, mailing and delivery addresses, the guides, the academy and the email samples use it. The postal code and the map pin come from one public lookup: an Admin checks them in Settings > Site. scripts/check-text.sh fails when 1940 Eglinton returns.
- A townhall counts as held only when at least 10 staff were in it (was 4), and the job now judges recent meetings again each run, also one already recorded as held (REQ-1204). A meeting under the minimum clears its absences and lifts the lockouts it caused. Everyone locked for the townhall rule is unlocked once.
- The townhall time is unchanged: Wednesday 6:30 pm Toronto.

## Guides
Admin and VA guides name the new address in the delivery pricing line. No button or menu changed.

## For Admin
- Settings > Site shows the new address; check the postal code and the pin.
- A townhall with fewer than 10 staff no longer counts as missed.

## For staff
- Your account is no longer locked for missed townhalls, and a small townhall does not count against you.
