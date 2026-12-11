# App and website parity (REQ-844)

Every page of the website (web/src/app, page.tsx) and its native screen in apps/carmacars-native. A row is done when the native screen has the page's words, images, buttons, animations and workflow, checked side by side at 375 px. Generated Dec 7 2026 from the web routes; slice threads tick their rows.

Status: native = a native screen exists (check it against the web page); todo = no native screen yet.
Count: 512 web pages, 78 with a native screen.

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
| /admin |  | todo |
| /admin/bookings |  | todo |
| /admin/bookings/[number] |  | todo |
| /admin/bookings/[number]/accident-card |  | todo |
| /admin/bookings/[number]/deposit-review |  | todo |
| /admin/bookings/[number]/handover/[job] |  | todo |
| /admin/bookings/[number]/report |  | todo |
| /admin/bookings/[number]/rideshare |  | todo |
| /admin/bookings/[number]/sign-now |  | todo |
| /admin/bookings/new |  | todo |
| /admin/bookings/past-trips |  | todo |
| /admin/calendar |  | todo |
| /admin/chat |  | todo |
| /admin/inbox |  | todo |
| /admin/leads |  | todo |
| /admin/listings |  | todo |
| /admin/listings/[id] |  | todo |
| /admin/messages |  | todo |
| /admin/overview |  | todo |
| /admin/payments |  | todo |
| /admin/renters |  | todo |
| /admin/renters/[id] |  | todo |
| /admin/requests |  | todo |
| /admin/sales-leads |  | todo |
| /admin/sales-leads/[id] |  | todo |
| /admin/tasks |  | todo |
| /admin/vehicles |  | todo |
| /admin/vehicles/[id] |  | todo |
| /admin/vehicles/bulk-rates |  | todo |
| /admin/vehicles/import-photos |  | todo |
| /admin/vehicles/incident-cards |  | todo |
| /admin/vehicles/new |  | todo |
| /admin/vehicles/samples |  | todo |
| /admin/vehicles/tracking |  | todo |

## Slice 3 Staff (150 pages)

