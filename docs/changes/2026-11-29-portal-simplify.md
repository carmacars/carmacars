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

## Guides

`va/your-workday` (the menu table: Owners and Sales no longer list Owner and buyer leads; those leads are in Leads, chip Owners).

## After: every portal's pages

### Admin sections
- **Cars**
  - Vehicles: All cars (/admin/vehicles), Fleet tracking (/admin/vehicles/tracking), Calendar sync (/admin/calendar-sync), Ownership documents (/admin/ownership-documents)
  - Listings: Listings (/admin/listings), Similar cars (/admin/similar-cars)
  - Field jobs (/admin/field-jobs)
  - Maintenance (/admin/maintenance)
  - Check-in visits: Check-in visits (/admin/check-ins), Add old photos (/admin/old-photos)
- **People**
  - Owners: Applications (/admin/applications), Owners (/admin/owners), Owner forms (/admin/owner-forms), Paid and signed (/admin/owners?view=checklist), Owner rewards (/admin/owners/rewards)
  - Partners: Rental partners (/admin/partners), Referral partners (/admin/referral-partners)
  - Renters: Renters (/admin/renters?tab=renters), Leads (/admin/renters?tab=leads), All leads (/admin/sales-leads), Sales team (/admin/sales-leads?tab=team), Unanswered (/admin/unanswered), Lead generators (/admin/lead-generators), Call flags (/admin/call-flags)
  - Team: Staff and roles (/admin/settings/staff), Academy (/admin/academy), Hiring (/admin/hiring), Portals and view as (/admin/portals), Timesheet (/admin/timesheet), Townhall (/admin/townhall), Admin call (/admin/admin-call), Demo portals (/admin/demo), Schedules (/admin/schedules), KPIs (/admin/kpis), Staff rewards (/admin/staff/rewards), Shift claims (/admin/shift-claims)
  - Investors (/admin/investors)
- **Marketing**
  - Marketplace (/admin/marketing/marketplace)
  - Ads: Ad listings (/admin/marketing/listings), Posted ads (/admin/marketing/ads), Social drafts (/admin/marketing/social), Content calendar (/admin/marketing/calendar)
  - Channels: Listing channels (/admin/marketing/channels), Bookings by channel (/admin/marketing/report), Event pages (/admin/marketing/events), SEO (/admin/marketing/seo), Email campaigns (/admin/marketing/emails)
  - Owner recruitment: Recruitment (/admin/marketing/recruit), Owner pipeline (/admin/marketing/owner-pipeline)
- **Money**
  - Payments: By day (/admin/money?tab=day), Countdowns (/admin/money?tab=countdowns), All payments (/admin/money?tab=payments), Refunds (/admin/money?tab=refunds), Deposits (/admin/money?tab=deposits), Deposit reviews (/admin/deposit-reviews), Disputes (/admin/money?tab=disputes), Reconciliation (/admin/money?tab=reconciliation), Unlinked Stripe (/admin/money?tab=stripe), Tips (/admin/money?tab=tips), Gift cards (/admin/money?tab=gift)
  - Owner money: Invoices (/admin/owner-money?tab=invoices), Debits (/admin/owner-money?tab=debits), Statements (/admin/owner-money?tab=statements), Payouts (/admin/owner-money?tab=payouts)
  - Tolls and tickets (/admin/tolls)
  - Company: Finance (/admin/finance), Monthly statements (/admin/reports), Company model (/admin/money/model), Expenses (/admin/expenses), Commissions (/admin/money/commissions), Payroll (/admin/money/field-pay), Kickbacks and repairs (/admin/money/kickbacks)
  - Insurers: Replacements (/admin/insurance-replacements), Rates (/admin/insurers?tab=rates), Invoices (/admin/insurers?tab=invoices)
- **Settings**
  - Settings (/admin/settings)
  - Logs: Emails (/admin/logs?tab=emails), Blocked addresses (/admin/logs?tab=blocked), Changes (/admin/logs?tab=changes), Data access (/admin/logs?tab=access)
  - Bug reports (/admin/bug-reports)
  - Self-healing (/admin/self-healing)
  - Company documents (/admin/company-documents)

### Staff menu groups
- **To do**: [section todo]
- **Customer service**: Requests (/staff/requests), Visitors (/staff/visitors), Messages (/staff/messages), Check-in visits (/staff/check-ins), [section cs]
- **Sales**: Requests and offers (/staff/requests), Visitors (/staff/visitors), Marketing (/staff/marketing), My sales (/staff/my-sales), [section sales]
- **Fleet**: Field jobs (/staff/fleet), Fleet map (/staff/fleet/map), Checks (/staff/checks), Maintenance (/staff/maintenance), [section fleet]
- **Finance**: Money (/staff/money), Owner money (/staff/owner-money?tab=invoices), Tolls and tickets (/staff/tolls), Turo trips (/staff/turo), [section finance]
- **Field work**: Today (/staff/field), My shifts (/staff/field/shifts), My pay (/staff/field/pay), Training (/staff/field/training)
- **Bookings**: [section bookings]
- **Me**: [section me]

