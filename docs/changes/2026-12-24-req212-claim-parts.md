# REQ-212: a parts list on every claim (Dec 24)

Every car in a claim, the company's own or an insurer's, has a parts list: searches for each part, the quotes found with the cheapest total first, and the one chosen. Our claims has a Parts to find tab with every open claim. Admin, Finance and Fleet use it; only an Admin marks a part ordered. It never orders or pays. Migrations 7542 and 7543.

The Our claims page also broke as soon as one claim was saved, because the server page took its lists from a browser file. The partner page (a viewer's Files tab) and the tick boxes for assigning leads in bulk had the same fault. All three are fixed, and `npm run lint` (component-rules, client-value) now refuses it.

## Guides
`admin/fleet-and-listings` and `va/fleet`: a new part, Parts for a car in a claim. Published by migration 7543.

## For admins
- Every claim now has a parts list: search for each part, compare quotes, choose one. Open Our claims, then Parts to find.
- Our claims opens again when it holds a claim.

## For staff
- Fleet and Finance: list the parts a claimed car needs, add the prices you find and choose the best. Open Our claims, then Parts to find.
