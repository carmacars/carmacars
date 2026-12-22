# Cookie jar game, and one Leads dashboard with ranges (REQ-1250, REQ-1249, REQ-1254, Dec 21)

## What changed
- A 13th discount game, the cookie jar: guess how many cookies are in the jar (three guesses), the jar is counted, and the prize is the one the database drew, as for the coin and the dice. Same claim form, code, consent and reward rules. On the website and in the app (the request form and the Rewards game). Settings > Discount games lists it, weight 1 like the rest (0 turns it off). Migration 7358.
- One Leads dashboard (migration 7359), at the top of People > Renters > Leads and of the staff Renter leads page: today, 7, 30, 90 days and all time, a chart, tiles and one table with every source: game plays and claims, phone number box, booking requests typed and not sent, live chat, contact form, owner forms, referral codes, promo codes by campaign, contacts typed into forms and renters with an incomplete profile. For each source: captured, followed up, booking requests, bookings, revenue and discounts. The "Last 30 days" tiles of Settings > Discount games and of the game leads are gone; both link to the dashboard.
- The game claim list under it follows the same range.

## Guides
- `admin/discount-games-and-leads`
- `admin/leads-and-sales-claims`
- `va/discount-game-leads`

## For admins
- Pick today, 7, 30 or 90 days or all time on the Leads page; the games, the phone box and every other lead source are in one table with a chart.
- The cookie jar is a new discount game; change its weight in Settings > Discount games.

## For staff
- Customer service and Sales see the same dashboard on Renter leads, above the discount game leads.
- The cookie jar is one of the games a visitor can get.

## For renters
- A new game, the cookie jar: guess how many cookies are in the jar. Every guess wins a discount, like the other games.
