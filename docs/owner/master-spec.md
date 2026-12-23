# CarmaCars master spec

What CarmaCars is, what it sells, how money moves, who uses which portal, how the work flows, which services it runs on, the rules the owner has given, what is done, what is open and the known bugs. Written Dec 4, 2026 for the move to the Claude Code project.

How to use it:
- This file summarises. The standing rules are in `docs/owner/requirements.md` (REQ-001 to REQ-614). Where a line below names a REQ, that REQ is the rule, with the owner's words, the date and its Done when line. If this file and a REQ disagree, the REQ wins; fix this file.
- The build detail is in `docs/blueprint/` (00 overview, 01 to 15 by area), the design rules in `docs/style-guide.md`, the engineering rules in `docs/engineering-rules.md`, change records in `docs/changes/`, release notes in `docs/releases/`, the owner's laptop list in `docs/owner/laptop.md`.
- Values below (prices, fees, splits) are the owner's instructions with their dates. The live value is the setting in Admin > Settings or the per-car or per-owner record. Never hard-code one (owner Oct 8: "Pricing, fees, cars and logos must never be hard-coded").
- This repo is public. Never write account, card, tax or ID numbers, VINs, plates, street addresses, renter or owner personal details, or the owner's surname here.
- Status counts in the requirements file on Dec 4: 54 done, 165 in progress, 393 not started (612 items). The newest REQs (REQ-543 to REQ-614, Dec 2 to Dec 4) are on branch `docs-reqs-dec4` until it merges.

## 1. What CarmaCars is

- A car rental company in Ontario (carmacars.ca), launched October 15, 2026. Operated by a numbered federal corporation owned 50/50 by the two shareholders through their own holding corporations (REQ-092). Agreements and card statements name only the numbered corporation, never "operating as" (owner Oct 23 and Oct 27). The numbered corporation is never shown publicly as a brand.
- The corporation also holds a Blind Spot Car Rental franchise, which gives access to the fleet insurance policy and to a body shop, tow company and storage yard that do work white-labelled as CarmaCars. Anything sent to an insurance company says Blind Spot only, never CarmaCars (REQ-119, REQ-136, REQ-137, REQ-512).
- Fleet: company-owned cars, the two shareholders' own cars, cohost owners' cars, a fleet-lease supplier's cars, and partner rental companies' cars that CarmaCars lists for a commission (01 Motors; Sauga City Rentals to be added). No fleet count is ever shown publicly (REQ-094).
- Brand: always spelled "CarmaCars". Red, black and white. Tagline "What goes around, drives around." Final logo exists and is used everywhere (REQ-192, REQ-480). Public phone 289-312-5991 (the CarmaCars Quo line), public email contact@carmacars.ca, open 24 hours, replies within 2 hours. The owners' names never appear anywhere public (REQ-181).
- Goal: the top car rental company in Canada, first on Google and every AI answer for Toronto car rental searches, 5 million Google clicks a month (REQ-517).

## 2. Offerings

| Offering | Summary | Main REQs |
|---|---|---|
| Car rentals | Daily, weekend, weekly, monthly and long-term (paid weekly or monthly, longer than a month with a new agreement each month). Delivery across Ontario. Renters 18 and up | REQ-175, REQ-206, REQ-439, REQ-508 |
| Rent to own | For long-term renters | REQ-175 |
| Insurance replacement rentals | Cars for people whose car is in a claim, billed to the insurer under Blind Spot branding, with adjuster, claim and VLF data | REQ-023 to REQ-029, REQ-114, REQ-354, REQ-376, REQ-512, REQ-577, REQ-600 to REQ-609 |
| Accident help | "In an accident? Call us first": towing, storage, repairs at the partner body shop, claim help and a replacement car, on every SEO page plus a hub page | queue doc section 33 |
| Chauffeur service | Listed offering, own SEO pages | REQ-170 |
| Owner program (list your car) | Owners put cars under CarmaCars: revenue split or flat monthly payment, insurance fee, ownership transfer with ServiceOntario forms filled automatically. Also for owners who only want cheaper insurance | REQ-093, REQ-303, REQ-355, REQ-362, REQ-451 |
| GPS trackers and kill switch | Own tracker product (pre-order). Free device for CarmaCars owners (they pay installation, $150). Non-owners: free for the first 100 pre-orders, then $90 pre-order, then $175. Monthly fee for everybody. The kill switch only stops a parked car from starting | REQ-075, REQ-080, REQ-340 |
| Detailing | Interior and exterior, paint correction, ceramic coating, mobile detailing, tint, PPF, wraps | REQ-170 |
| Add-ons | Child seats, chauffeur, flowers, umbrella, charger, prepaid fuel, winter tires (on by default) | REQ-026, REQ-513 |
| Protection Plan | CarmaCars' own coverage product with its own pricing. RentalCover is never shown to renters; the RentalCover affiliate API with markup waits on the API key | REQ-209, REQ-220, REQ-272, REQ-273 |
| Rewards | Renter rewards (points, tiers, birthday and holiday discounts), owner rewards, staff perks | REQ-069, REQ-074, REQ-205, REQ-352, REQ-387 |
| Investments | Investor offer: option 1, 10 to 15% a year paid monthly; option 2, a 20 to 25% profit share (owner Nov 7). Investor materials never reveal the fleet insurance premium, fleet size, utilisation or internal costs, except the financial forecast, which may show the number of cars, time on rent and costs (owner Dec 23), never the premium | REQ-085, REQ-385, REQ-430, REQ-478 |

