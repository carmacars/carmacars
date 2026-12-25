# REQ-1399: every car coming back has its next rental

A car due back within 48 hours with no rental in the 3 days after it gets a "Line up the next rental" To do (7758, hourly job `carmacars-next-rental`). The Sales agent reads the renter's messages, then offers the car to an open request or a recent lead. It never accepts for a renter. The To do closes itself when a rental follows. Owner use and rolling weekly rentals are skipped.

## Guides
No guide change: no button or screen is new.

## For sales
- New To do "Line up the next rental" for a car coming back with nothing after it. The Sales agent takes it first.
