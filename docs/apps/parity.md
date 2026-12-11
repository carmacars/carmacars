# App and website parity (REQ-844)

Every page of the website (web/src/app, page.tsx) and its native screen in apps/carmacars-native. A row is done when the native screen has the page's words, images, buttons, animations and workflow, checked side by side at 375 px. Generated Dec 7 2026 from the web routes; slice threads tick their rows.

Status: native = a native screen exists (check it against the web page); todo = no native screen yet.
Count: 512 web pages, 259 with a native screen.

## Slice 1 Renter and public (133 pages)

| Web page | Native screen | Status |
| --- | --- | --- |
| / | Home tab | native |
| /[lang] |  | todo |
| /[lang]/airport-car-rental/[code] |  | todo |
| /[lang]/car-rental/[slug] |  | todo |
| /[lang]/cars/[...rest] |  | todo |
| /[lang]/events/[slug] |  | todo |
| /[lang]/t/[...seg] |  | todo |
| /about | info | native |
| /accident-help |  | todo |
| /accident-help/in/[city] |  | todo |
| /accident-help/insurer/[insurer] |  | todo |
| /account | Trips tab | native |
| /account/bookings | Trips tab | native |
| /account/bookings/[number] | trip/[number] | native |
| /account/bookings/[number]/accident-card |  | todo |
| /account/bookings/[number]/addons/pay |  | todo |
| /account/bookings/[number]/cancel |  | todo |
| /account/bookings/[number]/change |  | todo |
| /account/bookings/[number]/check-in |  | todo |
| /account/bookings/[number]/checkout | trip sign + pay | native |
| /account/bookings/[number]/condition-report |  | todo |
| /account/bookings/[number]/extend | trip extend | native |
| /account/bookings/[number]/offer |  | todo |
| /account/bookings/[number]/pay | trip pay | native |
| /account/bookings/[number]/pickup | trip checkin | native |
| /account/bookings/[number]/returned | trip checkout | native |
| /account/bookings/[number]/review |  | todo |
| /account/bookings/[number]/rideshare |  | todo |
| /account/bookings/[number]/sign | trip sign | native |
| /account/bookings/[number]/tip |  | todo |
| /account/bookings/[number]/verify | trip verify | native |
| /account/bookings/[number]/walkthrough |  | todo |
| /account/documents |  | todo |
| /account/gift-cards |  | todo |
| /account/guide |  | todo |
| /account/incident |  | todo |
| /account/notifications | settings/notifications | native |
| /account/profile |  | todo |
| /account/rewards |  | todo |
| /airport-car-rental | info | native |
| /airport-car-rental/[code] |  | todo |
| /alerts/call |  | todo |
| /body-shop |  | todo |
| /body-shop/[term]/[place] |  | todo |
| /book |  | todo |
| /book/[slug] |  | todo |
| /book/sent/[number] |  | todo |
| /buy/[[...seg]] |  | todo |
| /call/i/[token] |  | todo |
| /cancellation-policy | info | native |
| /car-rental |  | todo |
| /car-rental/[slug] |  | todo |
| /car-rental/[slug]/[place] |  | todo |
| /careers | info | native |
| /careers/[slug] |  | todo |
| /careers/[slug]/apply |  | todo |
| /careers/book/[token] |  | todo |
| /careers/book/[token]/confirm |  | todo |
| /careers/interview/[token] |  | todo |
| /careers/sales-yes/[token] |  | todo |
| /cars | Cars tab | native |
| /cars/[slug] | car/[slug] | native |
| /cars/[slug]/[...rest] |  | todo |
| /chauffeur |  | todo |
| /chauffeur/[slug] |  | todo |
| /chauffeur/request |  | todo |
| /choose-portal |  | todo |
| /compare |  | todo |
| /contact | info | native |
| /create-account |  | todo |
| /credit-card-rental-coverage |  | todo |
| /deals | info | native |
| /deals/[slug] | deal/[slug] | native |
| /delivery | info | native |
| /detailing |  | todo |
| /detailing/[term]/[place] |  | todo |
| /events |  | todo |
| /events/[slug] |  | todo |
| /faq | info | native |
| /gift-cards |  | todo |
| /gift-cards/card/[token] |  | todo |
| /guides | info | native |
| /guides/[slug] |  | todo |
| /how-it-works | info | native |
| /kiosk |  | todo |
| /link-expired |  | todo |
| /list-your-car | info | native |
| /makes |  | todo |
| /meet/[token] |  | todo |
| /my-request |  | todo |
| /notes |  | todo |
| /notes/[slug] |  | todo |
| /oauth/authorize |  | todo |
| /partners/body-shops |  | todo |
| /partners/portal/[id]/[key] |  | todo |
| /partners/rental-companies |  | todo |
| /partners/rental-companies/[intent] |  | todo |
| /partners/rental-companies/[intent]/[place] |  | todo |
| /partners/rental-companies/apply |  | todo |
| /partners/tow-trucks |  | todo |
| /pay/[token] |  | todo |
| /place-data |  | todo |
| /places/[[...page]] |  | todo |
| /privacy | info | native |
| /read-only |  | todo |
| /rent-vs-own |  | todo |
| /rent-vs-own/[make]/[model]/[year] |  | todo |
| /rent-vs-own/[make]/[model]/[year]/[city] |  | todo |
| /rent/[hub] |  | todo |
| /rental-software |  | todo |
| /requirements | info | native |
| /reset-password |  | todo |
| /returned/[token] |  | todo |
| /review/[token] |  | todo |
| /saved |  | todo |
| /services |  | todo |
| /sign-in | sign-in | native |
| /sign/agreement/[token] |  | todo |
| /sign/driver/[token] |  | todo |
| /sign/owner/[token] |  | todo |
| /t/[...seg] |  | todo |
| /terms | info | native |
| /trackers |  | todo |
| /trackers/[slug] |  | todo |
| /trackers/install |  | todo |
| /trackers/install/[place] |  | todo |
| /turo-problems |  | todo |
| /turo-problems/[slug] |  | todo |
| /two-step | two-step | native |
| /two-step/setup |  | todo |
| /unsubscribe |  | todo |
| /update-password |  | todo |
| /verify |  | todo |

