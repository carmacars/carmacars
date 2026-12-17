# Portal simplify (REQ-152, Nov 28)

The owner: "A lot of the portals are super overbuilt with very redundant pages within them, and it's just extremely
confusing and hard to find what you're looking for within the portals. Not just in the admin, but across staff as well."

Method: every portal's pages were listed from its nav definitions (`features/admin/AdminNav.tsx`, `features/admin/hubs.ts`,
`features/staff/nav.ts`, `features/owner/menu.ts`, `features/investor/menu.ts`, `features/portal/menu.ts`), then each page
was read for what it shows. A page went when another page shows the same records with the same actions.

## Removed or merged

| Portal | Before | Same as | After |
| --- | --- | --- | --- |
| Admin | People > Owners > **Leads** (`/admin/owners?view=leads`) | The same lead list component as All leads, type fixed to owner | Tab gone; the address redirects to `/admin/sales-leads?type=owner` (All leads, Owner chip), filters kept |
| Staff (cs, sales) | Owners > **Leads** (`/staff/owner-leads`) | The same lead list as Leads > All leads, type fixed to owner | Tab gone; redirects to `/staff/sales-leads?type=owner` |
| Staff (cs, sales) | Owners > **Owner and buyer leads** (`/staff/leads`) | Owner program leads, buyer leads ("Find me this car") and enquiries are all in All leads (migration 0950 reads every `app.leads` row); owner applications and their onboarding steps are on Owners > Owner pipeline | Tab gone; redirects to `/staff/sales-leads`, or to the Owner pipeline for the staff emails' application links (`?application=`) |

Links that pointed at the removed pages now point at their new home: To do tasks of type owner intake and owner document
check open the Owner pipeline, enquiry and lost property tasks open Leads (`features/va/tasks.ts`); Data health's staff
link for `/admin/leads` opens Renters > Leads (`/staff/game-leads`); the caller's helper links (`features/caller/model.ts`).

Nothing a person used is lost: every lead stays on All leads with the same claim, call, text and outcome actions, and the
new Lead type chips on All leads (All, Renters, Owners, Partners; `features/sales-leads/LeadList.tsx`) give the owner-only view. Staff Owners went from 7 tabs to 5; Admin Owners from 6 to 5.

## Checked and kept (one job each)

- Admin Renters > Leads (`/admin/renters?tab=leads`) and staff Renters > Leads (`/staff/game-leads`): besides the new renter
  leads they hold the expired offers, the contacts typed into forms and the discount game leads, which All leads does not.
- Admin Insurance in Bookings and in Money > Insurers: one page, two menu links on purpose (REQ-145).
- Payments > Deposits and Deposit reviews: the money held, and the release decisions; different jobs.
- Leads > Mine: a filter of All leads shown as a tab (same address, `?mine=1`), not a second page.
- Renter, owner and investor portals: already one page per job (r27); no change.

## Second pass (Nov 28, REQ-152 "do the real pass")

Method: every nav item of every portal listed from `features/admin/nav-groups.ts` (Admin menu), `features/admin/hubs.ts`
(page groups and section rows), `features/staff/nav.ts` (staff menus per function), `features/owner/menu.ts`,
`features/investor/menu.ts`, `features/portal/menu.ts`; each page's header read for what it shows. Targets, enforced by
`web/src/features/admin/nav-targets.test.ts` over the nav definitions (all 31 sets of staff functions): no page listed in
two places, no page group of one tab, no section row of one item, no "More" link, at most 7 top items (one or two
functions plus My team), at most 7 links a group, Admin rows at most 5 (the Nov 2 rule), every page reachable by every
function it names, the same groups in Admin and the matching staff portals.

No address was removed in this pass: every page keeps its address, so no new redirect is needed; the redirects of the
first pass stay. Ctrl+K still lists every page (`features/admin/jumpPages.ts` reads the groups).

### Counts (top items / links in groups and rows / pages listed twice)

