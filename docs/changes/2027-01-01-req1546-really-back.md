# REQ-1546: a return asks if the car is really back

- 7982 adds `app.return_time_check`. A return more than a day before the booked end, or more than a day after the agreed return, is refused until `return_confirmed` is true.
- It guards the three ways to record a return: the one-screen handover, the photo checklist, and Record now (also the connector and the agents).
- The one-screen handover now sends the odometer tick of REQ-1300 too. It was shown and never sent.

## Guides
- `field/a-return`
- `va/fleet`

## For staff
- A return a day or more from the booked end asks one thing first: is the car here? Tick "The car is here and the time is right" and save again.
- Old photos are fine for a pickup. Record a return only when the car is back.