## Slice 2 Admin core (34 pages)

| Web page | Native screen | Status |
| --- | --- | --- |
| /admin | To do tab (site page drawn natively) | native |
| /admin/bookings | Bookings tab (site page drawn natively) | native |
| /admin/bookings/[number] | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/bookings/[number]/accident-card | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/bookings/[number]/deposit-review | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/bookings/[number]/handover/[job] | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/bookings/[number]/report | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/bookings/[number]/rideshare | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/bookings/[number]/sign-now | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/bookings/new | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/bookings/past-trips | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/calendar | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/chat | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/inbox | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/leads | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/listings | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/listings/[id] | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/messages | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/overview | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/payments | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/renters | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/renters/[id] | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/requests | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/sales-leads | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/sales-leads/[id] | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/tasks | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/vehicles | Cars tab (site page drawn natively) | native |
| /admin/vehicles/[id] | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/vehicles/bulk-rates | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/vehicles/import-photos | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/vehicles/incident-cards | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/vehicles/new | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/vehicles/samples | /s screen: site page drawn natively, slice 2 counterparts | native |
| /admin/vehicles/tracking | /s screen: site page drawn natively, slice 2 counterparts | native |

## Slice 3 Staff (150 pages)

| Web page | Native screen | Status |
| --- | --- | --- |
| /staff | s (portal page, screen route) | native |
| /staff-restore | s (portal page, screen route) | native |
| /staff/academy | s (portal page, screen route) | native |
| /staff/academy/[path]/[section] | s (portal page, screen route) | native |
| /staff/academy/practice/[run] | s (portal page, screen route) | native |
| /staff/addons | s (portal page, screen route) | native |
| /staff/agents | s (portal page, screen route) | native |
| /staff/alerts | s (portal page, screen route) | native |
| /staff/bookings | s (portal page, screen route) | native |
| /staff/bookings/[number] | s (portal page, screen route) | native |
| /staff/bookings/[number]/accident-card | s (portal page, screen route) | native |
| /staff/bookings/[number]/deposit-review | s (portal page, screen route) | native |
| /staff/bookings/[number]/handover/[job] | s (portal page, screen route) | native |
| /staff/bookings/[number]/report | s (portal page, screen route) | native |
| /staff/bookings/[number]/rideshare | s (portal page, screen route) | native |
| /staff/bookings/[number]/sign-now | s (portal page, screen route) | native |
| /staff/bookings/new | s (portal page, screen route) | native |
| /staff/bug-reports | s (portal page, screen route) | native |
| /staff/calendar | s (portal page, screen route) | native |
| /staff/calendar-sync | s (portal page, screen route) | native |
| /staff/card-coverage | s (portal page, screen route) | native |
| /staff/cars | s (portal page, screen route) | native |
| /staff/chat | s (portal page, screen route) | native |
| /staff/chauffeur | s (portal page, screen route) | native |
| /staff/check-ins | s (portal page, screen route) | native |
| /staff/check-ins/[id] | s (portal page, screen route) | native |
| /staff/checks | s (portal page, screen route) | native |
| /staff/demo | s (portal page, screen route) | native |
| /staff/demo/owner | s (portal page, screen route) | native |
| /staff/demo/renter | s (portal page, screen route) | native |
| /staff/deposit-reviews | s (portal page, screen route) | native |
| /staff/expenses | s (portal page, screen route) | native |
| /staff/field | s (portal page, screen route) | native |
| /staff/field-hours | s (portal page, screen route) | native |
| /staff/field-spending | s (portal page, screen route) | native |
| /staff/field/check-ins | s (portal page, screen route) | native |
| /staff/field/check-ins/[id] | s (portal page, screen route) | native |
| /staff/field/guide | s (portal page, screen route) | native |
| /staff/field/help | s (portal page, screen route) | native |
| /staff/field/help/[number] | s (portal page, screen route) | native |
| /staff/field/help/[number]/sign | s (portal page, screen route) | native |
| /staff/field/hours | s (portal page, screen route) | native |
| /staff/field/jobs/[id] | s (portal page, screen route) | native |
| /staff/field/jobs/[id]/sign-now | s (portal page, screen route) | native |
| /staff/field/map | s (portal page, screen route) | native |
| /staff/field/now | s (portal page, screen route) | native |
| /staff/field/old-photos | s (portal page, screen route) | native |
| /staff/field/pay | s (portal page, screen route) | native |
| /staff/field/profile | s (portal page, screen route) | native |
| /staff/field/referrals | s (portal page, screen route) | native |
| /staff/field/rentals/new | s (portal page, screen route) | native |
| /staff/field/report | s (portal page, screen route) | native |
| /staff/field/rewards | s (portal page, screen route) | native |
| /staff/field/sales | s (portal page, screen route) | native |
| /staff/field/shifts | s (portal page, screen route) | native |
| /staff/field/sign | s (portal page, screen route) | native |
| /staff/field/sign/[id] | s (portal page, screen route) | native |
| /staff/field/training | s (portal page, screen route) | native |
| /staff/finance | s (portal page, screen route) | native |
| /staff/fleet | s (portal page, screen route) | native |
| /staff/fleet/calls | s (portal page, screen route) | native |
| /staff/fleet/map | s (portal page, screen route) | native |
| /staff/fleet/plan | s (portal page, screen route) | native |
| /staff/game-leads | s (portal page, screen route) | native |
| /staff/government-forms | s (portal page, screen route) | native |
| /staff/government-forms/[id] | s (portal page, screen route) | native |
| /staff/growth | s (portal page, screen route) | native |
| /staff/guide | s (portal page, screen route) | native |
| /staff/guide/renter | s (portal page, screen route) | native |
| /staff/handovers | s (portal page, screen route) | native |
| /staff/hours | s (portal page, screen route) | native |
| /staff/in-person | s (portal page, screen route) | native |
| /staff/inbox | s (portal page, screen route) | native |
| /staff/insurance-replacements | s (portal page, screen route) | native |
| /staff/insurance-replacements/[number] | s (portal page, screen route) | native |
| /staff/insurance-replacements/new | s (portal page, screen route) | native |
| /staff/interview/[id] | s (portal page, screen route) | native |
| /staff/leads | s (portal page, screen route) | native |
| /staff/listings | s (portal page, screen route) | native |
| /staff/listings/[id] | s (portal page, screen route) | native |
| /staff/listings/import-photos | s (portal page, screen route) | native |
| /staff/live | s (portal page, screen route) | native |
| /staff/maintenance | s (portal page, screen route) | native |
| /staff/marketing | s (portal page, screen route) | native |
| /staff/marketing/calendar | s (portal page, screen route) | native |
| /staff/marketing/emails | s (portal page, screen route) | native |
| /staff/marketing/presence | s (portal page, screen route) | native |
| /staff/marketing/promos | s (portal page, screen route) | native |
| /staff/marketing/seo | s (portal page, screen route) | native |
| /staff/marketplace | s (portal page, screen route) | native |
| /staff/meetings | s (portal page, screen route) | native |
| /staff/meetings/[id] | s (portal page, screen route) | native |
| /staff/messages | s (portal page, screen route) | native |
| /staff/money | s (portal page, screen route) | native |
| /staff/my-owner-leads | s (portal page, screen route) | native |
| /staff/my-sales | s (portal page, screen route) | native |
| /staff/no-access | s (portal page, screen route) | native |
| /staff/offers/new | s (portal page, screen route) | native |
| /staff/old-photos | s (portal page, screen route) | native |
| /staff/owner-forms | s (portal page, screen route) | native |
| /staff/owner-leads | s (portal page, screen route) | native |
| /staff/owner-money | s (portal page, screen route) | native |
| /staff/owner-pipeline | s (portal page, screen route) | native |
| /staff/owners | s (portal page, screen route) | native |
| /staff/owners/[id] | s (portal page, screen route) | native |
| /staff/owners/add-car | s (portal page, screen route) | native |
| /staff/ownership-documents | s (portal page, screen route) | native |
| /staff/partners | s (portal page, screen route) | native |
| /staff/partners/[id] | s (portal page, screen route) | native |
| /staff/past-trips | s (portal page, screen route) | native |
| /staff/payments | s (portal page, screen route) | native |
| /staff/payroll | s (portal page, screen route) | native |
| /staff/profile | s (portal page, screen route) | native |
| /staff/quotes/new | s (portal page, screen route) | native |
| /staff/reconciliation | s (portal page, screen route) | native |
| /staff/recruits | s (portal page, screen route) | native |
| /staff/referral-partners | s (portal page, screen route) | native |
| /staff/referral-partners/[id] | s (portal page, screen route) | native |
| /staff/renters | s (portal page, screen route) | native |
| /staff/requests | s (portal page, screen route) | native |
| /staff/review-requests | s (portal page, screen route) | native |
| /staff/review/[number] | s (portal page, screen route) | native |
| /staff/reviews | s (portal page, screen route) | native |
| /staff/rewards | s (portal page, screen route) | native |
| /staff/sales-leads | s (portal page, screen route) | native |
| /staff/sales-leads/[id] | s (portal page, screen route) | native |
| /staff/sales-start | s (portal page, screen route) | native |
| /staff/schedule | s (portal page, screen route) | native |
| /staff/scorecard | s (portal page, screen route) | native |
| /staff/sign | s (portal page, screen route) | native |
| /staff/sign/[id] | s (portal page, screen route) | native |
| /staff/similar-cars | s (portal page, screen route) | native |
| /staff/tasks/[id] | s (portal page, screen route) | native |
| /staff/team | s (portal page, screen route) | native |
| /staff/team/[id] | s (portal page, screen route) | native |
| /staff/timesheet | s (portal page, screen route) | native |
| /staff/today | s (portal page, screen route) | native |
| /staff/tolls | s (portal page, screen route) | native |
| /staff/tolls/profiles | s (portal page, screen route) | native |
| /staff/tolls/read | s (portal page, screen route) | native |
| /staff/tolls/read/[id] | s (portal page, screen route) | native |
| /staff/townhall | s (portal page, screen route) | native |
| /staff/townhall/live | s (portal page, screen route) | native |
| /staff/turo | s (portal page, screen route) | native |
| /staff/unanswered | s (portal page, screen route) | native |
| /staff/vehicles/[id] | s (portal page, screen route) | native |
| /staff/vehicles/incident-cards | s (portal page, screen route) | native |
| /staff/verify/[number] | s (portal page, screen route) | native |
| /staff/visitors | s (portal page, screen route) | native |
| /staff/welcome | s (portal page, screen route) | native |