## 3. Pricing and fees

Every price and fee is a setting or a per-car, per-owner or per-booking value, editable by Admin and explained on the line (REQ-100, REQ-227, REQ-347). Changing a booking's price or what a renter already paid needs the owner first (operations rule Nov). Sending an offer never changes its prices (REQ-389, REQ-570).

| Item | Rule (owner date) | REQ |
|---|---|---|
| Rates | Per car: daily, weekend, weekly, monthly; weekend always above daily (Oct 31) | REQ-416 |
| Lead-time pricing | Cheaper booked ahead; short notice +15% within 12 hours of pickup, +10% from 12 to 24 hours (Dec 1) | REQ-421 |
| Holiday uplift | Higher prices around each holiday, dates worked out by us; final (Dec 4) | REQ-612 |
| Non-refundable discount | 10% off, only when booked at least a week ahead (Oct 31) | REQ-403 |
| Discounts | Apply to the daily rate only | REQ-379 |
| Cancellation | 75% refund with 48h+ notice, 50% with 24 to 48h, none under 24h; 95% back when cancelled within 24h of booking and 48h+ before the start | `public.calc_cancellation`, REQ-174 |
| Young driver fee | 18 to 20: $30 a day; 21 to 25: $15 a day (after the $5 drop, Dec 1) | REQ-612 |
| Protection Plan | 10% lower across all classes, on all dates (Dec 1, confirmed Dec 4) | REQ-612 |
| Late return | Full daily cost with every per-day fee for whole days, plus 17.5% of the daily rate per hour, $25 an hour minimum, for leftover hours (Nov 1, Nov 18) | REQ-206, REQ-507 |
| Extensions | Same rate as the booked period, the renter's own all-in daily average; options 1 h, 3 h, 1 day, 3 days, 1 week, 1 month, also after the return time | REQ-439, REQ-508 |
| Extra km | 0.75% of the car's daily rate per km, all classes; existing bookings keep their rate (Dec 2) | queue doc section 31 |
| Delivery | $75 base, priced by distance from the Scarborough base | REQ-217 |
| Cleaning | $300 for an excessively dirty or smoked-in car | REQ-202 |
| Speeding | Separate charges over 180, 220 and 300 km/h; one event bills only the highest limit passed | REQ-034 |
| Other charges | Non-return, improper return, theft recovery, flat tires, blowouts, roadside assistance (advertised as included, billed to the renter) | REQ-036 |
| Damage | Under $2,500 billed directly; above it, the $2,500 deductible (Oct 5) | blueprint 02 |
| Deposits | Taken on the morning of pickup day; credit card by default; debit, prepaid, cash and e-Transfer deposits are doubled and carry the processor fee; never released automatically; whole deposit kept if the car is damaged | REQ-204, REQ-236, REQ-400, REQ-412, REQ-464 |
| Insurer rentals | Extra fees (VLF, LDW, T&LDW, PAP/PEC, Waiver Saver) only on insurer-billed bookings; invoice lines show rate x days | REQ-354, REQ-512 |
| Evidence | Every fee instance has evidence, gathered automatically or asked of staff | REQ-035 |
| HST | None on owner insurance fees or per-car registration costs | REQ-492 |
| Tips | Overpayment is a tip, split between the salesperson and the handover staff | REQ-161, REQ-163 |

