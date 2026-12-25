# REQ-1340: supplier quotes side by side

Admin, Money, Company has a new page: Supplier quotes. Each product shows every supplier's quote in one table: price in the currency it was quoted in, MOQ, shipping, lead time, samples and payment methods. The lowest confirmed EXW price is marked, leaving out a quote whose MOQ is above the quantity we want. A missing answer says "Not asked" or "No answer". Products with no quote come first, and quotes nobody asked for have their own tab. A quote is typed, or read from a PDF, a photo, pasted text or an email that reached the site; it stays unverified until a person confirms the price. The Admin connector lists the quotes and saves them, with a preview first. Migration 7555.

## Guides
No guide change: the text for the new page is in the REQ-1340 report and is published with the next guide migration.

## For admins
- Money, Company, Supplier quotes compares every supplier's quote for each product and marks the lowest confirmed EXW price.
- Add a quote reads a PDF, a photo, pasted text or an emailed quote. Check the fields, save, then confirm the price.
- Products with no quote are listed first.
