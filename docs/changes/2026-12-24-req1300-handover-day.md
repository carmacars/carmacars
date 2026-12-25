# REQ-1300: the handover day on the phone and in the office

**The check-in and check-out photos take one tap each.** Press "Take the photos": the camera stays open, the name of the next shot is on top, and it closes after the last one. "Redo last" takes the last one again. Photos still wait on the phone when there is no signal. This is the website; the phone app keeps its camera until its next build.

**A wrong odometer no longer makes a bill.** A check-out that means more than 1,500 km a day, or a check-in far from the car's last reading, asks for one tick, "I checked the dash". Without it the check-out is not saved. A check-out below the check-in's reading is refused. The odometer and the fuel stay optional when the photos are skipped.

**The cash deposit asks for the right amount.** A deposit in cash or by e-Transfer is twice the card deposit. The field person's screen and Finance's task to collect it showed the card amount, while the full amount was recorded as received.

**A missed check-in stays on Today.** It used to vanish from the phone the next day. Now it stays for a week, marked "Late". Today starts with the work; notices are under it.

**Check-ins and check-outs shows today and tomorrow in one look.** How many cars go out, how many come back and how many need something. Each row says what is missing: the deposit, the signature, the ID, a person, or that the car is still out. Bookings that ended with no check-in are one line that opens Close ended trips.

**The job page opens on the checklist** once it runs, and a finished job says so at the top with the button back to Today. Opening a started checklist again no longer fails in the browser.

**Shorter lists.** The fleet page folds the days with no shift and the cars with nothing on; Calendar sync is one line a car. Migration 7452.

## Guides
`field/a-handover`, `va/customer-service`, `va/fleet`, `va/sales`, `admin/requests-offers-and-bookings`: Take the photos.

## For staff
- Check-in and check-out photos: the camera stays open, one tap a photo
- A check-in nobody recorded stays on Today for a week, marked Late
- An odometer that cannot be right asks you to check the dash before it is saved
- Check-ins and check-outs says what each car still needs, for today and tomorrow
- A deposit in cash or by e-Transfer now shows the amount that is recorded

## For admins
- Check-ins and check-outs shows how many cars go out and come back today and tomorrow, and what each one still needs
- A mistyped odometer no longer makes an extra km charge
