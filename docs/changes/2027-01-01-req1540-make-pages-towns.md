# REQ-1540: a make page says which towns we deliver to

- People search "<make> rental <town>"; those searches show our make pages on page two, and the pages named no town.
- 7970 adds `public.delivery_towns`: the bigger places inside the delivery distance, each with its page, its distance and the delivery fee from our own price rule. /cars/<make> shows it as a table, on the site and in the app, when we have a car of that make.
- The same migration corrects the delivery fee that place pages name: it is now the fee of a quote (road distance, less the km the base fee includes). Before, a page near us named a higher fee than the offer.
- A search term's first page (/t/<term>) was a list of makes with one line that was the same for every term. It now says what the service is, its price, our cars for it, its questions and where its Toronto page is, from the term's own record, on the site and in the app.
- The tracker install pages of Toronto and of the Toronto region no longer share a title.
- `seo-audit.mjs` counts the words of the renting and owning pages and of a term's first page, which have no writing kit block. It leaves out the lists of links and our other services; a term's first page needs 40 words of its own, as it is a list of makes.

## Guides
No guide change: a public page only.

## For Renters
- A make's page shows the towns we deliver to, how far they are and the delivery fee.