## 4. Money between the company and its people

- Shareholders: share all work, invest equally, own equally, withdraw only equal amounts. On their own cars the shareholder keeps 90% of everything collected on the booking, fees included, and 90% of amounts kept from deposits; no insurance or tracker fees (REQ-092, REQ-482).
- Owners: terms are set per owner (management fee, insurance fee per car per month, or a flat monthly amount per car). Fees are bank-debited on the 15th; a missed payment comes out of the next month's revenue; late insurance gets 5%. Statements cut off on the 7th and payouts go out on the 10th through the website, never by hand. Payouts count revenue earned but not yet collected and say how much is not collected. Cancelled and hidden bookings never count (REQ-030, REQ-033, REQ-223, REQ-269, REQ-362, REQ-479, REQ-516, REQ-535).
- Owner exits: 2 months' notice, buyout at Canadian Black Book plus 10%; engine, transmission and major suspension problems are not covered (REQ-172, REQ-187). Repairs only at approved shops.
- Fleet-lease supplier: per-car monthly tiers chosen at onboarding that never switch, own agreement set signed in the portal (REQ-193, REQ-448, REQ-450).
- Partner rental companies: 01 Motors cars are sold at a 10% discount off their listed rates, CarmaCars records a 20% kickback and keeps its own fees and taxes; all CarmaCars rules apply. Partner cars never sync back to the partner's CRM (REQ-101, REQ-337, REQ-423). Sauga City Rentals to be added the same way; addresses and terms pending from the owner.
- Commissions: an expense on the booking before owner revenue, on the rental charge after discounts only. Non-sales staff 10% on rentals they source; sales staff tiered 10/15/20% by rental days a month; remote sales 5 points lower per tier; Customer service, Fleet and Finance get acknowledgement, not commission. Only on what the salesperson initiated (REQ-032, REQ-552).
- Referral partners: insurer-rental referral partner at 60% of referred rentals before tax; the sourcing salesperson gets 10% (REQ-552). Owner-refers-owner $100 credit after 6 months; lead generators $100 per closed owner lead after the first insurance invoice (REQ-153).
- Body shops, tow trucks and storage yards pay kickbacks, invoiced and tracked per claim (REQ-246, REQ-254, REQ-585).

## 5. Roles and portals

One `/staff` portal with any mix of functions (REQ-375); every Admin upgrade also goes to each relevant staff portal (REQ-442). Portal design: one clean design, fewer pages and tabs, expensive and interactive look (REQ-151, REQ-152, REQ-231, REQ-453). Permission detail: `docs/permissions.md`, blueprint 00 section 3.

| Role | Does | Notes |
|---|---|---|
| Admin | Everything. The shared admin account is Admin only, no staff work (REQ-158) | Real decisions only reach the owner; nothing the system can decide becomes homework (REQ-049) |
| Customer service | Calls first, texts after; leads by phone are held for a time | Schedule and pay stored per role (REQ-504) |
| Fleet | Full operations: paperwork, field dispatch, tows, parts, payments and calls (REQ-495) | |
| Finance | Bookkeeping, statements, owner billing, payouts, tolls and tickets checks 2 to 3 times a week before any deposit release, all of Partners | REQ-039, REQ-040, REQ-586, REQ-587 |
| Sales (in person and remote) | Commission only; claim leads from one pool, call before offering, never see customer phone numbers | REQ-348, REQ-349, REQ-495, REQ-496, REQ-562, REQ-581, REQ-583 |
| Managers | Follow up on their staff, add salespeople, run live interviews | REQ-131, REQ-138, REQ-555, REQ-565 |
| Field staff | Handovers, deliveries, cleaning, add-ons, listing photos, service, expenses; shifts set by hand on the Sunday Admin call | REQ-053, REQ-483, REQ-497 |
| Lead generator | Owner leads, paid per closed lead | REQ-058 |
| Growth operator | Marketing, ads, SEO, backlinks, promos, campaigns, reviews (planned) | queue doc section 13 |
| Renter | Request, offer, sign, pay, self check-in and check-out, documents, charges, rewards | REQ-191, REQ-515 |
| Owner | Cars, bookings (revenue hidden until revealed), statements, payouts, invoices, documents, rewards, own-use bookings | REQ-019, REQ-237, REQ-280, REQ-467 |
| Investor | Terms, deck, statements, updates, live workbook | REQ-085, REQ-252, REQ-430 |

