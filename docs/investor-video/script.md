# The investor video: script

The owner, October 23, 2026: "generate a video using claude for the investor page, not to replace the deck but in
addition to the deck (goes over the entire deck with animations and sound and voiceover and transitions) throw it on the
investor page right above the deck".

Updated November 1, 2026 for the platform as it is today (the deck's new feature slides, one staff portal, the roadmap);
the scene by scene plan is `docs/investor-video/storyboard.md`.

This file is the video's script and its source: `web/scripts/investor-video/build.mjs` reads it, one scene per `##`
heading, in the deck's order. The rules are the deck's own (docs/changes/2026-10-21-investor-deck.md):

- **Every number is the deck's number.** A `{{name}}` is filled from `app.deck_figures()` with the deck's own formulas
  (`web/scripts/investor-video/deck-entry.tsx`), and the build stops if a filled value does not appear on the deck as
  rendered. No internal costs, fleet size or car count, ever.
- **The deck's words.** The narration retells the slide on screen in the deck's wording: CarmaCars, coverage "under our
  fleet policy", the multiplier always as "CarmaCars' figure" with its footnote, the Return as the fixed Yearly
  Percentage in the agreement, never a numbered company name, no long dashes.
- **The heading is the deck slide's title**, exactly (the build checks it against the slide). A heading marked
  `group` is a feature group: the group's opening slide and every feature slide after it, shown one after another
  while the narration plays.
- The narration is spoken by Cloudflare Workers AI text to speech; the captions are this text, as written.

Tokens: `brand`, `area`, `tagline`, `mult` (3.2x), `yearly` (30%), `min`, `lockup`, `payDay`, `monthly`,
`monthsToFirst`, `y1months`, `exampleAmounts`, `shareRange`, `feeRange`, `partner`, `days`, `total`, `phone`, `email`.
With the published defaults they read: 3.2x, 30%, $20,000, 6 months, the 15th, $500.00 a month, about 7.5 months,
$20,000 and $50,000, 25% to 35%, $370 to $475, 20%.

## CarmaCars

This is {{brand}}: car rental in {{area}}, built on cars owners bring to us and a platform we built ourselves.

## CarmaCars at a glance

A rental company that grows without buying every car. Investors back the growth and earn a fixed yearly percentage.

## The problem for renters

Renting a car is still harder than it should be. Counters, paperwork, surprise charges and uneven hosts.

## The problem for car owners

For owners, cars sit idle. Renting one out alone is a job.

## The solution

{{brand}} runs the rental. Owners earn, and renters get the whole price before booking and delivery to the door.

## How a rental works

Every rental follows the same checked path, from the request to the owner's statement, each step with its record.

## How CarmaCars adds cars

Three ways to add cars, two of them without capital. Owner cars pay a management fee of {{shareRange}}, and partner cars earn us a {{partner}} commission.

## How we make money

Seven lines of revenue: our own cars, managed owner cars, coverage under our fleet policy, Turo management, partner fleets and chauffeurs, detailing, and body shop work.

## The owner program fees

Each owner car pays {{feeRange}} a month in fixed fees, by tier, whether or not it is booked.

## Many revenue lines per rental

One rental, many lines of revenue. Delivery, add-ons and renter fees are never shared with the owner.

## A sample 3-day rental

From public prices, a sample {{days}}-day rental comes to {{total}} before HST. {{brand}} keeps its share, plus every fee line.

## Why the model scales

Each new car makes the business stronger: fixed fees, one fleet policy spread wider, and automation, not headcount.

## Profitability: {{mult}}

{{brand}}' figure: a {{mult}} multiplier on the money we invest in the fleet. Internal, not audited; your return is the fixed Yearly Percentage in your agreement.

## The platform at a glance

One platform for everyone in the business: portals for renters, owners, investors, staff and Admin, and the automation behind them.

## For renters (group)

For renters, it all happens on the phone: the whole price, request, sign, pay and upload ID, with a walkthrough of every step of the rental. Rewards bring them back, and the booking goes straight into their calendar.

## For car owners (group)

Owners apply in minutes, see each car with its status and earnings by month, and get a statement with every line. Each car has its own terms: a revenue share, or a flat monthly payment.

## For investors (group)

Investors have their own portal: the account month by month, the payment schedule, and every statement.

## For our team (group)

One staff portal for every function: queues with live timers, offers and rentals added fast, tickets disputed first and then charged, and handovers guided on a phone. Every payment on its booking, insurer billing, hiring and pay that check themselves, and a training academy for every role.

## Admin and automation (group)

The platform does the busywork: an Admin home that says what needs you, one calendar, listings that write themselves, calendar sync, a staff assistant, agents that pick up waiting messages, and automated emails. Every signature has an audit trail, alerts reach every phone, and a live map shows demand as it happens.

## Growth and marketing (group)

Search pages for every car, place and need, rendered on demand. Our cars go out to other rental sites and to Facebook Marketplace, with every lead tracked. Visitor signals and unfinished forms become leads, and owner recruitment follows up by itself.

## Safety and risk controls

Built to protect every car and every dollar: reviewed requests, verified renters, deposits and a deductible.

## Team and operations

A lean, founder-led team in one staff portal, trained in our own academy, with a 24/7 incident line.

## Roadmap

Next: the app in the stores, GPS trackers with their dashboard, fewer jobs by hand, our cars on every rental site, and more partner fleets. Plans, not promises.

## The investment offer

The offer: {{yearly}} a year, set in your agreement, from {{min}}. No Return for the {{lockup}}-month lockup, then monthly, or reinvested.

## How your return builds

{{min}} at {{yearly}} a year pays {{monthly}} a month. The first payment comes about {{monthsToFirst}} months after you invest.

## Worked examples

What {{exampleAmounts}} can earn after one, two, three and five years, paid or reinvested.

## Return calculator

In the deck, the calculator lets you try your own numbers.

## Key risks

Read the key risks before you invest. You could lose all of the money you invest, and you cannot demand your money back.

## How to invest

Invest from {{min}}, all online: talk to us, sign, send the funds, and follow it here.

## Contact

Let's talk. Call {{phone}} or email {{email}}. Thank you for watching.