| Portal | Before | After |
| --- | --- | --- |
| Admin | 7 top items; 24 row items; the Insurers group in two places (Bookings and Money); largest groups Team 12 tabs, Payments 11 | 7 top items; 25 row items; 0 pages in two places; largest group Payments 8 tabs |
| Customer service | 4 top; group 5 links (Requests, Visitors, Messages, Check-in visits, More customer service) + 5 section items; Messages and Check-in visits listed twice | 4 top; group 7 links, no More; 0 twice |
| Sales | 4 top; group 5 links (incl. My sales, More sales) + 4 section items; My sales listed twice (Sales and Me) | 4 top; group 5 links; 0 twice |
| Fleet | 4 top; group 5 links (Field jobs, Fleet map, Checks, Maintenance, More fleet) + 5 section items; 4 pages listed twice; Owners, Owner pipeline and Government forms had no link | 4 top; group 6 links; 0 twice; Owners reachable |
| Finance | 4 top; group 5 links + 5 section items; Money 15 tabs; Maintenance and expenses only behind More | 4 top; group 6 links; Money 12 tabs, Deposits 3 |
| Field work | 2 top; 4 links; Me 5 | unchanged |
| Manager | My team, one link | unchanged (a one-link group shows as one link) |
| Lead generator | Sales > More sales > Owners > Owners I found | Sales > Owners > Owners I found |
| Owner | 6 menu links | unchanged |
| Renter | 4 menu links | unchanged |
| Investor | 6 menu links | unchanged |

### Admin: every item, decision and reason

| Before | Decision | After | Reason |
| --- | --- | --- | --- |
| Today: To do, Overview, Staff tasks, Visitors | keep | same | four different jobs |
| Bookings: Bookings, Requests and offers, Calendar, Insurance, Reviews, Damage and claims | keep | same | the day's trip work; Insurance stays here (REQ-145) |
| Money > Insurers (Replacements, Rates, Invoices) | remove from Money | Bookings > Insurance | the same group was in the menu twice |
| Money > Payments: 11 tabs | split | Payments (By day, All payments, Refunds, Disputes, Reconciliation, Unlinked Stripe, Tips, Gift cards) and Deposits (Deposits, Deposit reviews, Countdowns) | the money held, its release decisions and the hold countdowns are one job; the addresses are the same (`/admin/money?tab=deposits`, `/admin/deposit-reviews`, `/admin/money?tab=countdowns`) |
| Money: Owner money, Tolls and tickets, Company | keep | same | |
| Cars > Vehicles: All cars, Fleet tracking, Calendar sync, Ownership documents | merge Calendar sync | Vehicles: All cars, Fleet tracking, Ownership documents; Listings: Listings, Similar cars, Calendar sync | Calendar sync is a listing tool; staff had it under Listings |
| Cars: Listings, Field jobs, Maintenance, Check-in visits | keep | same | |
| People > Owners: Applications, Owners, Owner forms, Paid and signed, Owner rewards | merge Owner pipeline in | + Owner pipeline | the owners' step after Applications; it sat in Marketing; staff have it under Owners |
| Marketing > Owner recruitment (Recruitment, Owner pipeline) | split | Recruitment is the Owner recruitment item of Sales and marketing; Owner pipeline to Owners | a group of two jobs for two areas |
| People > Renters: Renters, Leads, All leads, Sales team, Unanswered, Lead generators, Call flags | split | Renters: Renters, Unanswered. Sales and marketing > Leads: All leads, Renter leads, Sales team, Lead generators, Call flags | leads and the Sales team's work were three levels deep under Renters, next to two lists both called Leads |
| People > Team: 12 tabs | split | Team: Staff and roles, Hiring, Schedules, Timesheet, Shift claims, KPIs, Staff rewards. Meetings and Academy: Townhall, Admin call, Academy. Settings > Portals: Portals and view as, Demo portals | the staff and their work, the weekly calls and training, and two rarely used tools |
| People > Partners (Rental, Referral), People > Investors | merge | Partners and investors: Rental partners, Referral partners, Investors | the People row keeps five items |
| Marketing (Marketplace, Ads, Channels, Owner recruitment) | rename, add Leads | Sales and marketing: Leads, Marketplace, Ads, Channels, Owner recruitment | the leads with the marketing that brings them |
| Settings: Settings, Logs, Bug reports, Self-healing, Company documents | merge | Settings, Logs, Site health (Bug reports, Self-healing), Portals, Company documents | settings and rarely used tools in one place |