Staff onboarding order: agreement (with confidentiality, non-solicit and, for contractors, non-compete), then the academy's first sections, then WhatsApp with the member tag, then Admin approval. Full academy before payouts. Five days without use suspends the account, with the reason shown (REQ-067, REQ-277, REQ-484, REQ-553, REQ-556).

## 6. Main workflows

1. **Booking.** Request to book by default; Instant book or Book now for returning renters with Admin approval (REQ-208, REQ-306). One staff member answers a request: salaried staff first, then commission staff (REQ-348, REQ-349). Offer, renter approves, signs (full e-sign with IP and audit trail, never paper: REQ-186, REQ-460) and pays. Offers never expire sooner than their set duration (REQ-253). Deposit on pickup morning, licence and selfie check before handover with a logged bypass (REQ-413).
2. **Handover.** Check-in (pickup) and check-out (return) record photos, odometer, fuel and actual times; renters can do their own at any time; the last check-out can carry over (REQ-489, REQ-500, REQ-515, queue doc section 18). Ontario licence for the primary driver; foreign licences only as additional drivers (REQ-452, REQ-487).
3. **Deposit release.** Fleet compares photos, Finance checks fuel, km, tickets, tolls, damage, late return and cleaning, then bills or releases. Money actions are prepared as Admin To do's for a person to press (REQ-236, REQ-383, REQ-462).
4. **Insurer rental.** Created with or without the renter's account, phone, email or date of birth; does not have to block the calendar; invoice and estimate versions, extensions and re-sends; emails from the Blind Spot address only (REQ-023 to REQ-025, REQ-271, REQ-601 to REQ-609).
5. **Owner onboarding.** Owner signs agreements first, picks personal or corporation and outright, financed or leased, then a transfer method; ServiceOntario forms are the exact official forms with only the boxes filled; plate after registration (REQ-141, REQ-173, REQ-303, REQ-451).
6. **Statements and payouts.** Monthly on the fixed cutoff; owner reviews online; payouts through the website (REQ-516).
7. **Leads.** Every source logged; heat score sort; claim holds; staged routing (Admin and VAs, then managers, then all sales); duplicate merge (REQ-061, REQ-215, REQ-496, queue doc sections 23 and 26).
8. **Hiring.** Applications on the site, AI video interview first for every role (recorded answers, 2-minute timer), Sales passers hired at once, others get a Wednesday live call (REQ-244, REQ-260, REQ-503, REQ-569).
9. **Comms.** Calls on the Quo main line with staff extensions forwarding to each person's in-site line; all texts from the company number through Quo, with quiet hours 1 am to 5 am; email first, texts where speed matters; no email address or phone number ever sent to a customer (REQ-124, REQ-132, REQ-250, REQ-486, REQ-543 to REQ-549, REQ-613).
10. **Self-heal.** The site keeps a database of fixes and applies them to matching errors itself (REQ-196).

## 7. Integrations and accounts

Account numbers, keys and logins are never written here. Secrets live in GitHub secrets and on the server (REQ-112, REQ-522).

| Service | Use | State |
|---|---|---|
| OVH server | Website, database (self-hosted Postgres), storage, AI model | Live; hosted Supabase being cancelled (REQ-087, REQ-088, REQ-437) |
| Cloudflare | DNS and proxy only; Workers plan retired | REQ-164 |
| GitHub | Source of truth for code and database; CI only on the integration branch, self-hosted runner planned | REQ-117 |
| Amazon SES | All transactional and staff email; Resend free tier for marketing only | REQ-118, REQ-147 |
| Quo | Main line, texts (1 cent each), call recordings kept on our side; webhook must stay enabled | REQ-042, queue doc section 37 |
| Twilio | In-site calling and a line per staff member behind a Quo extension | REQ-046, REQ-132, REQ-548 |
| Card processor | Stripe closed the account (Nov 24), Helcim declined; Airwallex chosen as the only card provider, owner verifies and pastes keys; e-Transfer until then | REQ-292, REQ-300, REQ-580 |
| Google | Workspace mailbox, Search Console, sign-in with Google, Calendar feed, Gemini for image generation only | REQ-079, REQ-165, REQ-573 |
| Server AI | Live chat, auto-replies, staff assistant, interview scoring | queue doc sections 2 and 25 |
| RentalCover | Affiliate API with markup, waits on the key | REQ-220 |
| 01 Motors CRM | Two-way feed of non-partner cars and their live inventory | REQ-101, REQ-337 |
| Meta, TikTok, Facebook Marketplace | Posting and replies | REQ-107, REQ-435, REQ-444 |
| App stores | Native app under the numbered corporation as seller | REQ-084, REQ-291, REQ-596 |
| Rental Desk artifact | Tracks deposits, pickups, returns, overdue and money owed; open booking questions for the owner go there | REQ-284 |
| Admin connector (MCP) | Claude and the partner run the platform through the API, not the browser | REQ-346, REQ-481 |

