# A renter's booking page reads the booking once (REQ-1059)

The owner (Dec 12): "It should be at 0". On Dec 25 at 15:05 UTC a renter's booking page reached the time limit. The database read
behind it is built in layers, and Postgres ran the inner read once for every place its answer was used: 60 times a view. Migration
7746 keeps each layer apart, so it runs once (about 160 ms before, 11 ms after on test data, same answers). The same fix goes to 56
other layered reads, such as the live chat's facts (10.6 s before, 0.3 s after), owner statements and the academy. A database test refuses a new one.

## Guides
No guide change: no screen changed.

## For renters
- Your booking page opens faster.

## For owners
- Your statements open faster.
