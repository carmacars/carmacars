# A mailed ticket is not a search (REQ-1231, REQ-1447)

Two Toronto parking notices came by mail and were recorded on Dec 31. Recording them also marked Toronto as searched for six other rentals of the same two cars, three of them with a deposit held. Nobody had searched Toronto. No deposit went out: all of them still wait for the 407 check.

Migration 7942: a ticket counts as a search only when it was found by searching the plate on the city's page. A ticket from its mailed notice is logged and matched, and the plate still has to be searched. The wrong searches are taken back. The notice page also says what it waits for: a copy of the notice, or the car to come back. Before, it promised a charge within the hour.

Nothing is paid, charged or released by this change.

## Guides
No guide change: the same page, clearer next step.

## For admin
- Tickets: the notice page now says when a photo or PDF of the notice is missing. The renter is charged once it is attached and the car is back.

## For finance
- Ticket checks: a ticket that came by mail no longer counts as a search of that city. The car is still checked there before its deposit goes back.
