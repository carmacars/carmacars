# App and website parity (REQ-844)

Every page of the website (web/src/app, page.tsx) and its native screen in apps/carmacars-native. A row is done when the native screen has the page's words, images, buttons, animations and workflow, checked side by side at 375 px. Generated Dec 7 2026 from the web routes; slice threads tick their rows.

Status: native = a native screen exists (check it against the web page); native (screen route) = the app draws the website page from the screen route (web/src/server/mobile/screen-pages.ts) with native parts, and every client part on it has a native counterpart (REQ-1131, Dec 13: no todo rows left; a client part with no counterpart draws nothing, so the counterpart list is checked when a page gains one).
Count: 557 web pages, 219 with their own native screen, the rest drawn through the screen route.

## Slice 1 Renter and public (134 pages)

| Web page | Native screen | Status |
| --- | --- | --- |
| / | Home tab | native, checked at 375 px |
| /[lang] | /p/[lang] | native |
| /[lang]/airport-car-rental/[code] | /p/[lang]/airport-car-rental/[code] | native |
| /[lang]/car-rental/[slug] | /p/[lang]/car-rental/[slug] | native |
| /[lang]/cars/[...rest] | /p/[lang]/cars/... | native |
| /[lang]/events/[slug] | /p/[lang]/events/[slug] | native |
| /[lang]/t/[...seg] | /p/[lang]/t/... | native |
| /about | /info/about | native, checked at 375 px |
| /accident-help | /p/accident-help | native |
| /accident-help/in/[city] | /p/accident-help/in/[city] | native |
| /accident-help/in/[city]/[scenario] | /p/accident-help/in/[city]/[scenario] | native |
| /accident-help/insurer/[insurer] | /p/accident-help/insurer/[insurer] | native |
| /accident-help/situation/[scenario] | /p/accident-help/situation/[scenario] | native |
| /account | /trips | native, checked at 375 px |
| /account/bookings | /trips | native, checked at 375 px |
| /account/bookings/[number] | /trip/[number] | native, checked at 375 px |
| /account/bookings/[number]/accident-card | /trip/[number]/accident-card | native |
| /account/bookings/[number]/addons/pay | /trip/[number]/addons-pay | native |
| /account/bookings/[number]/cancel | /trip/[number]/cancel | native, checked at 375 px |
| /account/bookings/[number]/change | /trip/[number]/change | native, checked at 375 px |
| /account/bookings/[number]/check-in | /trip/[number]/check-in | native |
| /account/bookings/[number]/checkout | /trip/[number]/pay | native, checked at 375 px |
| /account/bookings/[number]/condition-report | /trip/[number]/condition-report | native |
| /account/bookings/[number]/extend | /trip/[number]/extend | native, checked at 375 px |
| /account/bookings/[number]/offer | /trip/[number]/offer | native, checked at 375 px |
| /account/bookings/[number]/pay | /trip/[number]/pay | native, checked at 375 px |
| /account/bookings/[number]/pickup | /trip/[number]/checkin | native, checked at 375 px |
| /account/bookings/[number]/returned | /trip/[number]/checkout | native, checked at 375 px |
| /account/bookings/[number]/review | /trip/[number]/review | native, checked at 375 px |
| /account/bookings/[number]/rideshare | /trip/[number]/rideshare | native |
| /account/bookings/[number]/sign | /trip/[number]/sign | native, checked at 375 px |
| /account/bookings/[number]/tip | /trip/[number]/tip | native, checked at 375 px |
| /account/bookings/[number]/verify | /trip/[number]/verify | native, checked at 375 px |
| /account/bookings/[number]/walkthrough | /trip/[number]/walkthrough | native |
| /account/documents | /account/documents | native |
| /account/gift-cards | /account/gift-cards | native |
| /account/guide | /account/guide | native |
| /account/incident | /account/incident | native |
| /account/messages | /s?path=/account/messages | native (screen route) |
| /account/notifications | /account/notifications | native, checked at 375 px |
| /account/profile | /account/profile | native |
| /account/rewards | /account/rewards | native |
| /account/trackers | /trackers | native |
| /airport-car-rental | /info/airport-car-rental | native, checked at 375 px |
| /airport-car-rental/[code] | /p/airport-car-rental/[code] | native |
| /alerts/call | /auth/alert-call | native |
| /body-shop | /p/body-shop | native |
| /body-shop/[term]/[place] | /p/body-shop/[term]/[place] | native |
| /book | /book | native, checked at 375 px |
| /book/[slug] | /book/[slug] | native, checked at 375 px |
| /book/sent/[number] | /book/sent/[number] | native, checked at 375 px |
| /buy/[[...seg]] | /p/buy/toyota | native |
| /call/i/[token] | /careers/call/[token] | native; the video call itself opens the site (no in-app video calling yet) |
| /cancellation-policy | /info/cancellation-policy | native, checked at 375 px |
| /car-rental | /p/car-rental | native |
| /car-rental/[slug] | /p/car-rental/[slug] | native |
| /car-rental/[slug]/[place] | /p/car-rental/[slug]/[place] | native |
| /careers | /info/careers | native, checked at 375 px |
| /careers/[slug] | /p/careers/[slug] | native |
| /careers/[slug]/apply | /p/careers/[slug]/apply | native |
| /careers/book/[token] | /careers/book/[token] | native |
| /careers/book/[token]/confirm | /careers/book/[token]/confirm | native |
| /careers/interview/[token] | /careers/interview/[token] | native; the recorded video answers open the site (no in-app camera recording yet) |
| /careers/sales-yes/[token] | /careers/sales-yes/[token] | native |
| /cars | /cars | native, checked at 375 px |
| /cars/[slug] | /car/[slug] | native, checked at 375 px |
| /cars/[slug]/[...rest] | /p/cars/[slug]/photos | native |
| /chauffeur | /p/chauffeur | native |
| /chauffeur/[slug] | /p/chauffeur/[slug] | native |
| /chauffeur/request | /p/chauffeur/request | native |
| /choose-portal | /auth/choose-portal | native |
| /compare | /p/compare | native |
| /contact | /info/contact | native, checked at 375 px |
| /create-account | /auth/create-account | native |
| /credit-card-rental-coverage | /p/credit-card-rental-coverage | native |
| /deals | /info/deals | native, checked at 375 px |
| /deals/[slug] | /deal/[slug] | native, checked at 375 px |
| /delivery | /info/delivery | native, checked at 375 px |
| /detailing | /p/detailing | native |
| /detailing/[term]/[place] | /p/detailing/[term]/[place] | native |
| /events | /p/events | native |
| /events/[slug] | /p/events/[slug] | native |
| /faq | /info/faq | native, checked at 375 px |
| /gift-cards | /p/gift-cards | native |
| /gift-cards/card/[token] | /link/gift-card/[token] | native |
| /guides | /info/guides | native, checked at 375 px |
| /guides/[slug] | /p/guides/[slug] | native |
| /how-it-works | /info/how-it-works | native |
| /kiosk | /kiosk (REQ-1306: customer tablet mode, started by staff) | native |
| /link-expired | /auth/link-expired | native |
| /partner-invite/[token] | partner-invite/[token] (REQ-989) | native |
| /list-your-car | /info/list-your-car | native, checked at 375 px |
| /makes | /p/makes | native |
| /meet/[token] | /link/meet/[token] | native; Join the call opens the site |
| /my-request | /my-request | native, checked at 375 px |
| /notes | /p/notes | native |
| /notes/[slug] | /p/notes/[slug] | native |
| /oauth/authorize | site | by design: the consent page of the Claude connector finishes in the browser that started it (PKCE) |
| /partners/body-shops | /p/partners/body-shops | native |
| /partners/portal/[id]/[key] | /s?path=%2Fpartners%2Fportal%2F1%2Fk | native, checked at 375 px |
| /partners/rental-companies | /p/partners/rental-companies | native |
| /partners/rental-companies/[intent] | /p/partners/rental-companies/[intent] | native |
| /partners/rental-companies/[intent]/[place] | /p/partners/rental-companies/[intent]/[place] | native |
| /partners/rental-companies/apply | /p/partners/rental-companies/apply | native |
| /partners/tow-trucks | /p/partners/tow-trucks | native |
| /pay/[token] | /link/pay/[token] | native |
| /place-data | /p/place-data | native |
| /places/[[...page]] | /p/places | native |
| /privacy | /info/privacy | native, checked at 375 px |
| /read-only | / | native |
| /rent-vs-own | /p/rent-vs-own | native |
| /rent-vs-own/[make]/[model]/[year] | /p/rent-vs-own/[make]/[model]/[year] | native |
| /rent-vs-own/[make]/[model]/[year]/[city] | /p/rent-vs-own/[make]/[model]/[year]/[city] | native |
| /rent/[hub] | /p/rent/[hub] | native |
| /rental-software | /p/rental-software | native |
| /requirements | /info/requirements | native, checked at 375 px |
| /reset-password | /auth/reset-password | native |
| /returned/[token] | /link/returned/[token] | native |
| /review/[token] | /link/review/[token] | native |
| /saved | /saved | native, checked at 375 px |
| /services | /p/services | native |
| /sign-in | /sign-in | native |
| /sign/agreement/[token] | /link/sign/agreement/[token] | native |
| /sign/document/[token] | /link/sign/document/[token] | native |
| /sign/driver/[token] | /link/sign/driver/[token] | native |
| /sign/owner/[token] | /link/sign/owner/[token] | native |
| /t/[...seg] | /p/t/toyota | native |
| /terms | /info/terms | native, checked at 375 px |
| /trackers | /p/trackers | native |
| /trackers/[slug] | /p/trackers/[slug] | native |
| /trackers/install | /p/trackers/install | native |
| /trackers/install/[place] | /p/trackers/install/[place] | native |
| /turo-problems | /p/turo-problems | native |
| /turo-problems/[slug] | /p/turo-problems/[slug] | native |
| /two-step | /two-step | native |
| /two-step/setup | /auth/two-step-setup | native |
| /unsubscribe | /link/unsubscribe/[token] | native |
| /update-password | /auth/update-password | native |
| /verify | /auth/verify | native |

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
| /staff/ask | /s?path=/staff/ask | native (screen route) |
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
| /staff/call-check | /s?path=/staff/call-check | native (screen route) |
| /staff/car-gaps | /s?path=/staff/car-gaps | native (screen route) |
| /staff/card-coverage | s (portal page, screen route) | native |
| /staff/cars | s (portal page, screen route) | native |
| /staff/cars-to-buy | /s?path=/staff/cars-to-buy | native (screen route) |
| /staff/chat | s (portal page, screen route) | native |
| /staff/chauffeur | s (portal page, screen route) | native |
| /staff/check-ins | s (portal page, screen route) | native |
| /staff/check-ins/[id] | s (portal page, screen route) | native |
| /staff/checks | s (portal page, screen route) | native |
| /staff/comms-unmatched | /s?path=/staff/comms-unmatched | native (screen route) |
| /staff/company-claims | /s?path=/staff/company-claims | native (screen route) |
| /staff/demo | s (portal page, screen route) | native |
| /staff/demo/owner | s (portal page, screen route) | native |
| /staff/demo/renter | s (portal page, screen route) | native |
| /staff/deposit-reviews | s (portal page, screen route) | native |
| /staff/expenses | s (portal page, screen route) | native |
| /staff/field | s (portal page, screen route) | native |
| /staff/field-hours | s (portal page, screen route) | native |
| /staff/field-spending | s (portal page, screen route) | native |
| /staff/field/ask | /s?path=/staff/field/ask | native (screen route) |
| /staff/field/camera | /s?path=/staff/field/camera | native (screen route) |
| /staff/field/check-in | /s?path=/staff/field/check-in | native (screen route) |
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
| /staff/field/photos | /s?path=/staff/field/photos | native (screen route) |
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
| /staff/handovers/bulk | /s?path=/staff/handovers/bulk | native (screen route) |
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
| /staff/my-pay | /s?path=/staff/my-pay | native (screen route) |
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
| /staff/search | /s?path=/staff/search | native (screen route) |
| /staff/send-to-sign | s (portal page, screen route) | native |
| /staff/send-to-sign/[id] | s (portal page, screen route) | native |
| /staff/sign | s (portal page, screen route) | native |
| /staff/sign/[id] | s (portal page, screen route) | native |
| /staff/similar-cars | s (portal page, screen route) | native |
| /staff/tasks/[id] | s (portal page, screen route) | native |
| /staff/team | s (portal page, screen route) | native |
| /staff/team/[id] | s (portal page, screen route) | native |
| /staff/team/commission | /s?path=/staff/team/commission | native (screen route) |
| /staff/timesheet | s (portal page, screen route) | native |
| /staff/today | s (portal page, screen route) | native |
| /staff/tolls | s (portal page, screen route) | native |
| /staff/tolls/[id] | /s?path=/staff/tolls/[id] | native (screen route) |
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