### Staff: every item, decision and reason (Admin's groups applied to each matching role)

| Before | Decision | After | Reason |
| --- | --- | --- | --- |
| Each role: up to 4 shortcut links plus "More ..." landing on the section's first other page | remove More | the role's group lists its section's items | the shortcuts repeated the section row, and More opened a page with no clue why |
| Requests (cs) / Requests and offers (sales); Chauffeur a page in two sections | merge | Requests and offers: Requests and offers, Chauffeur | as Admin (Chauffeur is a tab of Requests and offers) |
| CS Messages link and Renters > Messages | merge | Renters: Messages, Unanswered, Review requests | the same page twice |
| Leads: All leads, Mine; Renters > Leads (game leads) | merge | Leads: All leads, Mine, Renter leads | every lead in one place, as Admin |
| CS Check-in visits link; Fleet Checks > Check-in visits, Add old photos | split out | Check-in visits group (Check-in visits, Add old photos) for cs and Fleet; Checks: Daily checks, Photo reviews, Deposit reviews | as Admin's Cars > Check-in visits; listed once |
| Fleet map: Fleet link and a Fleet section page | merge | Field jobs: Jobs, Fleet map, Field hours, Close ended trips, Calls and texts | the same page twice; it is the jobs' map |
| Fleet Maintenance link and Maintenance and expenses group | merge | Maintenance and expenses | the same page twice |
| Owners group tabs for Fleet (Owners, Owner pipeline, Government forms) with no link | add | Fleet > Owners | the pages were unreachable from Fleet's menu |
| Listings action "Add a car" (Fleet) and Owners action "Add a car for an owner" | merge | one action, on Owners | the same page twice |
| Finance Money: 15 tabs | split | Money (12), Deposits (Deposits, Deposit reviews, Countdowns) | as Admin |
| Finance: Maintenance and expenses only behind More finance | link | Finance > Maintenance and expenses | |
| Sales My sales link and Me > My numbers > My sales | remove from Sales | Me > My numbers | the same page twice |
| Sales Renters group (only game leads) | remove | Leads > Renter leads | a group of one page |
| Bookings, Me, To do | keep | same | |
| A role group left with one link (Sales for a person who also holds customer service) | rename | shows as that link (Marketing) | a group named Sales that opens Marketing was confusing |

### Checked and kept (second pass)

