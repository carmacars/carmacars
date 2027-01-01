# REQ-1500: the follow-up list starts from the bookings with the note

After 7945 the follow-up list still took over 30 seconds on the live site. For every conversation the database compared the email and phone of every customer to see if only a person may write to that renter. An index (7968) now holds the few bookings with that note, and the check reads those first and compares nobody else. On a test database with 1,800 bookings, 1,600 accounts and 18,000 leads the list went from 39 to about 8 seconds with the same result. Every other check of that note is faster too.

## Guides
No guide change: nothing on a screen changes.

## For Admin
- The list of customers to follow up is made faster, so the site has less work every 10 minutes.