## 8. The owner's rules (summary, with dates)

The full wording is in each REQ. These apply to all work in this repo.

- "Output is final, not a brainstorm." Answer, next steps, validation, edge cases (owner preferences).
- Every instruction is written into `docs/owner/requirements.md` before work starts; nothing lives only in chat (Nov 27, Dec 2; REQ-320, CLAUDE.md).
- Fixes to a live release ship as hotfixes as soon as they pass, no new release names: "Don't name it R52. Just do hot fixes and deploy them ASAP." (Nov 28; REQ-160, REQ-424).
- One combined CI run per release; full checks before every deploy; no broken builds (Nov 1, Nov 27; REQ-117, REQ-139, REQ-288).
- A feature is done only with its emails and notifications for every portal it touches, smooth buttons, no squished text and the design kit look (Nov 20; style guide).
- Every Admin upgrade goes to each relevant staff portal; site-wide fixes are checked on every page (REQ-442).
- Find and fix problems yourself; real decisions only reach the owner; take setup to his last click (REQ-049, REQ-286, REQ-350, REQ-539).
- Use the platform API, not the browser, for site work (REQ-346).
- Never show the owners' names publicly (Nov 29, REQ-181). Never name a software provider in emails (REQ-198). Never name the coverage provider.
- Make paying and booking easier, never harder (Nov 23, REQ-294).
- Lists newest first (REQ-109). Dates can be typed (REQ-331). Address autofill everywhere (REQ-232).
- Only real, cited data on public pages; never invent a value.
- No em dash characters in code, docs, commits or copy.

## 9. What is done

54 REQs are done with Proof and Test. By area: photos side view and filters (REQ-003, REQ-006); booking basics, owner own-use bookings, calendar terms, return alerts (REQ-012 to REQ-014, REQ-017 to REQ-022); insurer rental page, invoices, manual entry, owner late fee (REQ-023 to REQ-027, REQ-030); payments rules, fee evidence, extra charges, finance dashboard (REQ-031, REQ-032, REQ-034 to REQ-036, REQ-039); tolls reader and expenses (REQ-040, REQ-041); restricted numbers and words (REQ-047); notification choices and quiet admin email (REQ-051, REQ-052); field shift approval and damage evidence (REQ-056, REQ-057); lead-generator portal and invite links (REQ-058, REQ-059); demo portals and staff agreement (REQ-066, REQ-069); weekly Admin call (REQ-071); calculator, ownership documents, rewards, tracker alerts (REQ-072 to REQ-075); white-label page and lead source (REQ-081, REQ-082); CI rule, insurer contact rule, e-Transfer desk (REQ-117, REQ-119, REQ-121); hotfix rule, tips (REQ-160, REQ-161, REQ-163); regions switch, release post, rent to own, SEO decisions (REQ-169, REQ-171, REQ-175, REQ-176); deploy cadence (REQ-374, REQ-399); Form D dropped (REQ-461). Several "done" items still carry `Test: GAP`.

## 10. What is open, in order

Order set by the owner Dec 2: (1) handoff to the Claude Code project (this file and the requirements file), (2) CI and deploy of `r50-hotfix2` from the new project, (3) the Quo webhook fix, then the rest.

