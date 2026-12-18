# "I've returned the car" works with an odometer reading; translated pages are not crashes (REQ-1059; migration 7218)

The owner (Dec 12): "It should be at 0". The Dec 16 24 h check: the scraper bursts are gone (0 database busy errors
since train 4z12). Left: 9 server errors and 7 crashes.

- The renter's "I've returned the car" report failed whenever it carried an odometer reading: the page sent the
  checked values (the odometer as a number) and the server checked them again as text (".trim is not a function", 8
  tries by one renter on Dec 15). Both now take a number or text.
- 7218: a React #418 on a page the browser translated (Google Translate or Edge, seen by the <font> elements in its
  hints) is kind translation, not a crash, and opens no "Website crash" To do. An upload the phone stopped sending
  ("POST route /api/lens: aborted") is network, not a server error.

## Guides
No guide change: the return form's buttons and steps did not change.

## For renters
- "I've returned the car" now sends when you enter the odometer.