- Payments By day and All payments: by method per day against the full list with filters; different views a Finance person uses daily.
- Payments Reconciliation (processor payouts) and Company > Finance (the bank lines): different sources.
- Ads Social drafts (`features/ads/social`, the week's drafts) and Content calendar (`social_calendar`, the month plan): two
  generators of social posts. Merging them needs a data change, not a menu change; suggested for a later release.
- Staff Deposit reviews for Finance (`/staff/deposit-reviews`) and for Fleet (`?view=fleet`): one page, a view per role.
- Owner, renter and investor portals: one page per job already; their menus pass the same test (at most 7, no page under two links).

## Guides

`va/your-workday` (the menu table: Owners and Sales no longer list Owner and buyer leads; those leads are in Leads, chip Owners).
Second pass: `admin/getting-around-admin` (the menu table), `va/your-workday` (the menu and the table), and every guide path that
named a moved page (More ..., Money > Insurers, Marketing > Owner pipeline, People > Investors, Portals and view as, Countdowns,
Deposit reviews, Calendar sync, Team > Academy and Townhall, Settings > Self-healing).

## After: every portal's pages (second pass, generated from the nav definitions)

### Admin menu
- **Today**: To do (/admin), Overview (/admin/overview), Staff tasks (/admin/tasks), Visitors (/admin/visitors)
- **Bookings**: Bookings (/admin/bookings), Requests and offers (/admin/requests), Calendar (/admin/calendar), Insurance (/admin/insurance-replacements), Reviews (/admin/reviews), Damage and claims (/admin/damages?tab=damage)
- **Cars**: Cars (/admin/vehicles)
- **People**: People (/admin/applications)
- **Sales and marketing**: Sales and marketing (/admin/sales-leads)
- **Money**: Money (/admin/money?tab=day)
- **Settings**: Settings (/admin/settings)

### Admin sections (the row on top, then each group's tabs)
- **Cars**
  - Vehicles: All cars (/admin/vehicles), Fleet tracking (/admin/vehicles/tracking), Ownership documents (/admin/ownership-documents)
  - Listings: Listings (/admin/listings), Similar cars (/admin/similar-cars), Calendar sync (/admin/calendar-sync)
  - Field jobs (/admin/field-jobs)
  - Maintenance (/admin/maintenance)
  - Check-in visits: Check-in visits (/admin/check-ins), Add old photos (/admin/old-photos)
- **People**
  - Owners: Applications (/admin/applications), Owners (/admin/owners), Owner forms (/admin/owner-forms), Paid and signed (/admin/owners?view=checklist), Owner pipeline (/admin/marketing/owner-pipeline), Owner rewards (/admin/owners/rewards)
  - Renters: Renters (/admin/renters?tab=renters), Unanswered (/admin/unanswered)
  - Team: Staff and roles (/admin/settings/staff), Hiring (/admin/hiring), Schedules (/admin/schedules), Timesheet (/admin/timesheet), Shift claims (/admin/shift-claims), KPIs (/admin/kpis), Staff rewards (/admin/staff/rewards)
  - Meetings and Academy: Townhall (/admin/townhall), Admin call (/admin/admin-call), Academy (/admin/academy)
  - Partners and investors: Rental partners (/admin/partners), Referral partners (/admin/referral-partners), Investors (/admin/investors)
- **Sales and marketing**
  - Leads: All leads (/admin/sales-leads), Renter leads (/admin/renters?tab=leads), Sales team (/admin/sales-leads?tab=team), Lead generators (/admin/lead-generators), Call flags (/admin/call-flags)
  - Marketplace (/admin/marketing/marketplace)
  - Ads: Ad listings (/admin/marketing/listings), Posted ads (/admin/marketing/ads), Social drafts (/admin/marketing/social), Content calendar (/admin/marketing/calendar)
  - Channels: Listing channels (/admin/marketing/channels), Bookings by channel (/admin/marketing/report), Event pages (/admin/marketing/events), SEO (/admin/marketing/seo), Email campaigns (/admin/marketing/emails)
  - Owner recruitment (/admin/marketing/recruit)
- **Money**
  - Payments: By day (/admin/money?tab=day), All payments (/admin/money?tab=payments), Refunds (/admin/money?tab=refunds), Disputes (/admin/money?tab=disputes), Reconciliation (/admin/money?tab=reconciliation), Unlinked Stripe (/admin/money?tab=stripe), Tips (/admin/money?tab=tips), Gift cards (/admin/money?tab=gift)
  - Deposits: Deposits (/admin/money?tab=deposits), Deposit reviews (/admin/deposit-reviews), Countdowns (/admin/money?tab=countdowns)
  - Owner money: Invoices (/admin/owner-money?tab=invoices), Debits (/admin/owner-money?tab=debits), Statements (/admin/owner-money?tab=statements), Payouts (/admin/owner-money?tab=payouts)
  - Tolls and tickets (/admin/tolls)
  - Company: Finance (/admin/finance), Monthly statements (/admin/reports), Company model (/admin/money/model), Expenses (/admin/expenses), Commissions (/admin/money/commissions), Payroll (/admin/money/field-pay), Kickbacks and repairs (/admin/money/kickbacks)
- **Settings**
  - Settings (/admin/settings)
  - Logs: Emails (/admin/logs?tab=emails), Blocked addresses (/admin/logs?tab=blocked), Changes (/admin/logs?tab=changes), Data access (/admin/logs?tab=access)
  - Site health: Bug reports (/admin/bug-reports), Self-healing (/admin/self-healing)
  - Portals: Portals and view as (/admin/portals), Demo portals (/admin/demo)
  - Company documents (/admin/company-documents)
- **Bookings menu groups**: Insurers: Replacements (/admin/insurance-replacements), Rates (/admin/insurers?tab=rates), Invoices (/admin/insurers?tab=invoices); Damage and claims: Damage (/admin/damages?tab=damage), Incidents (/admin/damages?tab=incidents), Claims (/admin/damages?tab=claims)

### Staff menu per function (one function held)
- **cs**: To do (To do); Customer service (Requests and offers, Visitors, Renters, Leads, Owners, Listings, Check-in visits); Bookings (Bookings); Me (Me)
- **sales**: To do (To do); Sales (Requests and offers, Visitors, Leads, Owners, Marketing); Bookings (Bookings); Me (Me)
- **fleet**: To do (To do); Fleet (Field jobs, Checks, Check-in visits, Maintenance and expenses, Listings, Owners); Bookings (Bookings); Me (Me)
- **finance**: To do (To do); Finance (Money, Deposits, Owner money, Tolls and tickets, Turo trips, Maintenance and expenses); Bookings (Bookings); Me (Me)
- **field**: Field work (Today, My shifts, My pay, Training); Me (Me)

### Staff sections (functions in brackets)
- **To do**
  - To do (/staff) [cs fleet finance sales]
  - Today at a glance (/staff/today) [cs fleet finance sales]
- **Customer service**
  - Requests and offers: Requests and offers (/staff/requests) [cs sales], Chauffeur (/staff/chauffeur) [cs sales]
  - Visitors (/staff/visitors) [cs]
  - Renters: Messages (/staff/messages) [cs], Unanswered (/staff/unanswered) [cs], Review requests (/staff/review-requests) [cs]
  - Leads: All leads (/staff/sales-leads) [cs sales], Mine (/staff/sales-leads?mine=1) [cs sales], Renter leads (/staff/game-leads) [cs sales]
  - Owners: Owners (/staff/owners) [cs fleet], Owner pipeline (/staff/owner-pipeline) [cs sales fleet], Owners I found (/staff/my-owner-leads) [sales], Owner forms (/staff/owner-forms) [cs], Government forms (/staff/government-forms) [fleet]
  - Listings: Listings (/staff/listings) [cs fleet], Similar cars (/staff/similar-cars) [cs fleet], Calendar sync (/staff/calendar-sync) [fleet], Add-ons (/staff/addons) [fleet], Ownership documents (/staff/ownership-documents) [cs fleet]
  - Check-in visits: Check-in visits (/staff/check-ins) [fleet cs], Add old photos (/staff/old-photos) [fleet cs]
- **Sales**
  - Requests and offers: Requests and offers (/staff/requests) [cs sales], Chauffeur (/staff/chauffeur) [cs sales]
  - Visitors (/staff/visitors) [sales]
  - Leads: All leads (/staff/sales-leads) [cs sales], Mine (/staff/sales-leads?mine=1) [cs sales], Renter leads (/staff/game-leads) [cs sales]
  - Owners: Owners (/staff/owners) [cs fleet], Owner pipeline (/staff/owner-pipeline) [cs sales fleet], Owners I found (/staff/my-owner-leads) [sales], Owner forms (/staff/owner-forms) [cs], Government forms (/staff/government-forms) [fleet]
  - Marketing (/staff/marketing) [sales]
- **Fleet**
  - Field jobs: Jobs (/staff/fleet) [fleet], Fleet map (/staff/fleet/map) [fleet], Field hours (/staff/field-hours) [fleet], Close ended trips (/staff/past-trips) [fleet], Calls and texts (/staff/fleet/calls) [fleet]
  - Checks: Daily checks (/staff/checks) [fleet], Photo reviews (/staff/reviews) [fleet], Deposit reviews (/staff/deposit-reviews?view=fleet) [fleet]
  - Check-in visits: Check-in visits (/staff/check-ins) [fleet cs], Add old photos (/staff/old-photos) [fleet cs]
  - Maintenance and expenses: Maintenance (/staff/maintenance) [fleet finance], Expenses (/staff/expenses) [fleet finance]
  - Listings: Listings (/staff/listings) [cs fleet], Similar cars (/staff/similar-cars) [cs fleet], Calendar sync (/staff/calendar-sync) [fleet], Add-ons (/staff/addons) [fleet], Ownership documents (/staff/ownership-documents) [cs fleet]
  - Owners: Owners (/staff/owners) [cs fleet], Owner pipeline (/staff/owner-pipeline) [cs sales fleet], Owners I found (/staff/my-owner-leads) [sales], Owner forms (/staff/owner-forms) [cs], Government forms (/staff/government-forms) [fleet]
- **Finance**
  - Money: To handle (/staff/money) [finance], Finance (/staff/finance) [finance], By day (/staff/money?tab=day) [finance], All payments (/staff/money?tab=payments) [finance], Refunds (/staff/money?tab=refunds) [finance], Reconciliation (/staff/money?tab=reconciliation) [finance], Unlinked Stripe (/staff/money?tab=stripe) [finance], Gift cards (/staff/money?tab=gift) [finance], Partner invoices (/staff/money?tab=partners) [finance], Kickbacks and repairs (/staff/money?tab=kickbacks) [finance], Field spending (/staff/field-spending) [finance], Insurance replacements (/staff/insurance-replacements) [finance]
  - Deposits: Deposits (/staff/money?tab=deposits) [finance], Deposit reviews (/staff/deposit-reviews) [finance], Countdowns (/staff/money?tab=countdowns) [finance]
  - Owner money: Invoices (/staff/owner-money?tab=invoices) [finance], Statements (/staff/owner-money?tab=statements) [finance], Rental partners (/staff/partners) [finance], Referral partners (/staff/referral-partners) [finance]
  - Tolls and tickets (/staff/tolls) [finance]
  - Turo trips (/staff/turo) [finance]
  - Maintenance and expenses: Maintenance (/staff/maintenance) [fleet finance], Expenses (/staff/expenses) [fleet finance]
- **Bookings**
  - Bookings (/staff/bookings) [cs fleet finance sales]
  - Calendar (/staff/calendar) [cs fleet finance sales]
  - Find a car (/staff/cars) [cs fleet finance sales]
  - Find a renter (/staff/renters) [cs fleet finance]
  - Card coverage (/staff/card-coverage) [cs fleet finance sales]
- **Me**
  - My numbers: Scorecard (/staff/scorecard) [cs fleet finance sales], My sales (/staff/my-sales) [cs fleet finance sales], My rewards (/staff/rewards) [cs fleet finance sales], My recruits (/staff/recruits) [sales], Do sales too (/staff/sales-start) [finance]
  - Hours: My hours (/staff/hours) [cs fleet finance], Schedule (/staff/schedule) [cs fleet finance sales], Timesheet (/staff/timesheet) [finance], Payroll (/staff/payroll) [finance]
  - Townhall (/staff/townhall) [cs fleet finance sales field]
  - Academy: Academy (/staff/academy) [cs fleet finance sales field], Demo portals (/staff/demo) [cs fleet finance sales field]
  - My sales (/staff/field/sales) [field]
  - Referrals (/staff/field/referrals) [field]
  - Profile (/staff/field/profile) [field]
  - My bug reports (/staff/bug-reports) [cs fleet finance sales]

### Staff actions (buttons)
- Send an offer (/staff/offers/new) on /staff/requests
- New quote (/staff/quotes/new) on /staff/requests
- Add a rental (/staff/bookings/new) on /staff/bookings
- Insurance replacements (/staff/insurance-replacements) on /staff/bookings
- Add a rental (/staff/field/rentals/new) on /staff/field/sales

### Owner
- Menu: Home (/owner), Cars (/owner/vehicles), Money (/owner/money), Documents (/owner/documents), Rewards (/owner/rewards), Account (/owner/account)
- Cars tabs: Your cars, Bookings
- Money tabs: Statements, Payouts, Invoices
- Account tabs: Profile, Banking, Notifications

### Investor
- Menu: Home (/investor), Live sheets (/investor/model), Documents (/investor/documents), Updates (/investor/updates), Investor deck (/investor/deck), Account (/investor/profile)
- Documents tabs: Statements, Documents to sign, Your files, Business documents

### Renter
- Menu: Trips (/account), Documents (/account/documents), Rewards (/account/rewards), Account (/account/profile)
- Account tabs: Profile, Notifications

### Field work and lead generators
- Field work is the staff portal's Field work group above (Today, My shifts, My pay, Training) and its Me items.
- A lead generator works in the staff portal: Sales > Owners > Owners I found (`/staff/my-owner-leads`); Admin sees them on
  Sales and marketing > Leads > Lead generators (second pass).