1. Deploy r50-hotfix2 (migrations 5470 to 5476, dispute pack, calendar invites, Admin alerts, car-swap pricing): REQ-037, REQ-293, REQ-322, REQ-541.
2. Quo webhook re-enabled with a delivery monitor and backfill (queue doc section 37).
3. Urgent: staff extensions (REQ-132, REQ-543 to REQ-547), renters who cannot sign the agreement (REQ-579), hiring pipeline and AI scoring (REQ-244, REQ-503), indexing drop and Search Console errors (REQ-167, REQ-185, REQ-592, REQ-612), live chat on the server AI (REQ-425), listing photos (REQ-001, REQ-002, REQ-004, REQ-005, REQ-144), Google API spend with no images (queue doc section 27), card processor (REQ-292).
4. Booking and money flow: REQ-007, REQ-009, REQ-190, REQ-227, REQ-256, REQ-257, REQ-470, REQ-570, REQ-575, REQ-609.
5. Owners: REQ-033, REQ-223, REQ-303, REQ-362, REQ-467, REQ-550, REQ-551.
6. Sales and leads: REQ-496, REQ-562, REQ-568, REQ-581, REQ-583, REQ-614, central inbox (queue doc section 29).
7. SEO rebuild to the full spec: every service and synonym x years 2005 to 2027 x make x model x every Ontario neighbourhood; trims listed on the page, not as pages; other provinces, the USA and Mexico one page each; the full section list (performance, fuel or EV, tires, upkeep, features, fit tool, photos, market, area, our services, human write-ups with charts). Exact indexing count first (REQ-076 to REQ-078, REQ-103, REQ-170, REQ-210, REQ-214, REQ-517, REQ-572, REQ-591, REQ-594).
8. Native app on the App Store and Google Play, ranked high at launch (REQ-084, REQ-291, REQ-596). The website must be right first (REQ-229).
9. Later: role agents for escalations, Growth operator portal, tracker dashboard, parts sourcing tool, 3D car models (REQ-125, REQ-212, REQ-340; queue doc sections 11 to 14).

The weekly Admin call deck lists every not-done REQ from `docs/owner/requirements.json`.

## 11. Known bugs (Dec 4)

Each has a REQ or a queue doc section; fix the cause, add a test.

- Quo webhook disabled after failed deliveries: calls and texts do not reach the site (queue doc section 37).
- Some renters cannot finish signing: the signature stays on "Saving" (REQ-579, REQ-371, REQ-373).
- AI interviews: few complete; scoring waits on a free AI allowance (REQ-244, REQ-260).
- Indexed pages fell from about 3M to 300K around Nov 16; 404s, sitemap errors (REQ-167, REQ-185, REQ-612).
- Listing photos: wrong order, mixed backgrounds, Gemini renders failing while API spend continues (REQ-001 to REQ-005, REQ-144).
- Editing an offer re-prices it and drops manual amounts; charge changes do not flow into the offer (REQ-389, REQ-570).
- Sent insurer invoices cannot be revised; totals can differ from the booking; View PDF shows an old invoice (REQ-600, REQ-609).
- Booking page repeats checklists and coverage cards; cents left as owing from rounding (queue doc section 20).
- Visitor map projection is wrong; visitor counts include bots (REQ-062, REQ-407).
- Calls work in the Customer service portal but not in Sales (queue doc section 2).
- Phone alerts keep switching off (REQ-295, REQ-557). Server busy and bad gateway errors (REQ-123, REQ-561).
- Private files open on api.carmacars.ca with 5-minute links (REQ-126, queue doc section 17).
- Lists not newest first in several portals (REQ-109).
- Owner portal numbers still wrong in places (REQ-467).
- Additional drivers stepper and booking date picker (REQ-179, REQ-422).
- Insurer emails from the Blind Spot address bounce (REQ-136).

## 12. Waiting on the owner

- Airwallex account verification and API keys (REQ-292).
- Stripe appeal and the remaining dispute packs (REQ-290, REQ-301).
- Website addresses and referral terms for 01 Motors and Sauga City Rentals.
- Holiday sale numbers: discount, reward amount, end date.
- Deposit decisions listed in the Rental Desk.
- RentalCover affiliate sign-up (REQ-220).
- Google Play and Apple developer clicks for the app (REQ-291).
- Every click is on the laptop list, `docs/owner/laptop.md`, taken to the last step first (REQ-286).

## 13. Where to find more

| Need | File |
|---|---|
| Every rule with the owner's words | `docs/owner/requirements.md` |
| Routes, screens, data | `docs/blueprint/00-overview.md` to `15-test-plan.md`, `docs/data-model.md`, `docs/permissions.md` |
| Notifications contract | `docs/blueprint/12-notifications.md` |
| SEO plan and audits | `docs/blueprint/14-seo.md`, `docs/seo/` |
| Apps | `docs/apps/`, `docs/decisions/0002-native-apps-plan.md` |
| Hosting and outages | `docs/hosting/`, `docs/runbook-outage.md`, `docs/backups.md` |
| Design | `docs/style-guide.md` |
| Engineering | `docs/engineering-rules.md`, `CLAUDE.md` |