## Slice 4 Owner and investor (44 pages)

| Web page | Native screen | Status |
| --- | --- | --- |
| /investor | Investments tab | native |
| /investor/deck | investor/deck | native |
| /investor/documents | investor/documents | native |
| /investor/guide | investor/guide | native |
| /investor/model | investor/model | native |
| /investor/no-access | investor/no-access | native |
| /investor/profile | investor/profile | native |
| /investor/sign | investor/sign/index | native |
| /investor/sign/[id] | investor/sign/[id] | native |
| /investor/statements | investor/statements/index | native |
| /investor/statements/[id] | investor/statements/[id] | native |
| /investor/updates | investor/updates | native |
| /investors | investors | native |
| /list-your-car/[slug] | list-your-car/[slug] | native |
| /list-your-car/apply | list-your-car/apply | native |
| /owner | My cars tab | native |
| /owner/account | owner/account | native |
| /owner/banking | owner/banking | native |
| /owner/bookings | owner/bookings | native |
| /owner/documents | owner/documents/index | native |
| /owner/documents/form-c/[vehicle] | owner/documents/form-c/[vehicle] | native |
| /owner/documents/form-d | owner/documents/form-d | native |
| /owner/documents/forms/[id]/official | owner/documents/forms/[id]/official | native |
| /owner/documents/screen/[code] | owner/documents/screen/[code] | native |
| /owner/guide | owner/guide | native |
| /owner/invoices | owner/invoices/index | native |
| /owner/invoices/[number] | owner/invoices/[number] | native |
| /owner/money | owner/money | native |
| /owner/not-an-owner | owner/not-an-owner | native |
| /owner/notifications | owner/notifications | native |
| /owner/partner-agreement | owner/partner-agreement | native |
| /owner/payouts | owner/payouts | native |
| /owner/profile | owner/profile | native |
| /owner/referral-agreement/[id] | owner/referral-agreement/[id] | native |
| /owner/review | owner/review | native |
| /owner/rewards | owner/rewards | native |
| /owner/sign | owner/sign/index | native |
| /owner/sign/forms/[vehicle] | owner/sign/forms/[vehicle] | native |
| /owner/sign/schedule/[id] | owner/sign/schedule/[id] | native |
| /owner/statements | owner/statements/index | native |
| /owner/statements/[id] | owner/statements/[id] | native |
| /owner/vehicles | owner/vehicles/index | native |
| /owner/vehicles/[id] | owner/vehicles/[id] | native |
| /owner/vehicles/add | owner/vehicles/add | native |

