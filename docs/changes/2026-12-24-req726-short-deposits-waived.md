# REQ-726: an e-Transfer or cash deposit accepted below double is settled by itself

When staff accept an e-Transfer or cash deposit below double the car's deposit and the car goes out, the difference is waived by the site: once for every past booking at the deploy, then every morning at 9:25 UTC. The booking's timeline says "accepted below 2x by staff", the To dos that asked for the rest close, and no message goes to the renter. It never touches a booking where nothing was taken, one with a waiver request open or refused, or one whose e-Transfer is still being checked. Migration 7596.

## Guides
No guide change: no screen, button or path changed.

## For admins
- A deposit taken by e-Transfer or cash for less than double no longer shows the rest as owing once the car is out: the site waives the difference and writes it on the booking

## For staff
- Accepted a smaller e-Transfer or cash deposit? The booking stops asking for the rest the day after the pickup, and the renter is never told they owe it