## Slice 4 Owner and investor (46 pages)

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
| /pay/invoice/[token] | /link/invoice/[token] | native; the card form opens on the site |
| /owner | My cars tab | native |
| /owner/account | owner/account | native |
| /owner/banking | owner/banking | native |
| /owner/bookings | owner/bookings | native |
| /owner/documents | owner/documents/index | native |
| /owner/documents/form-c/[vehicle] | owner/documents/form-c/[vehicle] | native |
| /owner/documents/form-d | owner/documents/form-d | native |
| /owner/documents/forms/[id]/official | owner/documents/forms/[id]/official | native |
| /owner/documents/screen/[code] | owner/documents/screen/[code] | native |
| /owner/earnings | /s?path=/owner/earnings | native (screen route) |
| /owner/guide | owner/guide | native |
| /owner/invoices | owner/invoices/index | native |
| /owner/invoices/[number] | owner/invoices/[number] | native |
| /owner/messages | /s?path=/owner/messages | native (screen route) |
| /owner/money | owner/money | native |
| /owner/not-an-owner | owner/not-an-owner | native |
| /owner/notifications | owner/notifications | native |
| /owner/partner | owner/partner (REQ-989 partner desk) | native |
| /owner/partner/add | owner/partner/add | native |
| /owner/partner-agreement | owner/partner-agreement | native |
| /owner/payouts | owner/payouts | native |
| /owner/profile | owner/profile | native |
| /owner/referral-agreement/[id] | owner/referral-agreement/[id] | native |
| /owner/review | owner/review | native |
| /owner/rewards | owner/rewards | native |
| /owner/send-to-sign | /s?path=/owner/send-to-sign | native (screen route) |
| /owner/send-to-sign/[id] | /s?path=/owner/send-to-sign/[id] | native (screen route) |
| /owner/sign | owner/sign/index | native |
| /owner/sign/forms/[vehicle] | owner/sign/forms/[vehicle] | native |
| /owner/sign/schedule/[id] | owner/sign/schedule/[id] | native |
| /owner/statements | owner/statements/index | native |
| /owner/statements/[id] | owner/statements/[id] | native |
| /owner/vehicles | owner/vehicles/index | native |
| /owner/vehicles/[id] | owner/vehicles/[id] | native |
| /owner/vehicles/add | owner/vehicles/add | native |

