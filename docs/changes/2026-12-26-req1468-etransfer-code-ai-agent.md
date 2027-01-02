# REQ-1468: an e-Transfer is matched by code, then the website AI, then an agent, and only then a person

A renter was asked for one amount and sent the next whole dollar. The site knew only the exact amount, so a proven e-Transfer with the renter's own name waited for a person.

- Migration 7866: up to $1 over what is owed is recorded by itself. The extra goes with the deposit and is given back with it. An exact fit wins over a near one.
- Migration 7867: what the code cannot place within 4 minutes goes to the website AI, then to the Finance agent. Without the renter's name or the booking number, a booking that owes or reported exactly this amount stops it. A person is asked only when all three did not place it, or after 40 minutes, and the To do says what was found. The AI and the agent only name a booking: `app.etransfer_pick` checks it and records or refuses.
- Migration 7880: a payment typed by hand around that day, with no bank email of its own, stops an automatic match. The To do says so first, so nobody records the same money twice.
- Migration 7880 also: a sender whose e-Transfer was already recorded for one renter, and only that one, counts as that renter's name when the amount is exactly what is owed and no other renter owes the same or wrote about it. It is learned from a person's confirmation or a booking number only, and forgotten after a void or a refund.
- An e-Transfer that is not proven to come from Interac still goes to a person.

## Guides
- `va/finance`: Match e-Transfer says what the site, its AI and the agent do first

## For admins
- An e-Transfer up to $1 over what is owed is now recorded by itself
- Unclear e-Transfers go to the website AI and the Finance agent before you get a To do

## For staff
- You get a Match e-Transfer To do only when the site, its AI and the Finance agent could not place it