| Web page | Native screen | Status |
| --- | --- | --- |
| /staff |  | todo |
| /staff-restore |  | todo |
| /staff/academy |  | todo |
| /staff/academy/[path]/[section] |  | todo |
| /staff/academy/practice/[run] |  | todo |
| /staff/addons |  | todo |
| /staff/agents |  | todo |
| /staff/alerts |  | todo |
| /staff/bookings |  | todo |
| /staff/bookings/[number] |  | todo |
| /staff/bookings/[number]/accident-card |  | todo |
| /staff/bookings/[number]/deposit-review |  | todo |
| /staff/bookings/[number]/handover/[job] |  | todo |
| /staff/bookings/[number]/report |  | todo |
| /staff/bookings/[number]/rideshare |  | todo |
| /staff/bookings/[number]/sign-now |  | todo |
| /staff/bookings/new |  | todo |
| /staff/bug-reports |  | todo |
| /staff/calendar |  | todo |
| /staff/calendar-sync |  | todo |
| /staff/card-coverage |  | todo |
| /staff/cars |  | todo |
| /staff/chat |  | todo |
| /staff/chauffeur |  | todo |
| /staff/check-ins |  | todo |
| /staff/check-ins/[id] |  | todo |
| /staff/checks |  | todo |
| /staff/demo |  | todo |
| /staff/demo/owner |  | todo |
| /staff/demo/renter |  | todo |
| /staff/deposit-reviews |  | todo |
| /staff/expenses |  | todo |
| /staff/field | Today tab | native |
| /staff/field-hours |  | todo |
| /staff/field-spending |  | todo |
| /staff/field/check-ins |  | todo |
| /staff/field/check-ins/[id] |  | todo |
| /staff/field/guide |  | todo |
| /staff/field/help |  | todo |
| /staff/field/help/[number] |  | todo |
| /staff/field/help/[number]/sign |  | todo |
| /staff/field/hours |  | todo |
| /staff/field/jobs/[id] |  | todo |
| /staff/field/jobs/[id]/sign-now |  | todo |
| /staff/field/map |  | todo |
| /staff/field/now |  | todo |
| /staff/field/old-photos |  | todo |
| /staff/field/pay |  | todo |
| /staff/field/profile |  | todo |
| /staff/field/referrals |  | todo |
| /staff/field/rentals/new |  | todo |
| /staff/field/report |  | todo |
| /staff/field/rewards |  | todo |
| /staff/field/sales |  | todo |
| /staff/field/shifts |  | todo |
| /staff/field/sign |  | todo |
| /staff/field/sign/[id] |  | todo |
| /staff/field/training |  | todo |
| /staff/finance |  | todo |
| /staff/fleet |  | todo |
| /staff/fleet/calls |  | todo |
| /staff/fleet/map |  | todo |
| /staff/fleet/plan |  | todo |
| /staff/game-leads |  | todo |
| /staff/government-forms |  | todo |
| /staff/government-forms/[id] |  | todo |
| /staff/growth |  | todo |
| /staff/guide |  | todo |
| /staff/guide/renter |  | todo |
| /staff/handovers |  | todo |
| /staff/hours |  | todo |
| /staff/in-person |  | todo |
| /staff/inbox | Inbox tab | native |
| /staff/insurance-replacements |  | todo |
| /staff/insurance-replacements/[number] |  | todo |
| /staff/insurance-replacements/new |  | todo |
| /staff/interview/[id] |  | todo |
| /staff/leads |  | todo |
| /staff/listings |  | todo |
| /staff/listings/[id] |  | todo |
| /staff/listings/import-photos |  | todo |
| /staff/live |  | todo |
| /staff/maintenance |  | todo |
| /staff/marketing |  | todo |
| /staff/marketing/calendar |  | todo |
| /staff/marketing/emails |  | todo |
| /staff/marketing/presence |  | todo |
| /staff/marketing/promos |  | todo |
| /staff/marketing/seo |  | todo |
| /staff/marketplace |  | todo |
| /staff/meetings |  | todo |
| /staff/meetings/[id] |  | todo |
| /staff/messages |  | todo |
| /staff/money |  | todo |
| /staff/my-owner-leads |  | todo |
| /staff/my-sales |  | todo |
| /staff/no-access |  | todo |
| /staff/offers/new |  | todo |
| /staff/old-photos |  | todo |
| /staff/owner-forms |  | todo |
| /staff/owner-leads |  | todo |
| /staff/owner-money |  | todo |
| /staff/owner-pipeline |  | todo |
| /staff/owners |  | todo |
| /staff/owners/[id] |  | todo |
| /staff/owners/add-car |  | todo |
| /staff/ownership-documents |  | todo |
| /staff/partners |  | todo |
| /staff/partners/[id] |  | todo |
| /staff/past-trips |  | todo |
| /staff/payments |  | todo |
| /staff/payroll |  | todo |
| /staff/profile |  | todo |
| /staff/quotes/new |  | todo |
| /staff/reconciliation |  | todo |
| /staff/recruits |  | todo |
| /staff/referral-partners |  | todo |
| /staff/referral-partners/[id] |  | todo |
| /staff/renters |  | todo |
| /staff/requests |  | todo |
| /staff/review-requests |  | todo |
| /staff/review/[number] |  | todo |
| /staff/reviews |  | todo |
| /staff/rewards |  | todo |
| /staff/sales-leads | Leads tab | native |
| /staff/sales-leads/[id] |  | todo |
| /staff/sales-start |  | todo |
| /staff/schedule |  | todo |
| /staff/scorecard |  | todo |
| /staff/sign |  | todo |
| /staff/sign/[id] |  | todo |
| /staff/similar-cars |  | todo |
| /staff/tasks/[id] |  | todo |
| /staff/team |  | todo |
| /staff/team/[id] |  | todo |
| /staff/timesheet |  | todo |
| /staff/today |  | todo |
| /staff/tolls |  | todo |
| /staff/tolls/profiles |  | todo |
| /staff/tolls/read |  | todo |
| /staff/tolls/read/[id] |  | todo |
| /staff/townhall |  | todo |
| /staff/townhall/live |  | todo |
| /staff/turo |  | todo |
| /staff/unanswered |  | todo |
| /staff/vehicles/[id] |  | todo |
| /staff/vehicles/incident-cards |  | todo |
| /staff/verify/[number] |  | todo |
| /staff/visitors |  | todo |
| /staff/welcome |  | todo |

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