## Slice 5 Admin rest (152 pages)

| Web page | Native screen | Status |
| --- | --- | --- |
| /admin/academy | /s?path=/admin/academy | native (screen route) |
| /admin/academy/learn | /s?path=/admin/academy/learn | native (screen route) |
| /admin/academy/learn/[path]/[section] | /s?path=/admin/academy/learn/[path]/[section] | native (screen route) |
| /admin/academy/learn/practice/[run] | /s?path=/admin/academy/learn/practice/[run] | native (screen route) |
| /admin/academy/sections/[id] | /s?path=/admin/academy/sections/[id] | native (screen route) |
| /admin/academy/staff/[id] | /s?path=/admin/academy/staff/[id] | native (screen route) |
| /admin/admin-call | /s?path=/admin/admin-call | native (screen route) |
| /admin/admin-call/live | /s?path=/admin/admin-call/live | native (screen route) |
| /admin/agents | /s?path=/admin/agents | native (screen route) |
| /admin/alerts | /s?path=/admin/alerts | native (screen route) |
| /admin/applications | /s?path=/admin/applications | native (screen route) |
| /admin/applications/[id] | /s?path=/admin/applications/[id] | native (screen route) |
| /admin/ask | /s?path=/admin/ask | native (screen route) |
| /admin/audit | /s?path=/admin/audit | native (screen route) |
| /admin/bug-reports | /s?path=/admin/bug-reports | native (screen route) |
| /admin/bug-reports/[id] | /s?path=/admin/bug-reports/[id] | native (screen route) |
| /admin/calendar-sync | /s?path=/admin/calendar-sync | native (screen route) |
| /admin/call-flags | /s?path=/admin/call-flags | native (screen route) |
| /admin/car-gaps | /s?path=/admin/car-gaps | native (screen route) |
| /admin/chauffeur | /s?path=/admin/chauffeur | native (screen route) |
| /admin/check-ins | /s?path=/admin/check-ins | native (screen route) |
| /admin/check-ins/[id] | /s?path=/admin/check-ins/[id] | native (screen route) |
| /admin/commission-requests | /s?path=/admin/commission-requests | native (screen route) |
| /admin/comms-unmatched | /s?path=/admin/comms-unmatched | native (screen route) |
| /admin/company-claims | /s?path=/admin/company-claims | native (screen route) |
| /admin/company-documents | /s?path=/admin/company-documents | native (screen route) |
| /admin/company-documents/[id] | /s?path=/admin/company-documents/[id] | native (screen route) |
| /admin/contact-blocks | /s?path=/admin/contact-blocks | native (screen route) |
| /admin/damages | /s?path=/admin/damages | native (screen route) |
| /admin/damages/[id] | /s?path=/admin/damages/[id] | native (screen route) |
| /admin/debits | /s?path=/admin/debits | native (screen route) |
| /admin/demo | /s?path=/admin/demo | native (screen route) |
| /admin/demo/owner | /s?path=/admin/demo/owner | native (screen route) |
| /admin/demo/renter | /s?path=/admin/demo/renter | native (screen route) |
| /admin/deposit-reviews | /s?path=/admin/deposit-reviews | native (screen route) |
| /admin/expenses | /s?path=/admin/expenses | native (screen route) |
| /admin/field-jobs | /s?path=/admin/field-jobs | native (screen route) |
| /admin/field-jobs/plan | /s?path=/admin/field-jobs/plan | native (screen route) |
| /admin/filter-use | /s?path=/admin/filter-use | native (screen route) |
| /admin/finance | /s?path=/admin/finance | native (screen route) |
| /admin/gemini-studio | /s?path=/admin/gemini-studio | native (screen route) |
| /admin/government-forms/[id] | /s?path=/admin/government-forms/[id] | native (screen route) |
| /admin/guide | /s?path=/admin/guide | native (screen route) |
| /admin/guide/[portal] | /s?path=/admin/guide/[portal] | native (screen route) |
| /admin/handovers | /s?path=/admin/handovers | native (screen route) |
| /admin/handovers/bulk | /s?path=/admin/handovers/bulk | native (screen route) |
| /admin/hiring | /s?path=/admin/hiring | native (screen route) |
| /admin/hiring/[id] | /s?path=/admin/hiring/[id] | native (screen route) |
| /admin/hiring/[id]/call | /s?path=/admin/hiring/[id]/call | native (screen route) |
| /admin/in-person | /s?path=/admin/in-person | native (screen route) |
| /admin/incidents | /s?path=/admin/incidents | native (screen route) |
| /admin/incidents/[id] | /s?path=/admin/incidents/[id] | native (screen route) |
| /admin/insurance-replacements | /s?path=/admin/insurance-replacements | native (screen route) |
| /admin/insurance-replacements/[number] | /s?path=/admin/insurance-replacements/[number] | native (screen route) |
| /admin/insurance-replacements/new | /s?path=/admin/insurance-replacements/new | native (screen route) |
| /admin/insurer-invoices | /s?path=/admin/insurer-invoices | native (screen route) |
| /admin/insurers | /s?path=/admin/insurers | native (screen route) |
| /admin/insurers/[id] | /s?path=/admin/insurers/[id] | native (screen route) |
| /admin/investors | /s?path=/admin/investors | native (screen route) |
| /admin/investors/[id] | /s?path=/admin/investors/[id] | native (screen route) |
| /admin/investors/deck | /s?path=/admin/investors/deck | native (screen route) |
| /admin/investors/documents | /s?path=/admin/investors/documents | native (screen route) |
| /admin/invoices | /s?path=/admin/invoices | native (screen route) |
| /admin/invoices/[number] | /s?path=/admin/invoices/[number] | native (screen route) |
| /admin/invoices/new | /s?path=/admin/invoices/new | native (screen route) |
| /admin/kpis | /s?path=/admin/kpis | native (screen route) |
| /admin/lead-generators | /s?path=/admin/lead-generators | native (screen route) |
| /admin/live | /s?path=/admin/live | native (screen route) |
| /admin/live-map | /s?path=/admin/live-map | native (screen route) |
| /admin/live/history | /s?path=/admin/live/history | native (screen route) |
| /admin/live/history/[id] | /s?path=/admin/live/history/[id] | native (screen route) |
| /admin/live/signals | /s?path=/admin/live/signals | native (screen route) |
| /admin/logs | /s?path=/admin/logs | native (screen route) |
| /admin/maintenance | /s?path=/admin/maintenance | native (screen route) |
| /admin/marketing | /s?path=/admin/marketing | native (screen route) |
| /admin/marketing/ads | /s?path=/admin/marketing/ads | native (screen route) |
| /admin/marketing/calendar | /s?path=/admin/marketing/calendar | native (screen route) |
| /admin/marketing/cars-to-buy | /s?path=/admin/marketing/cars-to-buy | native (screen route) |
| /admin/marketing/channels | /s?path=/admin/marketing/channels | native (screen route) |
| /admin/marketing/costs | /s?path=/admin/marketing/costs | native (screen route) |
| /admin/marketing/emails | /s?path=/admin/marketing/emails | native (screen route) |
| /admin/marketing/events | /s?path=/admin/marketing/events | native (screen route) |
| /admin/marketing/growth | /s?path=/admin/marketing/growth | native (screen route) |
| /admin/marketing/listings | /s?path=/admin/marketing/listings | native (screen route) |
| /admin/marketing/marketplace | /s?path=/admin/marketing/marketplace | native (screen route) |
| /admin/marketing/owner-pipeline | /s?path=/admin/marketing/owner-pipeline | native (screen route) |
| /admin/marketing/presence | /s?path=/admin/marketing/presence | native (screen route) |
| /admin/marketing/promos | /s?path=/admin/marketing/promos | native (screen route) |
| /admin/marketing/recruit | /s?path=/admin/marketing/recruit | native (screen route) |
| /admin/marketing/recruit/[id] | /s?path=/admin/marketing/recruit/[id] | native (screen route) |
| /admin/marketing/report | /s?path=/admin/marketing/report | native (screen route) |
| /admin/marketing/seo | /s?path=/admin/marketing/seo | native (screen route) |
| /admin/marketing/social | /s?path=/admin/marketing/social | native (screen route) |
| /admin/meetings | /s?path=/admin/meetings | native (screen route) |
| /admin/meetings/[id] | /s?path=/admin/meetings/[id] | native (screen route) |
| /admin/money | /s?path=/admin/money | native (screen route) |
| /admin/money-auto | /s?path=/admin/money-auto | native (screen route) |
| /admin/money/commissions | /s?path=/admin/money/commissions | native (screen route) |
| /admin/money/earnings | /s?path=/admin/money/earnings | native (screen route) |
| /admin/money/field-pay | /s?path=/admin/money/field-pay | native (screen route) |
| /admin/money/kickbacks | /s?path=/admin/money/kickbacks | native (screen route) |
| /admin/money/model | /s?path=/admin/money/model | native (screen route) |
| /admin/no-access | /s?path=/admin/no-access | native (screen route) |
| /admin/offers/new | /s?path=/admin/offers/new | native (screen route) |
| /admin/old-photos | /s?path=/admin/old-photos | native (screen route) |
| /admin/owner-forms | /s?path=/admin/owner-forms | native (screen route) |
| /admin/owner-money | /s?path=/admin/owner-money | native (screen route) |
| /admin/owners | /s?path=/admin/owners | native (screen route) |
| /admin/owners/[id] | /s?path=/admin/owners/[id] | native (screen route) |
| /admin/owners/add-car | /s?path=/admin/owners/add-car | native (screen route) |
| /admin/owners/rewards | /s?path=/admin/owners/rewards | native (screen route) |
| /admin/ownership-documents | /s?path=/admin/ownership-documents | native (screen route) |
| /admin/partners | /s?path=/admin/partners | native (screen route) |
| /admin/partners/[id] | /s?path=/admin/partners/[id] | native (screen route) |
| /admin/payouts | /s?path=/admin/payouts | native (screen route) |
| /admin/portals | /s?path=/admin/portals | native (screen route) |
| /admin/progress | /s?path=/admin/progress | native (screen route) |
| /admin/reconciliation | /s?path=/admin/reconciliation | native (screen route) |
| /admin/referral-partners | /s?path=/admin/referral-partners | native (screen route) |
| /admin/referral-partners/[id] | /s?path=/admin/referral-partners/[id] | native (screen route) |
| /admin/reply-channels | /s?path=/admin/reply-channels | native (screen route) |
| /admin/reports | /s?path=/admin/reports | native (screen route) |
| /admin/reviews | /s?path=/admin/reviews | native (screen route) |
| /admin/schedules | /s?path=/admin/schedules | native (screen route) |
| /admin/search | /s?path=/admin/search | native (screen route) |
| /admin/self-healing | /s?path=/admin/self-healing | native (screen route) |
| /admin/send-to-sign | /s?path=/admin/send-to-sign | native (screen route) |
| /admin/send-to-sign/[id] | /s?path=/admin/send-to-sign/[id] | native (screen route) |
| /admin/settings | /s?path=/admin/settings | native (screen route) |
| /admin/settings/[section] | /s?path=/admin/settings/[section] | native (screen route) |
| /admin/settings/call-helper | /s?path=/admin/settings/call-helper | native (screen route) |
| /admin/settings/coverage-affiliate | /s?path=/admin/settings/coverage-affiliate | native (screen route) |
| /admin/settings/guides | /s?path=/admin/settings/guides | native (screen route) |
| /admin/settings/guides/[portal] | /s?path=/admin/settings/guides/[portal] | native (screen route) |
| /admin/settings/incorporation-referral | /s?path=/admin/settings/incorporation-referral | native (screen route) |
| /admin/settings/meta-publishing | /s?path=/admin/settings/meta-publishing | native (screen route) |
| /admin/settings/notifications | /s?path=/admin/settings/notifications | native (screen route) |
| /admin/settings/partners | /s?path=/admin/settings/partners | native (screen route) |
| /admin/settings/partners/[id] | /s?path=/admin/settings/partners/[id] | native (screen route) |
| /admin/settings/profile | /s?path=/admin/settings/profile | native (screen route) |
| /admin/settings/rewards | /s?path=/admin/settings/rewards | native (screen route) |
| /admin/settings/terms | /s?path=/admin/settings/terms | native (screen route) |
| /admin/settings/usage | /s?path=/admin/settings/usage | native (screen route) |
| /admin/shift-claims | /s?path=/admin/shift-claims | native (screen route) |
| /admin/similar-cars | /s?path=/admin/similar-cars | native (screen route) |
| /admin/staff | /s?path=/admin/staff | native (screen route) |
| /admin/staff/[id] | /s?path=/admin/staff/[id] | native (screen route) |
| /admin/staff/[id]/sales | /s?path=/admin/staff/[id]/sales | native (screen route) |
| /admin/staff/[id]/scorecard | /s?path=/admin/staff/[id]/scorecard | native (screen route) |
| /admin/staff/rewards | /s?path=/admin/staff/rewards | native (screen route) |
| /admin/statements | /s?path=/admin/statements | native (screen route) |
| /admin/statements/[id] | /s?path=/admin/statements/[id] | native (screen route) |
| /admin/style-guide | /s?path=/admin/style-guide | native (screen route) |
| /admin/supplier-quotes | /s?path=/admin/supplier-quotes | native (screen route) |
| /admin/timesheet | /s?path=/admin/timesheet | native (screen route) |
| /admin/tolls | /s?path=/admin/tolls | native (screen route) |
| /admin/tolls/[id] | /s?path=/admin/tolls/[id] | native (screen route) |
| /admin/tolls/import | /s?path=/admin/tolls/import | native (screen route) |
| /admin/tolls/new | /s?path=/admin/tolls/new | native (screen route) |
| /admin/tolls/profiles | /s?path=/admin/tolls/profiles | native (screen route) |
| /admin/tolls/read | /s?path=/admin/tolls/read | native (screen route) |
| /admin/tolls/read/[id] | /s?path=/admin/tolls/read/[id] | native (screen route) |
| /admin/townhall | /s?path=/admin/townhall | native (screen route) |
| /admin/townhall/live | /s?path=/admin/townhall/live | native (screen route) |
| /admin/unanswered | /s?path=/admin/unanswered | native (screen route) |
| /admin/visitors | /s?path=/admin/visitors | native (screen route) |