## Slice 5 Admin rest (151 pages)

| Web page | Native screen | Status |
| --- | --- | --- |
| /admin/academy |  | todo |
| /admin/academy/learn |  | todo |
| /admin/academy/learn/[path]/[section] |  | todo |
| /admin/academy/learn/practice/[run] |  | todo |
| /admin/academy/sections/[id] |  | todo |
| /admin/academy/staff/[id] |  | todo |
| /admin/admin-call |  | todo |
| /admin/admin-call/live |  | todo |
| /admin/agents |  | todo |
| /admin/alerts |  | todo |
| /admin/applications |  | todo |
| /admin/applications/[id] |  | todo |
| /admin/audit |  | todo |
| /admin/bug-reports |  | todo |
| /admin/bug-reports/[id] |  | todo |
| /admin/calendar-sync |  | todo |
| /admin/call-flags |  | todo |
| /admin/chauffeur |  | todo |
| /admin/check-ins |  | todo |
| /admin/check-ins/[id] |  | todo |
| /admin/company-documents |  | todo |
| /admin/company-documents/[id] |  | todo |
| /admin/contact-blocks |  | todo |
| /admin/damages |  | todo |
| /admin/damages/[id] |  | todo |
| /admin/debits |  | todo |
| /admin/demo |  | todo |
| /admin/demo/owner |  | todo |
| /admin/demo/renter |  | todo |
| /admin/deposit-reviews |  | todo |
| /admin/expenses |  | todo |
| /admin/field-jobs |  | todo |
| /admin/field-jobs/plan |  | todo |
| /admin/finance |  | todo |
| /admin/gemini-studio |  | todo |
| /admin/government-forms/[id] |  | todo |
| /admin/guide |  | todo |
| /admin/guide/[portal] |  | todo |
| /admin/handovers |  | todo |
| /admin/hiring |  | todo |
| /admin/hiring/[id] |  | todo |
| /admin/hiring/[id]/call |  | todo |
| /admin/in-person |  | todo |
| /admin/incidents |  | todo |
| /admin/incidents/[id] |  | todo |
| /admin/insurance-replacements |  | todo |
| /admin/insurance-replacements/[number] |  | todo |
| /admin/insurance-replacements/new |  | todo |
| /admin/insurer-invoices |  | todo |
| /admin/insurers |  | todo |
| /admin/insurers/[id] |  | todo |
| /admin/investors |  | todo |
| /admin/investors/[id] |  | todo |
| /admin/investors/deck |  | todo |
| /admin/investors/documents |  | todo |
| /admin/invoices |  | todo |
| /admin/invoices/[number] |  | todo |
| /admin/invoices/new |  | todo |
| /admin/kpis |  | todo |
| /admin/lead-generators |  | todo |
| /admin/live |  | todo |
| /admin/live-map |  | todo |
| /admin/live/history |  | todo |
| /admin/live/history/[id] |  | todo |
| /admin/live/signals |  | todo |
| /admin/logs |  | todo |
| /admin/maintenance |  | todo |
| /admin/marketing |  | todo |
| /admin/marketing/ads |  | todo |
| /admin/marketing/calendar |  | todo |
| /admin/marketing/channels |  | todo |
| /admin/marketing/costs |  | todo |
| /admin/marketing/emails |  | todo |
| /admin/marketing/events |  | todo |
| /admin/marketing/growth |  | todo |
| /admin/marketing/listings |  | todo |
| /admin/marketing/marketplace |  | todo |
| /admin/marketing/owner-pipeline |  | todo |
| /admin/marketing/presence |  | todo |
| /admin/marketing/promos |  | todo |
| /admin/marketing/recruit |  | todo |
| /admin/marketing/recruit/[id] |  | todo |
| /admin/marketing/report |  | todo |
| /admin/marketing/seo |  | todo |
| /admin/marketing/social |  | todo |
| /admin/meetings |  | todo |
| /admin/meetings/[id] |  | todo |
| /admin/money |  | todo |
| /admin/money/commissions |  | todo |
| /admin/money/field-pay |  | todo |
| /admin/money/kickbacks |  | todo |
| /admin/money/model |  | todo |
| /admin/no-access |  | todo |
| /admin/offers/new |  | todo |
| /admin/old-photos |  | todo |
| /admin/owner-forms |  | todo |
| /admin/owner-money |  | todo |
| /admin/owners |  | todo |
| /admin/owners/[id] |  | todo |
| /admin/owners/add-car |  | todo |
| /admin/owners/rewards |  | todo |
| /admin/ownership-documents |  | todo |
| /admin/partners |  | todo |
| /admin/partners/[id] |  | todo |
| /admin/payouts |  | todo |
| /admin/portals |  | todo |
| /admin/progress |  | todo |
| /admin/reconciliation |  | todo |
| /admin/referral-partners |  | todo |
| /admin/referral-partners/[id] |  | todo |
| /admin/reports |  | todo |
| /admin/reviews |  | todo |
| /admin/schedules |  | todo |
| /admin/search |  | todo |
| /admin/self-healing |  | todo |
| /admin/settings |  | todo |
| /admin/settings/[section] |  | todo |
| /admin/settings/call-helper |  | todo |
| /admin/settings/coverage-affiliate |  | todo |
| /admin/settings/guides |  | todo |
| /admin/settings/guides/[portal] |  | todo |
| /admin/settings/incorporation-referral |  | todo |
| /admin/settings/meta-publishing |  | todo |
| /admin/settings/notifications |  | todo |
| /admin/settings/partners |  | todo |
| /admin/settings/partners/[id] |  | todo |
| /admin/settings/profile |  | todo |
| /admin/settings/rewards |  | todo |
| /admin/settings/terms |  | todo |
| /admin/settings/usage |  | todo |
| /admin/shift-claims |  | todo |
| /admin/similar-cars |  | todo |
| /admin/staff |  | todo |
| /admin/staff/[id]/sales |  | todo |
| /admin/staff/[id]/scorecard |  | todo |
| /admin/staff/rewards |  | todo |
| /admin/statements |  | todo |
| /admin/statements/[id] |  | todo |
| /admin/style-guide |  | todo |
| /admin/timesheet |  | todo |
| /admin/tolls |  | todo |
| /admin/tolls/[id] |  | todo |
| /admin/tolls/import |  | todo |
| /admin/tolls/new |  | todo |
| /admin/tolls/profiles |  | todo |
| /admin/tolls/read |  | todo |
| /admin/tolls/read/[id] |  | todo |
| /admin/townhall |  | todo |
| /admin/townhall/live |  | todo |
| /admin/unanswered |  | todo |
| /admin/visitors |  | todo |