### Staff sections
- **To do**
  - To do (/staff) [cs fleet finance sales]
  - Today at a glance (/staff/today) [cs fleet finance sales]
- **Customer service**
  - Leads: All leads (/staff/sales-leads), Mine (/staff/sales-leads?mine=1)
  - Renters: Messages (/staff/messages), Unanswered (/staff/unanswered), Review requests (/staff/review-requests), Leads (/staff/game-leads)
  - Owners: Owners (/staff/owners), Owner pipeline (/staff/owner-pipeline), Owners I found (/staff/my-owner-leads), Owner forms (/staff/owner-forms), Government forms (/staff/government-forms)
  - Listings: Listings (/staff/listings), Similar cars (/staff/similar-cars), Calendar sync (/staff/calendar-sync), Add-ons (/staff/addons), Ownership documents (/staff/ownership-documents)
  - Chauffeur (/staff/chauffeur) [cs]
- **Sales**
  - Leads: All leads (/staff/sales-leads), Mine (/staff/sales-leads?mine=1)
  - Renters: Messages (/staff/messages), Unanswered (/staff/unanswered), Review requests (/staff/review-requests), Leads (/staff/game-leads)
  - Owners: Owners (/staff/owners), Owner pipeline (/staff/owner-pipeline), Owners I found (/staff/my-owner-leads), Owner forms (/staff/owner-forms), Government forms (/staff/government-forms)
  - Chauffeur (/staff/chauffeur) [sales]
- **Fleet**
  - Field jobs: Jobs (/staff/fleet), Field hours (/staff/field-hours), Close ended trips (/staff/past-trips), Calls and texts (/staff/fleet/calls)
  - Fleet map (/staff/fleet/map) [fleet]
  - Checks: Daily checks (/staff/checks), Photo reviews (/staff/reviews), Deposit reviews (/staff/deposit-reviews?view=fleet), Check-in visits (/staff/check-ins), Add old photos (/staff/old-photos)
  - Maintenance and expenses: Maintenance (/staff/maintenance), Expenses (/staff/expenses)
  - Listings: Listings (/staff/listings), Similar cars (/staff/similar-cars), Calendar sync (/staff/calendar-sync), Add-ons (/staff/addons), Ownership documents (/staff/ownership-documents)
- **Finance**
  - Money: To handle (/staff/money), Finance (/staff/finance), Countdowns (/staff/money?tab=countdowns), Deposit reviews (/staff/deposit-reviews), By day (/staff/money?tab=day), All payments (/staff/money?tab=payments), Refunds (/staff/money?tab=refunds), Deposits (/staff/money?tab=deposits), Reconciliation (/staff/money?tab=reconciliation), Unlinked Stripe (/staff/money?tab=stripe), Gift cards (/staff/money?tab=gift), Partner invoices (/staff/money?tab=partners), Kickbacks and repairs (/staff/money?tab=kickbacks), Field spending (/staff/field-spending), Insurance replacements (/staff/insurance-replacements)
  - Owner money: Invoices (/staff/owner-money?tab=invoices), Statements (/staff/owner-money?tab=statements), Rental partners (/staff/partners), Referral partners (/staff/referral-partners)
  - Tolls and tickets (/staff/tolls) [finance]
  - Turo trips (/staff/turo) [finance]
  - Maintenance and expenses: Maintenance (/staff/maintenance), Expenses (/staff/expenses)
- **Bookings**
  - Bookings (/staff/bookings) [cs fleet finance sales]
  - Calendar (/staff/calendar) [cs fleet finance sales]
  - Find a car (/staff/cars) [cs fleet finance sales]
  - Find a renter (/staff/renters) [cs fleet finance]
  - Card coverage (/staff/card-coverage) [cs fleet finance sales]
- **Me**
  - My numbers: Scorecard (/staff/scorecard), My sales (/staff/my-sales), My rewards (/staff/rewards), My recruits (/staff/recruits), Do sales too (/staff/sales-start)
  - Hours: My hours (/staff/hours), Schedule (/staff/schedule), Timesheet (/staff/timesheet), Payroll (/staff/payroll)
  - Townhall (/staff/townhall) [cs fleet finance sales field]
  - Academy: Academy (/staff/academy), Demo portals (/staff/demo)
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
- A lead generator works in the staff portal: Owners > Owners I found (`/staff/my-owner-leads`); Admin sees them on
  People > Renters > Lead generators.
