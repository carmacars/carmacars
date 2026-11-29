# Owner requirements (CarmaCars): standing rules

Every item below is a standing rule from the owner. It stays in force until the owner removes or changes it. Each item has an ID (REQ-###), a status (done, in progress, not started), the owner's own words (short quote), the date first asked, the rule, a Proof line (what implements it) and a "Done when" line (how to prove it works).

How to use this file:
- Read it before any work in this repo (CLAUDE.md).
- Add any new owner instruction here BEFORE work on it starts. Update status and proof in the same commit as the work.
- Every helper brief quotes the relevant items verbatim (REQ id, quote, Done when). Commit messages name the REQ ids.
- Status "done" needs a Proof (change doc, migration or file) and a Test (supabase/tests file or node check). A done item with "Test: GAP" is a known gap: add the test.
- An item is not finished until its Done when line is true in the running site, checked on every relevant page and portal, not a sample. Every Admin upgrade also goes to each relevant staff role's portal.
- Every feature ships with its emails and notifications for every portal type it touches, smooth buttons, no squished text, and the existing design kit look (docs/style-guide.md).
- Only real, cited data on public pages. Never invent a value.

`scripts/check-requirements.mjs` (run by scripts/check-text.sh) fails if this file is missing, an item lacks ID, Status or Done when, or a done item lacks Proof or Test. `node scripts/check-requirements.mjs --export` rewrites docs/owner/requirements.json, which the weekly Admin call deck reads for its "Requirements not done" section (status not done).

Status as of 2026-11-27: "in progress" means built or being built on the named hotfix 2 branch, not yet on main. The ledger of this first pass is hotfix-notes/owner-requests-ledger.md; the first extraction of the owner chat (up to Nov 12) is merged as section 16; the complete pass follows from the owner data export.

## 1. Photos

### REQ-001 Full angle set, identical backgrounds, real photos after
- Status: in progress
- Proof: branch r50-hotfix2-photos (not on main, not live): docs/changes/2026-11-25-r50-hotfix2-photos.md; migration 5080 (app.photo_render_order = the 8 sample angles; app.public_listing_photos: the views in that order, then the real photos cut out); web r48.ts R48_ANGLES and R48_ROOM_PATH, studio-composite.ts (one room for every view of every car). Live check after deploy: a real car page shows the set first, the same room, real photos after; fresh-eyes fixes: an older render that was live stays on the site until its view is made again (prev_live), only exterior check-in and check-out angles go to the image model (app.photo_r48_handover_shot) with a line on the privacy page, the real-photo extras wait while any standard view is waiting (app.photo_r48_views_waiting)
- Test: supabase/tests/99_r50h2_studio_composite.sql (sections 1, 6, 9); web/src/features/listing/r48.test.ts; web/src/features/listing/studio-gate.test.ts
- Asked: Nov 25 (repeated Nov 25 20:13, Nov 27)
- Owner: "generate each vehicle in every single angle ... same angles as the sample photos, same order ... real photos after, still cut out on the same background"
- Rule: every car gets all the sample photos' angles, in exactly the same angles and order as the samples. When a car has no photo for an angle, AI generates that exact car (same rims, same paint, same everything) in that angle. After the AI angles come the real photos, cut out onto the same AI background. Every background looks exactly the same.
- Done when: a real car shows the full sample angle set first, identical backgrounds, real photos after.

### REQ-002 Cutout only on heroes, home and cards
- Status: in progress
- Proof: branch r50-hotfix2-photos (not on main, not live): migration 5080 (worker_listing_result keeps the cover matte and the side cutout in site_cutouts; app.site_studio_covers gives only the cutout with the room); web components/SlotCars.tsx (home, heroes, fleet, delivery and owner pages: cutouts where the sample car stood), components/Picture.tsx StudioTurn (cards: the room once, the cutouts over it). Live check after deploy: heroes, home and sample cards on every page
- Test: supabase/tests/99_r50h2_studio_composite.sql (section 9); web/src/features/listing/r48.test.ts (the cover matte and the side cutout); e2e not run here: GAP for the rendered pages
- Asked: Nov 27
- Owner: "only the cutout is shown, never the full photo with its background"
- Rule: on home pages, heroes and anywhere sample cars are replaced by real cars, show only the cutout, never the full photo with its background.
- Done when: heroes, home and cards show cutout-only images for real cars.

### REQ-003 Side view first, no approval, drive-off hover
- Status: done
- Proof: docs/changes/2026-11-20-r48-motion-covers-filters.md; docs/changes/2026-11-25-r50-car-cards.md
- Test: supabase/tests/99_r48an_renders_identity.sql
- Asked: Nov 20
- Owner: "Side-view first photo (AI-generated if missing, goes live with NO approval), drive-off hover"
- Rule: the first photo is the side view; no approval step; cards have the drive-off hover.
- Done when: every published car card opens on the side view and the hover works.

### REQ-004 Cars with no render still show
- Status: in progress
- Proof: branch r50-hotfix (not on main)
- Test: to be added with the work
- Asked: Nov 25
- Rule: a car with no AI render must still appear in lists and on its page.
- Done when: a car with zero renders is visible on search, home and its own page.

### REQ-005 Find why Gemini fails
- Status: in progress
- Proof: branch r50-hotfix2-photos (not on main, not live): docs/changes/2026-11-25-r50-hotfix2-photos.md ("The cause of a failed check was never stored"); web integrations/photos/gemini.ts geminiCheckImages reports the cause, server/listing-worker.ts records it; migration 5080 app.photo_mark_record keeps it with the photo; the cost guard (app.photo_r48_cost_guard, 3 calls a photo a day, pause and alert). Production cause still unknown: photo_standard fails in production (site_errors Nov 27: POST /api/mcp syntax error at or near ")", fixed in 5080) and no Gemini key here for a real call; 5370: a held or unclaimed studio step now has a reason on photo_standard render_queue and an ops-watch To do (no silent stall)
- Test: supabase/tests/99_r50h2_studio_composite.sql (sections 3, 4, 7, 10); web/src/integrations/photos/gemini-route.test.ts; supabase/tests/99_render_queue_moves.sql (the photo budget hold named with the spend)
- Asked: Nov 25 17:17
- Owner: "Find that actual problem"
- Rule: find and fix the cause of failing image generation that burns usage and money; add a pass-rate guard so failures stop early.
- Done when: the cause is named with evidence and a failed run no longer retries without limit.

### REQ-006 Make and model filters normalised
- Status: done
- Proof: docs/changes/2026-11-20-r48-motion-covers-filters.md
- Test: supabase/tests/99_model_family.sql; web/src/features/vin/model-family.test.ts
- Asked: Nov 20
- Rule: "CLA 250" and "CLA-Class" filter as one family (model_family); same for every make.
- Done when: each filter shows one entry per family.

## 2. Bookings, offers, calendar

### REQ-007 Send the offer works
- Status: in progress
- Proof: merge 38c7572a (r50-hotfix2-infra); web/src/components/Effects.tsx; web/src/features/admin/BookingReview.tsx
- Test: GAP (no test sends an offer and checks the page moves on)
- Asked: Nov 25 21:52 (repeated three times)
- Owner: "Send the offer button isn't working ... says sent but nothing sent, stays on the page"
- Rule: sending an offer sends it, shows a clear confirmation and moves on.
- Done when: an offer sent from Admin reaches the renter (email and site) and the page moves on.

### REQ-008 Ended and returned bookings never block the calendar
- Status: in progress
- Proof: merge 38c7572a (r50-hotfix2-infra); supabase/migrations/5111_r50h2_ended_never_blocks.sql; Done when needs the live site after the combined deploy (CC-10597 and the named booking closed)
- Test: supabase/tests/99_r50h2_hotfix.sql
- Asked: Nov 25 22:02, Nov 27 01:11
- Owner: "ended is blocking the calendar ... returned bookings stay open"
- Rule: an ended or returned booking releases its dates and closes itself.
- Done when: no ended or returned booking competes for dates (CC-10597 and the Yusuf Abbas booking closed).

### REQ-009 Button flow
- Status: in progress
- Proof: merge 38c7572a (r50-hotfix2-infra); web/src/components/Effects.tsx
- Test: GAP (no site-wide button flow test)
- Asked: Nov 25 21:52
- Owner: "when I click a button it shows working then shows the button again ... bad flow and ugly"
- Rule: after a click show a clear confirmation and move on; never flip back to the same button. Site-wide, every page.
- Done when: every action button on every portal shows working, then done, then moves on.

### REQ-010 Report-a-bug pill on phones
- Status: in progress
- Proof: merge 38c7572a (r50-hotfix2-infra); web/src/features/bug-report/bug-report.css; Done when needs the live site after the combined deploy (every portal at phone width)
- Test: web/tests/e2e/bug-report-over-popup.spec.ts
- Asked: Nov 25 22:02
- Owner: "Report a bug button occupies the entire width"
- Rule: the pill is small and never covers the sheet width on phones.
- Done when: checked at phone width on every portal.

### REQ-011 Renter booking page wording and picture
- Status: in progress
- Proof: merge 38c7572a (r50-hotfix2-infra); web/src/features/portal/next-action.ts (wording); the broken picture is not proven
- Test: web/src/features/portal/next-action.test.ts
- Asked: Nov 25 22:08
- Owner: "wtf is add it and why is there a broken picture"
- Rule: clear wording instead of "Next: Add it"; no broken picture.
- Done when: the booking page has plain wording and a working picture for every car.

### REQ-012 Instant booking
- Status: done
- Proof: merge 38c7572a (r50-hotfix2-infra); supabase/migrations/5113_r50h2_instant_complete_profile.sql
- Test: supabase/tests/99_r50h2_hotfix.sql; supabase/tests/99_r35a_request_offers.sql
- Asked: Nov 25 22:08, Nov 27 06:37
- Owner: "Filter by instant booking, not on sample or 01 Motors cars, shown for complete profiles regardless of tier"
- Rule: an instant booking filter; never on sample or 01 Motors cars; shown to renters with complete profiles whatever their tier.
- Done when: the filter works, and a complete-profile renter of any tier sees Book instantly.

### REQ-013 Renter notes and referrer on a request
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5132_r50s_request_note_referrer.sql
- Test: supabase/tests/99_r50s_sales.sql; web/tests/e2e/r50s-sales.spec.ts
- Asked: Nov 27 01:11, 01:13
- Owner: "Renters should be able to add notes on each booking when making a request"
- Rule: renters can add a note on each request and enter "who referred you".
- Done when: both fields show on the request and in Admin and Sales views.

### REQ-014 Staff list on accept
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5133_r50s_sales_people_extension_credit.sql
- Test: supabase/tests/99_r50s_sales.sql
- Asked: Nov 27 01:11
- Rule: every eligible staff member (Jamal was missing) appears in the list when accepting a request.
- Done when: the list matches the active staff roster.

### REQ-015 Sample car data fix
- Status: in progress
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5123_r50i_cc10067_off_calendar.sql; Done when needs the live site after the combined deploy (the migration acts on the live CC-10067 and says why when it does not)
- Test: supabase/tests/99_r50i_insurance_replacements.sql
- Asked: Nov 27 07:07
- Owner: "Cybele A10 CC-10067 should not block the calendar and should not inform the owner"
- Done when: CC-10067 blocks nothing and sends no owner notice.

### REQ-016 Notify on every new request
- Status: done
- Proof: merge 450cd017 (r50-hotfix2-errors); supabase/migrations/5102_r50h2_todo_noise.sql
- Test: supabase/tests/99_r50h2_errors_alerts.sql; supabase/tests/99_r50h2_errors.sql
- Asked: Nov 26 17:38
- Owner: "Why am I not getting notified for requests, only when expiring"
- Rule: notify on every new request, not only when it is about to expire.
- Done when: a new request notifies the right roles at once.

### REQ-017 Sample car inquiries become requests
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5130_r50s_sample_requests.sql
- Test: supabase/tests/99_r50s_sales.sql; web/tests/e2e/r50s-sales.spec.ts
- Asked: Nov 26 22:46
- Rule: an inquiry on a sample car (DOST) becomes a request.
- Done when: a sample car inquiry shows in Requests.

### REQ-018 Calendar terms and layout
- Status: done
- Proof: docs/changes/2026-11-20-r48-ops-screens.md
- Test: supabase/tests/99_r48ops_calendar.sql
- Asked: Nov 16 to 20
- Owner: "a return is a checkout, not a check-in"
- Rule: show the return time; return checkout and post-trip cleaning are two jobs; the long car list must not make the calendar unusable.
- Done when: the calendar is usable with the full fleet and uses these terms.

### REQ-019 Owners book their own car
- Status: done
- Proof: docs/changes/2026-11-20-r48-fees-evidence-hiring.md
- Test: supabase/tests/99_r48fe_fees_evidence_hiring.sql
- Asked: Nov 20
- Rule: owners can book their own car for themselves, family and friends, including a car still onboarding.
- Done when: an owner books a car with status onboarding.

### REQ-020 Return due alert on time
- Status: done
- Proof: merge 450cd017 (r50-hotfix2-errors); supabase/migrations/5102_r50h2_todo_noise.sql
- Test: supabase/tests/99_r50h2_errors_alerts.sql
- Asked: Nov 26 17:06
- Rule: the return due notice goes out at the return time, not two hours later.
- Done when: the notice time equals the return time.

### REQ-021 Check-in visit email wording
- Status: done
- Proof: merge 450cd017 (r50-hotfix2-errors); supabase/migrations/5103_r50h2_push_checkin_copy.sql
- Test: supabase/tests/99_r50h2_errors_alerts.sql
- Asked: Nov 26 17:33
- Rule: the check-in visit email does not read like a pickup check-in.
- Done when: the email says what the visit is.

### REQ-022 Unfinished rentals section
- Status: done
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5120_r50i_insurance_replacements.sql
- Test: supabase/tests/99_r50i_insurance_replacements.sql; web/tests/e2e/insurance-replacements.spec.ts
- Asked: Nov 16 to 20
- Rule: the unfinished rentals section sits where it makes sense; an unfinished rental is never lost ("already saved or discarded").
- Done when: an unfinished rental can always be reopened.

## 3. Insurance replacement rentals and invoices

### REQ-023 Insurance replacement page
- Status: done
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5120_r50i_insurance_replacements.sql
- Test: supabase/tests/99_r50i_insurance_replacements.sql; web/tests/e2e/insurance-replacements.spec.ts
- Asked: Nov 26 22:57 (re-asked Nov 27 07:14)
- Owner: "I don't see you mentioning the insurance portal"
- Rule: a staff page, not a portal: invoices, edit every field, send estimate or invoice, bypass calendar and owner notices, visible to Finance not Field, in the design kit.
- Done when: Finance creates, edits and sends an insurer rental end to end; Field cannot see it.

### REQ-024 Re-send invoices as often as needed
- Status: done
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5120_r50i_insurance_replacements.sql
- Test: supabase/tests/99_r50i_insurance_replacements.sql; web/tests/e2e/insurance-replacements.spec.ts
- Asked: Nov 27 00:33
- Owner: "nothing left to invoice"
- Rule: updated invoices can be re-sent to the insurer or adjuster any number of times, including end of rental and extensions.
- Done when: a re-send works after every change.

### REQ-025 Manual car entry, optional phone and email
- Status: done
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5120_r50i_insurance_replacements.sql
- Test: supabase/tests/99_r50i_insurance_replacements.sql
- Asked: Nov 26 20:57, 21:15
- Owner: "I thought we agreed" (phone and email optional)
- Rule: a car not in the fleet can be typed in; phone and email are optional.
- Done when: a rental saves with a manual car and no phone or email.

### REQ-026 Winter tire fee editable
- Status: done
- Proof: merge 4df06de9 (r50-hotfix2-ops); supabase/migrations/5142_r50h2_winter_tire_fee.sql
- Test: supabase/tests/99_r50h2_winter_tire.sql
- Asked: Nov 25 18:35
- Done when: the fee can be edited on an insurer-billed rental.

### REQ-027 Paste a block of text
- Status: done
- Proof: merge c63e8525 (r50-hotfix2-insurance); web/src/features/insurance/model.ts
- Test: web/src/features/insurance/model.test.ts; web/tests/e2e/insurance-replacements.spec.ts
- Asked: Nov 25 20:42
- Rule: pasting a block of text creates a rental with fields sorted.
- Done when: a pasted claim text fills the rental fields.

### REQ-028 Partner API key
- Status: in progress
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5120_r50i_insurance_replacements.sql (insurer_rental_create through the connector); Done when needs the live site after the combined deploy (a rental made with that partner key)
- Test: supabase/tests/99_r50i_insurance_replacements.sql
- Asked: Nov 27 00:17
- Rule: Mahad's API key creates insurer rentals end to end.
- Done when: a rental created by that key appears with its invoice.

### REQ-029 Direct deposit on invoices
- Status: in progress
- Proof: merge 38c7572a (r50-hotfix2-infra); supabase/migrations/5110_r50h2_pay_offline.sql (the details come from Program settings); Done when needs the live site after the combined deploy (an issued invoice)
- Test: supabase/tests/99_r50h2_hotfix.sql
- Asked: Nov 25 18:35
- Rule: invoices show direct deposit (the account, transit and institution an Admin enters in Program settings; never written in the repository) next to e-Transfer.
- Done when: the issued invoice shows both.

### REQ-030 Late fee on unpaid owner insurance
- Status: done
- Proof: docs/changes/2026-11-20-r48-money-rules.md (migration 3271, setting owner_insurance_late_fee_bps = 500)
- Test: supabase/tests/24_owner_debit.sql; supabase/tests/99_r48rw_owner_money.sql
- Asked: Nov 20
- Rule: 5% late fee (with HST) on unpaid owner insurance, added once to the returned invoice.
- Done when: an overdue owner invoice carries the fee.

## 4. Payments, money

### REQ-031 Cards off while there is no processor
- Status: done
- Proof: merge 38c7572a (r50-hotfix2-infra); supabase/migrations/5110_r50h2_pay_offline.sql; web/src/features/money/card-pay.ts
- Test: supabase/tests/99_r50h2_hotfix.sql; web/src/features/money/card-pay.test.ts
- Asked: Nov 25 22:38 (repeated Nov 26 18:18, Nov 27 07:07)
- Owner: "people still try to pay via credit card"
- Rule: while there is no card processor, checkout and pay links offer e-Transfer and cash only; the Admin setting is off.
- Done when: checkout and links show no card option.

### REQ-032 Commission only on what the salesperson initiated
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5133_r50s_sales_people_extension_credit.sql
- Test: supabase/tests/99_r50s_sales.sql
- Asked: Nov 25 22:13
- Rule: no commission on an extension or next payment the salesperson did not start (Tibirica case); commission follows whoever did the extension.
- Done when: the Tibirica case pays no commission.

### REQ-033 Owner payouts at each owner's split
- Status: in progress
- Proof: branch r50-hotfix2-ops (not on main)
- Test: to be added with the work
- Asked: Nov 16 to 20
- Owner: "Owner payouts must use each owner's agreed split"
- Rule: audit every owner statement; shareholder cars keep 90% of the total collected; deposits held 30 days.
- Done when: every statement matches the stored terms.

### REQ-034 Extensions, debit deposits, speeding, gift cards
- Status: done
- Proof: docs/changes/2026-11-20-r48-money-rules.md; docs/changes/2026-11-23-r49-gift-cards.md
- Test: supabase/tests/99_r48_money_rules.sql; supabase/tests/99_r49_gift_cards.sql
- Asked: Nov 16 to 20
- Rule: extension money view; salespeople can turn on debit deposits; speeding charges at 180, 220 and 300 km/h (highest tier only); gift cards, vouchers, gifted rentals.
- Done when: each exists and is covered by a test.

### REQ-035 Evidence for every fee
- Status: done
- Proof: docs/changes/2026-11-20-r48-fees-evidence-hiring.md
- Test: supabase/tests/99_r48fe_fees_evidence_hiring.sql
- Asked: Nov 20
- Owner: "EVERY fee instance needs evidence attached"
- Rule: gather evidence automatically; ask staff when it cannot be; a fee with missing evidence is blocked. Dispute kit covers every fee type.
- Done when: no fee can be charged without evidence or an Admin override reason.

### REQ-036 Non-return, improper return, theft, tires and roadside fees
- Status: done
- Proof: docs/changes/2026-11-20-r48-fees-evidence-hiring.md
- Test: supabase/tests/99_r48fe_fees_evidence_hiring.sql
- Asked: Nov 20
- Rule: $1,000, $250, $1,500 plus actual costs; tire and roadside at actual cost plus $50 admin; "Roadside assistance included" wording stays.
- Done when: fee types and agreement clauses exist.

### REQ-037 Stripe dispute pack
- Status: in progress
- Proof: branch h57e-money (not on main, not live): migration 5350 (dispute_packs.due_at; app.dispute_pack_view with the checklist: the renter's licence front and back, the selfie, other IDs, the signed agreement, built, submitted; app.dispute_pack_prepare raises the Admin To do "Submit the dispute pack" due at the deadline, alerts 5, 2 and 1 days before; app.dispute_pack_add_id adds the partner's ID on legal hold and rebuilds the pack; public.server_dispute_evidence prints it beside the licence and selfie; app.dispute_pack_mark_submitted, Admins only); web DisputePack.tsx on the Agreement card, the To do on Today, connector tools dispute_pack, dispute_pack_prepare, dispute_pack_mark_submitted; guide 5351 (Admin, Requests, offers and bookings). Left after deploy: an Admin uploads the partner's ID on CC-10468 and prepares the pack due Dec 7; the owner submits it in the Stripe Dashboard and presses Mark submitted
- Test: supabase/tests/99_h57e_money.sql (section 5)
- Asked: Nov 25 17:37
- Owner (Nov 29 08:42): "i added the pdfs to the stripe dispute but u didnt upload the customer signature, do that and make sure the customer information is accurate"
- Rule: pack for CC-10468 with renter ID, selfie and partner ID; deadline Dec 7.
- Done when: the pack is complete and submitted by the owner.

### REQ-038 Record e-Transfers
- Status: in progress
- Proof: branch h57e-money (not on main, not live): migration 5350 (etransfer_receipts: each bank e-Transfer email and Interac text to the Quo line once; app.etransfer_receive matches the booking by its number in the message or by the one open request of that amount from that renter into the Check e-Transfer of 3610; no match: the Finance To do "Match e-Transfer" and staff_etransfer_unmatched; sent back by Finance: open to match again); web /api/inbound/etransfer, features/money/etransfer-notice.ts, the Quo webhook (server/phone.ts), scripts/turo-gmail.gs, the To do on Today, connector tools etransfer_receipts, etransfer_receipt_match; guide 5351 (Finance). Recording stays Finance's one tap (an email or a text can be forged). Left after deploy: run "setup" of the Apps Script in the mailbox that gets the e-Transfer emails
- Test: supabase/tests/99_h57e_money.sql (sections 2 to 4, 6); web/src/features/money/etransfer-notice.test.ts
- Asked: Nov 25 23:13
- Rule: e-Transfers paid are recorded on their bookings from Quo and bank emails.
- Done when: no paid e-Transfer is unrecorded.

### REQ-039 Finance dashboard
- Status: done
- Proof: docs/changes/2026-11-23-r49-finance.md
- Test: supabase/tests/99_r49fin_finance.sql
- Asked: Nov 20
- Done when: the finance dashboard shows bank balances and payouts.

## 5. Tolls and expenses

### REQ-040 Tolls and tickets reader
- Status: done
- Proof: merge 4df06de9 (r50-hotfix2-ops); supabase/migrations/5140_r50h2_tolls_407.sql; supabase/migrations/5147_r50h2_toll_hold.sql
- Test: supabase/tests/99_r50h2_tolls_407.sql; web/src/features/tolls/parse.test.ts
- Asked: Nov 25 20:42 (repeated)
- Owner: "never fixed the tolls and tickets reader ... super broken, especially 407, urgent"
- Done when: a 407 statement is read and matched to bookings.

### REQ-041 Expenses
- Status: done
- Proof: merge 4df06de9 (r50-hotfix2-ops); supabase/migrations/5143_r50h2_expense_receipts.sql
- Test: supabase/tests/99_r50h2_expense_receipts.sql; web/src/features/expenses/receipt-read.test.ts; web/tests/e2e/r50h2-ops-uploads.spec.ts
- Asked: Nov 25 23:39
- Rule: several receipt pictures per expense; auto read amount, category and car; posts to the owner statement.
- Done when: a receipt photo creates a posted expense.

## 6. Comms

### REQ-042 Email, Quo, Twilio, SES all working
- Status: in progress
- Proof: branch r50-hotfix2-comms (not on main): docs/changes/2026-11-27-r50-hotfix2-comms.md; 5092 (SES reports read as JSON strings, so SES sends whichever send-outbox build runs), 5090 (Quo texts), 5091 and 5092 (browser calls)
- Test: supabase/tests/99_r50h2_ses_contacts.sql; supabase/tests/99_r50h2_texts_recover.sql; web/src/features/phone/voice.test.ts; web/tests/e2e/r50h2-call-screen.spec.ts
- Asked: Nov 25 17:23
- Owner: "Amazon SES, Quo messages, Twilio calls ... all need to be working"
- Rule: emails go through Amazon SES first, texts through Quo, calls through Twilio in the browser; each one works on its own after a deploy, without a manual step.
- Done when: a test of each channel succeeds.

### REQ-043 No false email usage warnings
- Status: in progress
- Proof: branch r50-hotfix2-comms (not on main): 5091 (the day's limit counts SES, Cloudflare and Resend; the month test counts Resend only; the portal warning stays quiet while SES sends)
- Test: supabase/tests/99_r50h2_email_meter_auto_replies.sql
- Asked: Nov 25 20:13
- Owner: "still getting emails that we're almost out of email usage ... even though we switched to SES"
- Rule: the email usage warning and the email cap track the capacity of every provider that sends (SES included), not Resend's free 100 a day.
- Done when: warnings track SES, not the old cap.

### REQ-044 Auto replies on
- Status: in progress
- Proof: branch r50-hotfix2-comms (not on main): 5091 (the auto-reply gate asks app.ai_allow('faq_reply'), so the server's own model answers once Workers AI's share of the day is used; faq_reply is private: never Gemini's free tier, the owner can change this). WhatsApp auto replies also need the WhatsApp Business phone number id (owner).
- Test: supabase/tests/99_r50h2_email_meter_auto_replies.sql; web/src/integrations/ai/chain.test.ts
- Asked: Nov 26 16:49
- Rule: auto replies work for texts and socials; find why they stopped. A renter's message goes only to our own AI models by default (no owner quote on this default: it is the review's privacy choice, for the owner to confirm).
- Done when: a test text and a social message get a reply.

### REQ-045 No stale text burst
- Status: in progress
- Proof: branch r50-hotfix2-comms (not on main): 5090 (any text Quo takes after the newest failure clears "Sign-in codes by text"; a sign-in code refused for credits pauses texts and one that goes ends the pause; while paused, a due text waits up to text_retry_paused_minutes (30) for the probe, then goes by email). Owner decision open: this holds and retries a waiting text instead of dropping it; texts past their drop rules (app.text_drop_reason) are still dropped.
- Test: supabase/tests/99_r50h2_texts_recover.sql
- Asked: Nov 20
- Rule: when Quo credits return, texts recover by themselves (no manual reset) and stale queued texts are dropped; email is the fallback while credits are out; phone alerts never turn themselves off.
- Done when: each is covered by a test.

### REQ-046 In-site calling
- Status: in progress
- Proof: branch r50-hotfix2-comms (not on main): web/src/features/phone/voice.ts and VoiceDock.tsx (call screen: name, number, timer, Mute, Keypad, Speaker and microphone choice, Hold, End always on, End stops a call still starting, one call per tap, switching apps keeps a connected call); 5092 (contacts: only phone staff, Sales see their own leads masked, names included)
- Test: web/src/features/phone/voice.test.ts; web/tests/e2e/r50h2-call-screen.spec.ts; supabase/tests/99_r50h2_ses_contacts.sql
- Asked: Nov 25 23:06, Nov 26 17:56, Nov 27 07:14 (repeated)
- Owner: "Website calling ugly ... mute, speaker, mic choice, native look"
- Rule: salespeople calls work; hang up works; native-call look; keypad to type any number.
- Done when: a sales call connects, mutes, switches mic and hangs up.

### REQ-047 Restrict numbers and risky words
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5137_r50s_call_text_guard.sql (the only migration with it)
- Test: supabase/tests/99_r50s_sales.sql
- Asked: Nov 26 18:07
- Rule: salespeople cannot text phone numbers on the main line; flag phone numbers, swearing and risky words said on calls.
- Done when: both flags raise an Admin item.

### REQ-132 A Twilio line for every staff member behind a Quo extension
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5200 (staff_phone_lines, staff_phone_line_secrets with no browser grant, ringing one person, staff_line_missed and staff_line_ready); web/src/server/staff-lines.ts (Get a number shows Twilio's price, Buy needs that price, never from a test server), features/phone/StaffLine.tsx, MyLine.tsx, twilio-call.ts incoming; the Quo owner steps in docs/changes/2026-11-27-r51-staff.md (Quo's API has no call flow endpoint). Nothing bought yet: the owner presses Buy per person
- Test: supabase/tests/99_r51_staff_lines.sql; web/src/features/phone/staff-lines.test.ts
- Asked: Nov 27 17:29
- Owner: "i need all staff to have a dedicated twilio line that corresponds with an extension number that is on quo, so that all staff can get incoming calls to their portals and their apps via their extension numbers that forward to their twilio phone numbers (nobody will ever know what those numbers are)"
- Rule: each staff member has an extension number and their own Twilio number. A call to that number rings only that person's portal and app (the browser phone). Nobody else rings; a missed call is logged and alerts that person. The Twilio number is never shown to staff or renters; Admin sees its last 4 digits only. Buying a number costs money: only an Admin buys one, with a button that shows the monthly cost and asks for confirmation; tests and jobs never buy numbers. Quo's API cannot create a phone menu option or a forward, so the owner adds each extension in Quo by hand (steps in the change doc).
- Done when: an Admin gets a line for a staff member after confirming the cost shown; a call to that line rings only that person's portal or app; no screen, email or read gives the full number to anyone; the Quo steps are in the change doc.

### REQ-136 Insurer emails that bounce are caught, retried and never silent
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5204 (email_bounces, app.server_email_bounce, insurers.claims_email and claims_phone, the version marked bounced, the To do with the allowlist request, the fallback send, insurer_delivery); web/src/app/api/inbound/bounce, features/email-bounces/ndr.ts, scripts/turo-gmail.gs (owner: paste and run setup), send-outbox X-Outbox-Ref; DMARC recommendation in docs/changes/2026-11-27-r51-staff.md (DNS not changed)
- Test: supabase/tests/99_r51_insurer_bounces.sql; web/src/features/email-bounces/ndr.test.ts
- Asked: Nov 27 18:22
- Owner: "emails coming from blindspotcarrental @ carmacars are not getting passed insurance's firewall. can u fix that and make sure it doesnt happen again"
- Rule: the cause is the insurer's accept list (550 5.7.129 RestrictedToRecipientsPermission; SPF, DKIM and DMARC passed), so the site cannot make the insurer accept the email; it makes every refusal visible and acted on. The site reads bounces (NDR and delivery reports) of insurer emails, marks the send failed on the invoice version and the booking, and raises one Admin To do with the reason, the adjuster, the insurer's general claims contact and an allowlist request ready to send. Insurers have a fallback claims email and phone; a bounced invoice or estimate goes again to the fallback once, in Blind Spot branding, never naming CarmaCars. Admin sees each insurer email's delivery (sent, delivered, bounced). DNS is not changed by Claude: moving DMARC from p=none to p=quarantine is a recommendation once every sender is aligned.
- Done when: a bounce email for an insurer invoice marks that version bounced, logs it on the booking, raises the To do with the allowlist request, and sends the invoice again to the claims email when one is on file; the booking page shows each version's delivery.

### REQ-137 Insurer emails never go from rent@carmacars.ca
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5204 (app.insurer_not_from_rent on notification_catalogue, email_reply_to and notification_outbox); the catalogue already sends as blindspotcarrental@carmacars.ca; docs/changes/2026-11-27-r51-staff.md. SES sends it once the owner sets the SES keys (docs/email-providers.md); Resend until then
- Test: supabase/tests/99_r51_insurer_bounces.sql; web/src/features/insurance/insurer-sender.test.ts
- Asked: Nov 27 18:43
- Owner: "DO NOT SEND IT FROM RENT@CARMACARS.CA"
- Rule: insurer emails never go from rent@carmacars.ca: not as the From, not as the reply-to, not as the envelope sender, not as a Gmail send-as alias of rent@. The site sends them itself as blindspotcarrental@carmacars.ca (SES with its aligned MAIL FROM once the SES keys are set; Resend until then). A check fails the build if any insurer email template or sender setting uses rent@, and the database refuses such a setting. The Gmail alias or Workspace idea is dropped. The Definity bounce (5.7.129) is the recipient's accept list: the bounce To do work (REQ-136) stays.
- Done when: the build check and the database refuse rent@ in any insurer email's template, From, reply-to or outbox row, and every insurer email sent shows blindspotcarrental@carmacars.ca as its sender.

## 7. Alerts, To do's, self-heal

### REQ-048 Alerts and To do's do not pile up
- Status: in progress
- Proof: merge 450cd017 (r50-hotfix2-errors); supabase/migrations/5102_r50h2_todo_noise.sql; supabase/migrations/5104_r50h2_heal_bug_reports.sql; Done when needs the live site after the combined deploy (the open alert count stays at real items)
- Test: supabase/tests/99_r50h2_errors.sql; supabase/tests/99_r50h2_errors_alerts.sql
- Asked: Nov 16 to 20, Nov 26 06:31 (repeated)
- Owner: "permanent fix, I keep having to tell you"
- Rule: the site heals itself from a built-in database of fixes; resolved items close; no "jobs locked and left behind" noise; deduplicate.
- Done when: the open alert count falls to real items only and stays there.

### REQ-049 Less Admin homework
- Status: in progress
- Proof: branch hotfix-academy (r50 hotfix 2): migration 5262 (a republished guide chapter is logged against its academy sections, no review flag; the flags already set cleared and logged; the Admin guide text); /admin/academy has no To review card. Earlier part: branch r50-hotfix2-errors
- Test: supabase/tests/99_r34n_academy_gate.sql (section 6); supabase/tests/99_r50h2_academy_answers.sql
- Asked: Nov 26 07:25
- Owner: "too much homework in the admin portal ... figure out on its own"
- Owner, Nov 28 11:28: "on the Academy page, there's still a massive to review section, which is irritating because I thought I told you to remove all of the shit that can be done by you across the whole portal, including all the review stuff and shit like that. It shows up in many sections where you're just giving me homework for things that realistically I don't really need to do, and you can figure it out."
- Rule: no "to review" or approval queue for anything the system can decide itself (academy content, guides, generated media, data fixes); it is applied automatically and only real decisions (money out, hiring calls, legal) reach the owner. Applies to every portal.
- Owner (Nov 28 16:15), asked whether social posts keep their review: "Yes social posts need review"
- Exception: social media drafts and the content calendar keep their approval queue.
- Done when: what the system can resolve is resolved without a task; social drafts and the content calendar still wait for approval.

### REQ-050 Guide changes need no owner review
- Status: in progress
- Proof: branch r50-hotfix2-errors (not on main)
- Test: to be added with the work
- Asked: Nov 26 02:46
- Rule: guides and academy match the app automatically; the owner does not approve guide changes. When a layout or flow changes, guides, academy, quizzes and videos stay accurate.
- Done when: the automatic check passes and no approval step remains.

### REQ-051 Customisable notifications
- Status: done
- Proof: docs/changes/2026-11-20-r48-rewards-calendar-notify.md
- Test: supabase/tests/99_r48rw_rewards_calendar_notify.sql
- Asked: Nov 20
- Rule: every user type can customise notifications; locked ones (security, legal, fees, receipts, booking changes, return reminders) cannot be turned off.
- Done when: each portal has a notifications page.

### REQ-052 Quiet admin email
- Status: done
- Proof: docs/changes/2026-11-25-r50-admin-email-quiet.md
- Test: supabase/tests/99_r50_admin_email_quiet.sql
- Asked: Nov 20
- Rule: admin emails come as a digest; crash To do's are grouped.
- Done when: no per-event email flood.

## 8. Field staff

### REQ-053 Pause field shifts
- Status: in progress
- Proof: branch r50-hotfix2-academy (not on main)
- Test: to be added with the work
- Asked: Nov 26 14:42, Nov 27 07:13
- Owner: "Pause the shifts for field staff"
- Done when: field shifts are off until the owner turns them on.

### REQ-054 Field staff see the day's work
- Status: in progress
- Proof: branch r50-hotfix2-ops (not on main)
- Test: to be added with the work
- Asked: Nov 26 18:13 ("I had told you"), Nov 27 07:12
- Rule: field staff on shift see every pickup and return that day; unassigned days go to the nearest shift; unfinished work carries into the next shift; they see work for days before the next shift.
- Done when: a field user on shift sees all that day's jobs.

### REQ-055 Photos for past bookings
- Status: in progress
- Proof: branch r50-hotfix2-oldphotos (not on main): migrations 5185 to 5187, docs/changes/2026-11-27-r50h2-old-photos.md; fresh-eyes fixes: photos added later hidden from the renter and the owner, capture time only inside the booking's dates, 200 photos a report, 30 plate reads a person a day
- Test: supabase/tests/99_r50h2_old_photos.sql; web/src/features/old-photos/old-photos.test.ts; web/tests/e2e/r50h2-old-photos.spec.ts
- Asked: Nov 26 14:43, Nov 27 07:12
- Rule: upload check-in and out photos for previous bookings, in bulk; field staff can see those bookings.
- Done when: a past booking accepts bulk photos.

### REQ-056 Shift claims need approval
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5136_r50s_shift_claim_approval.sql
- Test: supabase/tests/99_r50s_sales.sql
- Asked: Nov 26 18:26
- Rule: shift claims for sales need Admin approval.
- Done when: a claim waits for Admin.

### REQ-057 Damage and smoking evidence
- Status: done
- Proof: docs/changes/2026-11-20-r48-fees-evidence-hiring.md
- Test: supabase/tests/99_r48fe_fees_evidence_hiring.sql
- Asked: Nov 20
- Rule: unclean return needs 3 or more guided photos and a description; the fee drafts for review.
- Done when: a return cannot complete without them.

### REQ-133 Cleaning is not a step after every return
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5202 (booking_after_status: available unless app.return_needs_cleaning; a report changed to need cleaning moves an available car to cleaning)
- Test: supabase/tests/99_r51_return_clean.sql
- Asked: Nov 27 17:29
- Owner: "these cleaning jobs seem like a headache"
- Rule: cleaning never blocks a booking and the detail job closes it (REQ-129, 5195). A car goes straight back to available after a return, unless the return report says it needs cleaning (cleanliness other than clean); only then is it in cleaning until the detail job is done.
- Done when: a return with a clean report leaves the car available; a return whose report says it needs cleaning puts it in cleaning; the detail job marked done makes it available.

## 9. Sales, leads, hiring

### REQ-058 Lead-generator portal
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5134_r50s_lead_generators.sql
- Test: supabase/tests/99_r50s_sales.sql; web/tests/e2e/r50s-sales.spec.ts
- Asked: Nov 25 19:24
- Rule: a portal for Eric: enter owner leads, hand to closers, $100 flat per closed owner lead.
- Done when: a closed lead pays $100.

### REQ-059 Recruit invite links
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5135_r50s_recruit_links.sql
- Test: supabase/tests/99_r50s_sales.sql
- Asked: Nov 26 01:02
- Rule: in-person salespeople refer recruits by invite link; interview required; tracked under the referrer.
- Done when: a recruit is tracked to the referrer.

### REQ-060 No leads in academy
- Status: in progress
- Proof: branch r50-hotfix2 (not on main)
- Test: to be added with the work
- Asked: Nov 25
- Rule: salespeople stuck in the academy get no leads.
- Done when: the lead list is empty for them.

### REQ-061 Duplicate leads merge
- Status: in progress
- Proof: branch r50-hotfix2-sales (not on main)
- Test: to be added with the work
- Asked: Nov 16 to 20, Nov 26 22:52
- Done when: the same person is one lead.

### REQ-062 Visitor numbers are real
- Status: in progress
- Proof: branch r50-hotfix2-errors (not on main)
- Test: to be added with the work
- Asked: Nov 25 20:58
- Owner: "Visitor numbers seem high af"
- Done when: bots are excluded and the count is explained.

### REQ-063 Applicants and referrals
- Status: in progress
- Proof: merge 52ff1ccb (r50-hotfix2-seo); supabase/migrations/5161_r50h2_interview_reminders.sql (applicants who skip the interview are chased); Done when needs the live site after the combined deploy (drop-off falls)
- Test: supabase/tests/99_r50h2_seo_hiring_traction.sql
- Asked: Nov 20, Nov 26 06:23
- Rule: a referral to Sales is one click and pre-filled; applicants who skip the interview are chased; hiring answers pay questions from the known role pay.
- Done when: drop-off falls and referrals pre-fill.

### REQ-064 Rushaan off Sales
- Status: in progress
- Proof: branch r50-hotfix2-sales (not on main)
- Test: to be added with the work
- Asked: Nov 25 19:15
- Done when: the staff role is changed in Admin.

## 10. Staff portals and academy

### REQ-065 No VA label for in-person staff
- Status: in progress
- Proof: branch r50-hotfix2-labels (not on main)
- Test: to be added with the work
- Asked: Nov 27 02:34 (mentioned many times)
- Owner: "still says VA as a role for my in-person staff"
- Done when: no screen, email or guide labels in-person staff as VA.

### REQ-066 Demo portals
- Status: done
- Proof: merge 32e867b2 (r50-hotfix2-ux); web/src/features/demo/DemoPortals.tsx
- Test: web/src/features/demo/model.test.ts; web/tests/e2e/r50h2-ux.spec.ts
- Asked: Nov 25 20:41
- Rule: staff can open a demo renter and a demo owner portal.
- Done when: both open from a staff portal.

### REQ-067 Academy
- Status: in progress
- Proof: branch r50-hotfix2-academy at 31356c07 (not on main): supabase/migrations/5170 to 5172
- Test: supabase/tests/99_r50h2_basics_routing.sql (92 assertions: basics, pay and hours hold and release, stuck sections, Admin access, audit)
- Asked: Nov 27 01:12, 05:02, 12:36, 15:05
- Owner (Nov 27 12:36): "Pay for hours should also be held until academy is passed. Field staff must finish entire academy. Same with customer service and fleet and finance."
- Owner (Nov 27 15:05): "Portal stays locked for field staff and customer service and finance and fleet until they finish the full academy"
- Rule: the first sections (more than 3) unlock work for Admins and Sales; Field, customer service, Finance and Fleet need the full academy before the portal opens; the full academy is needed for payouts; shorter; lessons match questions; stuck or repeated errors force that section; Admin opens any lesson and quiz; wrong-answer wait 2 minutes with one fix. Payouts held until the entire academy is passed cover hours and shift pay too, plus commission, bonus, referral and contractor payouts, for Field, customer service, Fleet and Finance; held pay is never lost (paid in full on the first pay run after the pass); an Admin can waive per person with a reason; one Program setting turns the hours part off (on by default).
- Done when: each rule is testable in the academy; an hourly or shift pay line for a Field, customer service, Fleet or Finance person who has not passed the full academy is held, and is paid on the first pay run after they pass; a Field, customer service, Finance or Fleet person who has not passed the full academy reaches only the academy and onboarding pages (agreement, documents, pay details); every other staff page sends them to the academy.

### REQ-068 Academy videos
- Status: not started
- Proof: none yet
- Test: to be added with the work
- Asked: Nov 27 01:19, 05:04
- Rule: check rendered videos have audio, then cheapest animated option.
- Done when: videos have audio.

### REQ-069 Staff agreement and rewards
- Status: done
- Proof: docs/changes/2026-11-20-r48-rewards-calendar-notify.md; docs/changes/2026-11-24-r50-sign-first.md
- Test: supabase/tests/99_r48rw_rewards_calendar_notify.sql; supabase/tests/99_r50ow_sign_first.sql
- Asked: Nov 20
- Rule: agreement before academy; staff rewards (15% off, free days per 100); VAs get no rental perks.
- Done when: each is built per the rules.

### REQ-130 Academy: answer yourself, no AI or computer use
- Status: in progress
- Proof: branch r51-staff (not on main, not live): docs/changes/2026-11-27-r51-staff.md; migration 5199 (app.academy_integrity_reasons, academy_quiz_submit voids and alerts academy_integrity, Admin read academy_voided); web/src/features/academy/integrity.ts and Study.tsx (the disclaimer on every question, paste and copy blocked, focus, pointer, isTrusted, webdriver, driver markers, devtools probe); the sentence in docs/source/va_agreement.md 2.4 and field_staff_agreement.md 2.3 (for the owner's lawyer); guides 5207. No web page can fully stop an AI agent: detectable, not impossible
- Test: supabase/tests/99_r51_academy_integrity.sql; web/src/features/academy/integrity.test.ts
- Asked: Nov 27 17:29
- Owner: "put it on the academy on each question as a disclaimer somewhere that computer use is not allowed and carmacars will sue u and make sure that it just makes sure that they cant use ai and claude chrome to complete the tests"
- Owner, Nov 28 11:14 (supersedes the per-question placement): "You've spammed the training questions with that disclaimer. That's not the right workaround at all. That just looks ugly. And why does it say null tries left?"
- Rule: the quiz shows once, at its top, in small muted text: "Answer yourself. Using AI tools, browser agents or computer-use software on this test is not allowed and breaks your agreement; CarmaCars may take legal action." The staff agreements say the same (no other legal terms; the owner's lawyer reviews the wording). The quiz blocks paste into answers, records focus loss and tab switches, flags answers faster than a floor per question, hands out questions and options in a random order, and detects automation signals (navigator.webdriver, automation markers that drivers and extensions inject, events not made by a person, a mouse that jumps without moving). A flagged attempt is voided, kept on record with its reasons, and Admin gets an alert. No web page can fully stop an AI agent: these checks make it detectable, not impossible.
- Done when: a started quiz shows the disclaimer once at its top (not under each question) and never says "null tries left"; a submit carrying an automation signal, a paste or too many focus losses is recorded as a voided attempt with its reasons, never as a pass, and Admin gets the alert; the staff agreement texts carry the sentence.

### REQ-131 Managers see their team
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5201 (staff_profiles.is_manager, manager_id; staff_manager_set, staff_team_set, my_team, team_member, my_roles manager); web/src/features/team, /staff/team, Admin > Settings > Staff Manager column, the app's Profile My team; guide va/my-team (5207)
- Test: supabase/tests/99_r51_managers.sql; web/src/features/team/model.test.ts; web/src/features/staff/nav.test.ts
- Asked: Nov 27 17:29
- Owner: "also i need to be able to set staff to managers that have insight on the staff that are assigned to them"
- Rule: Admin marks a staff member as a manager and assigns staff to them. A manager sees, read only, each team member's hours, academy progress, KPIs, pay owed, field jobs and activity, with the same masking as Admin, in the staff portal and the app, with a guide chapter. A manager never changes a team member's records from this view.
- Done when: an Admin sets a manager and a team; the manager's My team page shows those facts for their team only and refuses anyone else; the app opens it from Profile; the guide chapter describes it.

### REQ-134 Academy: retry the wrong ones first, shorter wait, fewer steps
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5203 (wait 2 to 1 minute; 4 questions that tested the same thing twice dropped; 2 wrong answers corrected); Study.tsx Try again in one press; the list in docs/changes/2026-11-27-r51-staff.md. The fix of only the wrong ones before any wait is 5070 (r50-hotfix2, not live)
- Test: supabase/tests/99_r50h2_academy_leads.sql; supabase/tests/99_r48_academy_guides.sql
- Asked: Nov 27 17:45
- Owner: "the academy wait time when getting things wrong is too long and they need to have 1 chance to retry the wrong questions before it starts the wait time. also i think theres a lot of redundant sections or questions and just unnecessary steps. it needs to be easier"
- Rule: after a quiz below the pass mark, the person retries only the wrong questions once, straight away; the wait starts only if that retry fails. The wait is half of what it was (REQ-067 set 2 minutes: now 1 minute). Sections and questions are audited per role: duplicates merged, questions that test the same thing twice dropped, steps that add clicks without teaching removed; the change doc lists what was removed.
- Done when: a failed first try offers the retry of only the wrong questions with no wait; a failed retry waits 1 minute; the change doc lists every section, question and step removed.

### REQ-135 Easy onboarding: every blocking screen has its next button
- Status: in progress
- Proof: branch r51-staff (not on main, not live): docs/changes/2026-11-27-r51-staff.md; migrations 5197 (on hotfix 2; was 5304) and 5205 (the pay step last) (app.staff_agreement_now clears the agreements job's wait and 5-try stop; staff_agreement_help alerts the Admins; staff_welcome gains the pay step and next); web/src/app/staff/welcome/page.tsx (a big button per step, stepAction in features/academy/gate.ts), features/staff-onboarding/SignNow.tsx, server/actions/onboarding-now.ts; guides 5198. Why production Jamal had no agreement (waiting, failed or stopped) is not readable through the connector
- Test: supabase/tests/99_r51_easy_onboarding.sql; web/src/features/academy/gate.test.ts
- Asked: Nov 27 17:45
- Owner: "jamal got the academy waived for him and now it says your agreement first and theres no buttons to click anywhere other than resign. this is bad ui, he needs to have things to click to finish up his profile so he can start using his portal. he needs extremely easy steps to follow for getting access to portals. all staff should have easy flows."
- Rule: the agreement step always offers Sign now: it makes the agreement at once when there is none (also after the automatic job gave up) and opens it to sign; if it still waits for something, the page says exactly what, with a button for what the person gives and an alert to Admin for what only Admin gives. Welcome is one checklist for every staff role: each remaining step is one big button (Sign agreement, Set availability, Join the WhatsApp group and Confirm, Pay details), done steps ticked, and the portal opens when the list is done. No blocking screen is a dead end.
- Done when: a staff member in Jamal's state (Sales and Field, academy waived, no agreement made, availability not set, WhatsApp not confirmed) sees a big button for each step left on Welcome, Sign now makes and opens the agreement, and every blocking screen links to its next step.

### REQ-138 Managers follow up on their staff, and pass a Manager academy section
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5206 (team_followups, job_team_followups hourly, job_team_weekly Monday, the Managers academy path and section, team_followup_done); web/src/features/team/pages.tsx (Follow up card: Call, Text, Mark followed up); guide va/my-team (5207). Follow-ups are on My team and the alerts, not the function To do queues
- Test: supabase/tests/99_r51_manager_followups.sql; web/src/features/team/model.test.ts
- Asked: Nov 27 19:45
- Owner: "Managers should be following up on their assigned staff and what not and get academy shit for it"
- Rule: a manager gets To dos for their own team: a member stalled in the academy 2 days or more, onboarding steps still open, a missed field job or shift, KPIs below target, and their own follow-ups that are overdue. Each has one-tap actions: message, call, and mark followed up with a note. The manager gets a weekly team summary. A Manager section of the academy (how to follow up, coach, escalate, approve hours) is on every manager's path, wired like the other role sections, and must be passed before the follow-up tools open.
- Done when: a manager of a stalled or behind team member gets the To do with message, call and followed-up actions; the weekly summary arrives; the Manager section is on their academy path and My team's follow-ups wait until it is passed.

### REQ-139 One deployment: a failed run absorbs the queued work
- Status: in progress
- Proof: this release (r50-hotfix2) carries R50 hotfix 2, R51 and the R51 review fixes in one CI run with deploy
- Test: GAP (process rule, checked by the release log)
- Asked: Nov 27 21:19
- Owner: "every time the run fails, just merge all the future stuff that we've talked about into that same deployment. Don't just create multiple deployments unnecessarily."
- Rule: when a release run fails, the next finished work is merged into that same release before the rerun. No second release is cut while one is pending.
- Done when: every release log shows one deployment per pending release, with queued work folded in after each failure.

### REQ-140 Visitors week over week, on the connector
- Status: in progress
- Proof: supabase/migrations/5211_r51_visitor_weeks.sql (app.visitor_weeks, api_call wrapper); web/src/features/api-access/tools.ts (visitor_weeks)
- Test: supabase/tests/99_r51_visitor_weeks.sql; web/src/features/api-access/tools.test.ts
- Asked: Nov 27 22:28
- Owner: "How many users am I getting week over week"
- Rule: Claude can read the site's visitors week by week (visits, new visits, unique browsers, sign-ups, requests, bookings) through the Admin connector, bots and staff left out.
- Done when: the visitor_weeks tool answers on production with the last 12 weeks.

### REQ-141 The plate is asked after the car is registered, not at the application
- Status: in progress
- Proof: supabase/migrations/5212_r51_plate_later.sql (app.plate_missing; the fleet route and the VIN list no longer refuse a car without a plate; To do plate_needed and the email owner_plate_needed once per car, only while onboarding or ready to list, to an owner with a login who is not a test owner, never on the application insert; ops_do vehicle_plate_set for the owner and staff; no publish or handover without a real plate, no override); web/src/features/owner/apply-schema.ts (plate optional), web/src/features/onboarding/steps.ts (Add the plate step), web/src/app/owner/vehicles/[id]/page.tsx (#plate form), web/src/features/vehicle-page/VehiclePage.tsx (Plate needed, Admin and staff); emails/src/emails/owner_plate_needed.mjs. Live once r50-hotfix2 deploys
- Test: supabase/tests/99_r51_plate_later.sql; web/src/features/vehicles/plate.test.ts; web/src/features/onboarding/steps.test.ts; web/src/features/owner/fleet-route.test.ts
- Asked: Nov 27 23:40
- Owner: "U ask owners for their plate when the plate gets registered after the owners apply. It's a broken process"
- Rule: the owner application never requires the plate (a car is often registered after the owner applies). A car without a real plate (empty or a placeholder such as XXXXXXXX) gets an "Add the plate" step for the owner (portal step, email first) and a To do for Fleet; the plate is required before the car is published or handed over, never at the application.
- Done when: an owner can apply with no plate; the owner portal and Fleet see the missing-plate step; a car with no real plate cannot be published or handed over and says why; adding the plate clears the step.

### REQ-143 More buttons on the portal top bar
- Status: in progress
- Proof: web/src/features/top-bar/links.ts (Admin: To do, Bookings, Insurance, Visitors with its count; staff by function: customer service To do, Requests, Insurance, Visitors; Sales To do, Requests, Visitors, My sales; Fleet To do, Jobs, Map, Checks; Finance To do, Money, Insurance, Owners; field work Today, Shifts, My pay), web/src/features/top-bar/TopLinks.tsx, web/src/app/admin/layout.tsx, web/src/app/staff/layout.tsx, web/src/styles/core.css (one row of equal cells at 320 and 375, a grid of three with the words in the desktop rail). The owner, renter and investor portals already show their menu as a row of icon buttons on top (features/portal-nav/PortalMenu.tsx). Live once r50-hotfix2 deploys
- Test: web/src/features/top-bar/links.test.ts; web/tests/e2e/top-bar.spec.ts (375 and 1440); web/tests/e2e/phone-panels.spec.ts
- Asked: Nov 28 11:03
- Owner: "Now there's only the alerts and account buttons, and it's too empty. We need a couple more buttons here. Having everything hidden behind accounts is just inefficient and ugly."
- Rule: the top bar shows the few most used actions as their own buttons (not only Alerts and Account), on phone and desktop, without crowding it (REQ of Nov 25: uncluttered).
- Done when: each portal's top bar has a few direct buttons for its most used pages besides Alerts and Account, checked on a 375px phone and a desktop.

### REQ-144 AI listing photos in the right order and angles
- Status: in progress
- Proof: branch r50-hotfix2 (not live yet): migration 5270_photo_angles_order.sql. Order: 5080 had put the front three-quarter first (app.photo_render_order), against REQ-003, and app.photo_rank (2841) had a third order; now one order everywhere, side profile first (app.photo_render_order, app.photo_rank, web lib/photo-order.ts, features/listing/r48.ts R48_ANGLES, features/car/studio.ts SHOTS), photos re-sorted once. Angles: the sample "lead" and "rear34" drawings are side profiles (studio.ts carShot draws carSide for both) and were sent as the camera of the three-quarters ("copy exactly its camera position"); no drawing for them now (app.photo_r48_guide, worker.ts makeR48), each view's words name the camera position, height, direction and what must and must not show (r48.ts R48_ANGLES), the references are the nearest angles (app.photo_angle_gap in app.photo_r48_refs), the check defines each view by its camera and no longer suggests front_left in its example (r48.ts VIEW_WORDS, r48CheckPrompt); wrong_view stays a hard refusal within the 3 tries a day, the 3-try flag and the cost guard. Once: the three-quarters made with the side drawing and every render whose checked view is not its label are made again (app.photo_r48_angle_redo), live until the new one passes. Home: the side profile is the cover; its matte serves the cards, its crop (site_cutouts left_cut) the sections and the hero; app.site_cutouts and app.site_studio_covers give the render's angle and the site places only the sample car's angle (lib/slot-cars.ts slotShot, lib/studio-covers.ts). Live check after deploy: every live car's gallery opens on the side profile in the sample order; the redo queue drains (Listings > Photo standard). Marketing variants after the re-sort (CI 46187175606): a listing claimed before keeps its old cover, which a later variant took by its place, so app.mp_claim refused it as already live; a variant now takes the next free photo, never one another listing of the car has (features/marketplace/variants.ts variantPhotos, team.ts takenCovers, the Marketing kit and its photo ZIP) Nov 28 22:15 (branch h59f-facing-size, not live yet): facing: a render's facing was never recorded (site_cutouts.facing came from the label, the check's nose answer was not kept), so a render that passed before the nose rule or a passenger side read as the same view showed facing right. 5360: r45.facing is the live file's facing (the check's nose on every pass; once: the view the check read, CC-VZ43's side render from the owner's report), site_cutouts.facing follows its render (trigger app.site_cutouts_facing), every live render facing the other way is queued again once and stays live until the new one passes (app.photo_r48_facing_redo, r45.redo_live); until then the public photos, the card cover (app.photo_row_cover, the cached listing row rebuilt after the facing is written) and the sample cards' studio covers (lib/studio-covers.ts) say mirror and the site flips the image only (lib/car-fit.ts; home sections by facing in lib/slot-cars.ts). The check names the facing of every view (r48.ts VIEW_WORDS, the nose line of r48CheckPrompt); wrong_direction stays a hard refusal. Size: the public photos and the card cover carry the car's box from its matte (app.photo_fit), and cards, the car page gallery and the sample cards' studio covers scale and place the car so its width, centre and baseline match the sample side drawing (lib/car-fit.ts SAMPLE_CAR: width 0.5824, baseline 0.8072 of the frame). A render with no matte yet keeps its size until its matte is made. Live check after deploy: the A-Class card faces left, the redo queue drains (Listings > Photo standard). Nov 28 22:21 (not done yet): migration 5370 stamps every claim of the listing worker (app.listing_worker_seen) and adds app.photo_render_queue_state (state and blocking reason: no_worker, budget, gemini_limit, no_answer, not_claimed, waiting), shown in the connector's photo_standard (render_queue) and as an Admin To do photo_renders_stuck from ops-watch. On a fresh database the claim hands out the studio steps under the live settings, so the live stall is outside the database (the server tick or the route before its claim) or the photo budget; the first photo_standard read after the deploy names which.
- Test: supabase/tests/99_photo_angles_order.sql; web/src/features/marketplace/team.test.ts (a variant never takes a taken cover); web/tests/e2e/marketing-stuck.spec.ts (covers of the two listings differ); web/src/lib/photo-order.test.ts; web/src/features/listing/r48.test.ts (order, camera words, no side drawing for a three-quarter, the check's view words); web/src/lib/slot-cars.test.ts and web/src/lib/studio-covers.test.ts (slot to angle match); the vision check on live renders: GAP until deployed (no Gemini key here); supabase/tests/99_req144_facing_size.sql (facing recorded, mirror, cutouts turn, redo once and live, box on the cover); web/src/lib/car-fit.test.ts (the fit for several boxes, mirrored, the sample box from studio.ts); web/src/features/listing/r48.test.ts (facing words); 99_req144_facing_size.sql also runs a redo pass through the worker result (nose recorded, the cached card cover loses its mirror); web/src/lib/studio-covers.test.ts (studio covers keep mirror and box); supabase/tests/99_render_queue_moves.sql (5370: under the production settings a queued view is claimed and a stubbed Gemini answer makes it done and live; the queue state and the ops-watch To do)
- Asked: Nov 28 11:03 (repeats Nov 20, Nov 25, Nov 27); Nov 28 11:10
- Owner: "the AI photos are still not in the correct order and are still not generating in the right angles."
- Owner (Nov 29 04:11): "the photos are still not set up properly, car is still facing the wrong way and the cars arent generated in the correct angles and the cutouts arent in the home page, we've discussed this plenty of times."
- Owner (Nov 28 11:10): "The cutout photos should be going on the angles of the sample photos on the home pages. That's something we've discussed many times."
- Owner, Nov 28 22:15 (screenshot of /cars on a phone: the white 2020 A-Class faces right while the others and the sample Palisade face left; the cars are different sizes): "The white A-class is facing the wrong way, and also the cars should be the same size as the sample vehicle."
- Owner, Nov 28 22:21: "The AI-generated photos of the correct angles are still not being done yet. I'm kind of confused why this hasn't been implemented." (live Nov 29 03:20 UTC: every car r48.done 0, 46 views queued, 24 steps due, no render answer since Nov 28 08:29 UTC)
- Rule: every car gets every standard angle rendered by AI from its own photos, in the same order as the sample photos (side view first), each render really showing the angle it is labelled with. On the home pages, heroes and every card that showed a sample car, the real car's cutout is its render in the same angle as the sample photo it replaces, never another angle and never the full photo.
- Done when: every live car's photos are in the sample order, each angle label matches what the render shows (checked by a vision check), a car missing an angle gets it rendered, and every home slot and sample card shows a cutout of the sample's angle.

### REQ-145 The insurance dashboard can be found
- Status: in progress
- Proof: cause: no flag hid it; it was the fifth item of Money's row (Money > Insurers > Replacements), two taps from the menu and never on the phone menu itself. Fix: an Insurance button on the top bar for Admin and for customer service and Finance (server/portal-access.ts STAFF_ONLY.insurance), and an Insurance link in the Admin menu's Bookings group (web/src/features/admin/AdminNav.tsx). Live once r50-hotfix2 deploys
- Test: web/src/features/top-bar/links.test.ts; web/tests/e2e/top-bar.spec.ts
- Asked: Nov 28 11:03
- Owner: "I still don't see that insurance dashboard."
- Rule: the insurance replacements dashboard is reachable from the Admin menu and top level navigation, on phone and desktop.
- Done when: the owner, signed in as Admin, reaches the insurance dashboard in one tap from the menu.

### REQ-146 One due-back alert per return
- Status: in progress
- Proof: 5230 (app.return_due_alerts: "due back now" only when "due back at" did not go for that return; "not back" of 0970 unchanged). Built and tested; live once deployed.
- Test: supabase/tests/99_ops_alerts_tasks_ads.sql; supabase/tests/99_r50h2_errors_alerts.sql
- Asked: Nov 28 11:04
- Owner: "I got the due back alert twice"
- Rule: a booking's return gives one alert at a time: "due back at" and "due back now" are not both sent for the same return.
- Done when: a return produces one due-back alert per person, then "not back" only if it is late.

### REQ-147 Emails go through Amazon SES
- Status: in progress
- Proof: live Nov 28: CC-10075's 05:01 UTC email went through Resend, its 12:00 UTC email through SES (the CI deploy of 11:24 UTC, run 46136681951, redeployed send-outbox with the AWS_SES_* secrets; before it the server's sender did not send through SES). Resend's daily count also counts Supabase Auth's sign-in emails (Auth SMTP is smtp.resend.com). Each deploy now says on its Supabase step whether SES sends and names a missing secret or setting (scripts/deploy/supabase.sh ses_report); the misleading "Cloudflare Email Service first, Resend after" deploy line is corrected.
- Test: web/src/lib/email-ses.test.ts (REQ-147: with Resend's day used, every email but marketing still goes through SES first)
- Asked: Nov 28 11:04 (repeats REQ-042, Nov 12 and Nov 25)
- Owner: "it seems like the emails still have not switched over to Amazon SES"
- Rule: booking, payment, account, staff and owner emails go through Amazon SES; Resend is only the fallback and marketing.
- Done when: the live outbox shows SES as the provider for those emails, and the Resend daily count is not reached by them.

### REQ-148 No server errors after a release
- Status: in progress
- Proof: 5231 (app.raise_task gives way on its dedupe key: two jobs in the same minute no longer fail ops-watch; reproduced with two connections before the fix). 5232 (app.ads_facts reads each car's snapshot and photos once, 2900's photo step reads 2841's gallery once: test database 75 cars, ads_facts 32.4 s to 1.6 s, Marketplace read 1.6 s, Listings read 2.0 s, same photos for 116 of 116 cars; the ads job reads the facts only when it writes with them, so it records its run instead of timing out every 5 minutes). A page that shows its error panel is no longer rendered again by live updates every 1.5 s (web/src/features/live/realtime/areas.ts refreshPaused). 5233 (sitemap_hubs takes the model pages from app.public_sitemap and builds no photos: 14.2 s before 5232, 2.2 s now, same output; sitemap_all 10.5 s to 3.1 s with 5232): /sitemap.xml answered 503 on the statement timeout. A sitemap that fails is now logged in the site's errors with its reason, answers x-carmacars-reason, and the deploy self-check names it. Live once deployed. 5321 (branch h48s-sitemap, not live yet): the 14 timeouts of Nov 29 00:12 to 00:41 were logged as the bare "/sitemap" (the index parts, priority parts, vehicle and place files passed no name); each now logs its own file. Every sitemap file but the vehicle and place files read sitemap_all, which builds every car's photos on each call: on production volume (80,000 places, 20,000 trims, 75 cars with 5,100 photos) it took 1.5 s, every other sitemap read 300 ms or less. The job stores its rows every 10 minutes (app.sitemap_rows_refresh) and the files read public.sitemap_all_stored: same rows, no photo built per request. Review fixes: rows older than an hour (or never stored) are read live and ops-watch raises one Admin To do (sitemap_rows_stale) that closes by itself; the languages file answers 503 on a failed read and 404 only when no language is ready; the new functions keep pg_temp last on their search path.
- Test: supabase/tests/99_ops_alerts_tasks_ads.sql; web/src/features/live/realtime/areas.test.ts; web/src/features/seo/sitemap-paths.test.ts; web/src/lib/selfqa-checks.test.ts; supabase/tests/99_r50h2_sitemap_stored.sql
- Asked: Nov 28 11:04, 11:17
- Owner: "it seems like there's server errors." Nov 28 11:17: "It says our servers are busy when trying to open the marketing page."
- Rule: the scheduled jobs and routes do not fail: carmacars-ops-watch (duplicate key tasks_one_open_per_key on insurer_end_reached) and /api/jobs/ads (statement timeout) included. The marketing pages (/admin/marketing/marketplace, /admin/marketing/listings) open fast, and a failed page never re-requests itself in a loop. /sitemap.xml and its child sitemaps answer 200 fast; the deploy self-check names the reason of a failure.
- Done when: site_errors and the scheduled job runs show no repeating error for 24 hours after the release; the marketing pages open in under 2 s on the live data shape and a failure never loops. /sitemap.xml and its child sitemaps answer 200.

### REQ-149 The connector changes a renter's phone and email
- Status: in progress
- Proof: branch r50-hotfix2 (not live yet): supabase/migrations/5245_r50h2_update_renter.sql (app.renter_contact_update, api_call wrapper, app.phone_outbox_put returns null for an empty number); web/src/features/api-access/tools.ts (update_renter); web/src/app/api/mcp/route.ts (a new email reaches the sign-in); docs/changes/2026-11-28-r50h2-update-renter.md. Live step: clear the owner's number from Ariyan Davani with update_renter after deploy; 5246 (review fixes: hashed preview args, masked duplicate-email error, null-safe email check, empty mobile, confirm parse logged)
- Test: supabase/tests/99_r50h2_update_renter.sql; web/src/features/api-access/tools.test.ts
- Asked: Nov 28 11:10
- Owner: "Remove my number from Ariyan davani. That's my phone number, abbas"
- Rule: when the connector cannot do something, extend it. An Admin can set or clear a renter's phone and set or change the email (and the legal name) through the connector, with the usual preview and confirm. A renter with no phone keeps the bookings; texts to them are simply not sent.
- Done when: an Admin connector tool changes a renter's phone and email (set or clear), with the usual two-step preview and confirm, logged before and after, Admin only.

### REQ-151 One clean design across every portal
- Status: in progress
- Note: the code and its guard are done; the phone and desktop screenshot pass runs in the release's CI (no e2e on the shared machine).
- Proof: web/src/styles/tokens.css (status, corner and mono tokens); web/src/styles/core.css (.ui-group, .option.is-right/.is-wrong); every portal sheet on kit colours and corners (branch hotfix-design); docs/style-guide.md "REQ-151"
- Test: web/src/styles/ui-kit.test.ts (REQ-151 tests: kit colours, kit corners, no non-kit token names, no inline colours or corners)
- Asked: Nov 28 11:14
- Owner: "the UI across all the portals isn't the exact same. Like, this looks really hideous right now when it should look very clean, like the rest of the design styles that you've described."
- Rule: every portal (Admin, staff, field, owner, renter, investor) uses the same components and tokens from docs/style-guide.md: cards, headings, form controls, fieldsets and legends, buttons, alerts and spacing look the same everywhere; no page-local styles that differ.
- Done when: a phone and desktop screenshot pass over every portal's pages shows no page that departs from the style guide (the academy quiz first), and a visual check guards it.

### REQ-152 Simpler portals: no redundant pages
- Status: in progress
- Note: first pass merged the 3 lead lists; second pass (Nov 28, branch h58p-simplify) restructured every portal's nav (docs/changes/2026-11-29-portal-simplify.md, full table). Left: the e2e crawl and the updated e2e specs run in the release's CI (no e2e on the shared machine); Social drafts and Content calendar are two post generators (a data merge, suggested).
- Proof: docs/changes/2026-11-29-portal-simplify.md; web/src/features/admin/hubs.ts (Admin and staff groups and rows: Deposits, Leads, Meetings and Academy, Portals, Site health, Partners and investors, Requests and offers, Check-in visits; hubOf and placeOf pick the group of a shared address); web/src/features/admin/nav-groups.ts (Admin menu, Sales and marketing); web/src/features/staff/nav.ts (a role's group lists its section, no More link); web/src/features/admin/current-link.ts (a tab address is current on its own link); web/src/app/staff/leads/page.tsx, web/src/app/staff/owner-leads/page.tsx, web/src/app/admin/owners/page.tsx (first-pass redirects); web/src/features/sales-leads/LeadList.tsx (Lead type chips)
- Test: web/src/features/admin/nav-targets.test.ts (REQ-152 targets over every portal's nav definitions, all 31 sets of staff functions); web/src/features/admin/hubs.test.ts; web/src/features/staff/nav.test.ts; web/src/features/sales-leads/model.test.ts; web/tests/e2e/r26-sales-owners.spec.ts, consolidation.spec.ts, fewer-pages.spec.ts (CI)
- Asked: Nov 28 11:21
- Owner: "A lot of the portals are super overbuilt with very redundant pages within them, and it's just extremely confusing and hard to find what you're looking for within the portals. Not just in the admin, but across staff as well."
- Rule: each portal (Admin and every staff function first, then owner, renter, investor) has one place for each job: pages that show the same thing are merged, the menu is short and grouped by task, and old addresses redirect to the merged page. Nothing a person uses is lost.
- Done when: a page inventory per portal shows no two pages for the same job, each portal menu fits on one phone screen per group, every removed address redirects, and the e2e crawl passes.

### REQ-142 WhatsApp groups are named Team group and Sales group
- Status: in progress
- Proof: supabase/migrations/5240_whatsapp_group_names.sql; web/src/features/staff-onboarding/FunnelCard.tsx
- Test: supabase/tests/99_whatsapp_group_names.sql; web/src/features/staff-onboarding/model.test.ts; web/src/features/academy/gate.test.ts
- Asked: Nov 28 10:40
- Owner: "The website has the old WhatsApp group chat names in it." Asked for the new names: "Idk figure it out urself"
- Rule: the real names of the groups live only in WhatsApp, so the site never names a group by an old name. It says "the Team group" (all staff) and "the Sales group" in every page, email, guide, notice and To do. Internal docs history may keep the old names.
- Done when: no page, email, guide, notice or To do shows "CARMA Closers" or "CarmaCars Team" as a WhatsApp group name; they say Team group and Sales group.

### REQ-154 Academy videos render once, for everyone
- Status: in progress
- Proof: branch hotfix-academy (r50 hotfix 2): migration 5260 (server_academy_videos_missing, server_academy_video_save, render_version); .github/workflows/academy-videos.yml and web/scripts/academy-videos.mjs render every lesson without a current video on the server every 3 hours (headless Chromium, ffmpeg, MP4) and store it once through /api/jobs/academy-video; LessonVideo.tsx LessonPlayer plays the stored video for every staff member, the slideshow only while none exists; video.ts BRAND, LESSON_FONTS and the logo (Nov 28 12:09), LESSON_RENDER_VERSION 2 makes the old-look videos again; ScenePlayer shows the logo. Why staff saw the slideshow: the page showed it first and hid the video behind Watch as video, every content migration made the earlier renders stale, and rendering needed an open browser tab
- Test: supabase/tests/99_r50h2_academy_videos_job.sql; web/src/features/academy/video.test.ts (playedEnough, brand tokens); web/src/features/academy/r48.test.ts
- Asked: Nov 28 11:27
- Owner: "When I render the videos in the Academy dashboard, shouldn't that render it for everybody? Because it seems like it's not rendering it for anybody, and everybody still sees the weird slideshow thing instead of the videos."
- Owner, Nov 28 12:09: "It seems like the Academy videos don't follow the same design kit and like the brand styling as the business."
- Rule: a lesson video rendered from the Academy dashboard is stored once and shown to every staff member on that lesson; the slideshow is only a fallback while no video exists. Lessons render on their own without the owner pressing anything.
- Rule (Nov 28 12:09): the lesson videos and the slideshow fallback use the CarmaCars brand: the style guide's fonts (Inter Display, Inter), colours (black, white, CarmaCars red), the logo, the spacing and the card look (docs/style-guide.md, web/src/styles/tokens.css); videos made with the old look are made again on the next run.
- Done when: after a render, every staff member opening that lesson sees the video, and every lesson has a video without a manual step. Every lesson video shows the CarmaCars logo, fonts and colours.

### REQ-155 Academy: see wrong answers and lessons done, simply
- Status: in progress
- Proof: branch hotfix-academy (r50 hotfix 2): migration 5261 (academy_attempts.wrong kept as shown that day, door admin_read academy_detail: lessons, watched, skipped, tries, last 5 tries with wrong answers); /admin/academy/staff/[id] one line a section, tries and wrong answers on tap (model.ts sectionLine)
- Test: supabase/tests/99_r50h2_academy_answers.sql; web/src/features/academy/model.test.ts
- Asked: Nov 28 11:30
- Owner: "I want to be able to see information about which specific question and which answer was given when staff are getting stuff wrong in the academy. And I want to see information as to how many lessons they actually did out of the lessons on each section, and how many they skipped, and stuff like that. But don't make it a clusterfuck with info."
- Rule: Admin sees, per staff member and section, lessons done out of total (and skipped), and for each failed quiz the question and the answer they gave; shown compactly (one line per section, details on tap), not a wall of data.
- Done when: Admin opens a staff member's academy view and sees per section "lessons x of y, z skipped" and, on tap, each wrong question with the answer given; checked on a phone.

### REQ-156 Townhall attendance is automatic
- Status: in progress
- Proof: branch hotfix-academy (r50 hotfix 2): migration 5263 (Program settings townhall_attend_share_bps 5000; app.townhall_attended from the in-site call time over the call length; a call event clears an absence only at the share; townhall_attendance.override for a correction; the Admin list with minutes); Townhall.tsx Attendance card fills itself, Correct only to fix a mistake
- Test: supabase/tests/99_r50h2_townhall_auto_attendance.sql; supabase/tests/99_r50_in_site_calls.sql
- Asked: Nov 28 11:35
- Owner: "Townhall attendance shouldn't be manual. U can definitely figure that out urself"
- Rule: attendance is taken from the in-site townhall call itself (who joined, when, for how long); a person counts as attended after being in the call for a set share of it; no Admin marking. Manual edits stay possible only to correct a mistake.
- Done when: after a townhall, the attendance list fills itself from the call's join and leave records with no Admin action, and the Admin attendance screen has no "mark attended" homework.

### REQ-157 E-sign partner rental agreements
- Status: in progress
- Proof: branch r50-hotfix2 (hotfix, not on main, not live): supabase/migrations/5280_r50h2_partner_agreements.sql (company document kind partner_rental_agreement; partner_agreements, partner_agreement_bookings, booking_partner_agreements; server_esign_signer lists the partner PDF in the renter's one signing session; app.record_signature signs it only when that session covered its SHA-256; signed copy filed after the countersignature; the agreement-to-sign and signed emails attach it; vision purpose agreement_fields, never Gemini); web src/features/partner-agreements/model.ts (field detection from the text layer, the vision answer's checks, the values) and stamp.ts (the fields drawn on the partner's PDF, then the certificate of completion); src/features/admin/company-documents/PartnerFields.tsx (Admin page preview: move by drag or arrow keys, resize, add, remove, relabel, partner, all cars or chosen bookings, on or off); src/server/portal/partner-agreements.ts (copied beside the rental agreement when it opens, signed copy); Sign and pay and the hand-over screen list it. Word files: the Admin saves them as PDF first (the page says how); no server converts Word yet
- Test: supabase/tests/99_r50h2_partner_agreements.sql; web/src/features/partner-agreements/model.test.ts; web/tests/e2e/partner-agreements.spec.ts (phone; not run locally: GAP until CI runs it)
- Asked: Nov 28 11:43; Nov 28 11:49 "Just do it as a hotfix"
- Owner: "we need an e-sign section so that we can use our whole e-signature tool on rental agreements that are provided to us from partners. So for example, if another car rental company that we are renting out their cars for them gives us a rental agreement to add on to ours, we should be able to add in their agreements and create an e-sign tool for it right away by uploading their agreement, and it detects the fields to e-sign into. And if it doesn't detect it properly, we should be able to adjust it and stuff like that."
- Rule: Admin uploads a partner's agreement (PDF or Word); the site detects the fields to sign, initial, date and fill and places them; Admin can move, add, remove and relabel fields; the agreement can be attached to a partner's cars or bookings so the renter signs it with ours in the same e-sign flow (same identity checks, audit trail and signed PDF).
- Done when: a partner PDF uploaded in Admin gets its fields detected, can be adjusted, and a renter on a booking of that partner's car signs both agreements in one flow and gets both signed PDFs.

### REQ-150 An Admin opens his own field shifts
- Status: in progress
- Proof: cause: an Admin with a field job is field staff for the portal (0880 app.admin_field_jobs), but my_shifts and the shift calls checked app.is_field_person (0880 line 447), so /staff/field/shifts raised "Not permitted". supabase/migrations/5241_admin_field_shifts.sql: a held shift also makes an Admin field staff; the door runs his own shift calls (my_shifts, take, give up, swap, standing) as a field person for himself only. The other field page reads were checked for an Admin with a field job: all open (my_availability refuses, the profile page catches it). An Admin without field work gets the No access page. REQ-158 (5247, Nov 28) replaces this: no Admin has field work of his own; he uses "view as". Live once r50-hotfix2 deploys
- Test: supabase/tests/99_admin_field_shifts.sql
- Asked: Nov 28 11:12
- Owner: "I'm testing out the field stuff page and it seems like when I click on my shift it says the server is busy"
- Rule: an Admin who has field work of his own (a shift claimed or assigned, or a field job) is field staff for his own shifts: the field pages open for him with no error. An Admin without field work is told plainly, never "server is busy".
- Done when: the owner, as Admin, clicks his shift and the page opens with no error; a 99_ or e2e test covers an Admin opening /staff/field/shifts.

### REQ-158 Admin account without field work; account menu works on phones
- Status: in progress
- Proof: (1) cause: 0880 and 5241 app.admin_field_jobs made any Admin with a field job or a held shift field staff, so his Admin showed "Working as: Admin | Field work". supabase/migrations/5247_admin_no_field_work.sql: no Admin is field staff (an Admin can never hold a field role or function, 0882); Admins use "view as". A job assigned to an Admin no longer opens field pages for him. 5247 also restores in app.is_field_person the onboarding gate (1151) and pg_temp last on the search path, both lost in 5241 (CI run 46169591127: 99_r40_partner_sourced, 99_r48sec_security). (2) cause: web/src/components/AccountMenu.tsx closed the menu on blur with no new focus; a phone tap (Safari) does not focus the button, so the menu closed before the click and the tap fell on a hidden panel. Fixed there for the owner and investor menus. (3) Admin and staff: web/src/components/PortalTools.tsx, the items as their own row of buttons under the top bar (web/src/app/admin/layout.tsx, web/src/app/staff/layout.tsx; core.css .hd-tools: up to 6 a row on a phone, staff 4, a grid of three with words on a desktop). (4) web/src/styles/admin-ui.css: To do tiles 3 a row and the board's buttons side by side under 40rem. Live once r50-hotfix2 deploys
- Test: supabase/tests/99_admin_field_shifts.sql, 99_r35t_field_assign_gate.sql, 99_r40_partner_sourced.sql, 99_r48sec_security.sql; web/tests/e2e/account-tools.spec.ts (375 touch: taps What's new, Guide, Guide me, Report a bug, Sign out); web/tests/e2e/phone-panels.spec.ts; web/tests/e2e/top-bar.spec.ts
- Asked: Nov 28 12:05
- Owner: "You should remove the field staff, whatever, from my admin account, obviously." and "None of the buttons under account even work. Like, I can't press the what's new button, and also those buttons shouldn't be hidden like that. Anyways, you can fit more than 2 buttons side by side on the top dash."
- Rule: an Admin account has no "Working as: Admin / Field work" switch and no field shifts or field pages of its own (Admins look at the field portal through "view as"); the account menu items (Assistant, What's new, Guide, Guide me, Report a bug, Sign out) work on a phone and are visible buttons, not hidden behind the Account icon; the top dashboard tiles and buttons sit 3 or more side by side on a phone where they fit.
- Done when: the owner's Admin account shows no Field work switch; on a 375px phone every account item opens with one tap and is visible without opening a menu; the To do tiles show at least 3 per row on a phone; e2e covers the taps on a phone.

### REQ-159 Usage notices match the setup: SES email, company server
- Status: in progress
- Proof: 5234: Website CPU time (Cloudflare Worker) is off; Worker requests are labelled as the inbound email forwarder and standby Worker; the Cloudflare Email figure is off while email_cloudflare_enabled is off; Resend's figures say they are the fallback, marketing and sign-in emails; new figures Emails today (Amazon SES, against email_ses_daily_max) and Company server disk used (the heal agent's report); the open alerts of the replaced figures are closed with dismissed_reason. Settings > Usage and the banner say "Amazon SES sends", with no "Cloudflare Email Service is turned off" warning (web/src/features/usage/model.ts). Live once deployed.
- Test: supabase/tests/99_ops_usage_setup.sql; web/src/features/usage/usage.test.ts
- Asked: Nov 28 12:26
- Owner: "If SES is working and the server switched to Cloudflare, then make sure the old emails and alerts and stuff on the portals are all reflecting that."
- Rule: the site runs on the company server (not Cloudflare Workers) and email goes through Amazon SES first. Usage banners, alerts, digests and emails stop warning about Cloudflare Worker CPU, Cloudflare Email and Resend limits that no longer apply to live traffic; they track the services in use (SES sends and quota, the company server's health) and say where things run. Old open alerts about the replaced services are closed with a reason.
- Done when: Admin To do and Settings > Usage show no Worker CPU or Resend-limit warnings for traffic the company server and SES now carry; the usage alerts are based on SES and the server; old alerts of that kind are closed.

### REQ-160 Fixes ship as hotfixes, no release names
- Status: done
- Proof: process rule; fixes go to r50-hotfix2 and deploy with one full test run each
- Test: GAP
- Asked: Nov 28 11:06-11:07
- Owner: "Why are you making an entire new release? Can't you just do a hot fix?" and "Don't name it R52. Just do hot fixes and deploy them ASAP."
- Rule: fixes to the live site are hotfixes on the live branch, deployed as soon as they pass the full checks; never a new release name or number for them.
- Done when: no fix is held for a "release"; each passed batch is deployed.

### REQ-161 Tips split between the salesperson and the handover staff
- Status: done
- Proof: supabase/migrations/3053_r48_tips.sql app.tip_split (50/50, CarmaCars keeps the half with no salesperson or no staff handover; checked Nov 28, no change needed); 5255 pledged tips use the same split
- Test: supabase/tests/99_r48_tips.sql; supabase/tests/99_r50h2_tips_without_card.sql
- Asked: Nov 15 (recorded Nov 28 from the chat audit)
- Owner: tips are split between the booking's salesperson and the staff member who did the handover; if the salesperson is CarmaCars itself, CarmaCars gets that share; a renter's overpayment is recorded as a tip.
- Rule: each tip is split 50/50 between the booking's salesperson and the handover staff member; no salesperson means CarmaCars keeps that half.
- Done when: a tip on a booking shows both shares on the two staff pay lines (or CarmaCars), with a 99_ test.

### REQ-162 Monthly active users
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 28 12:31
- Owner: "How many monthly active users do we have?"
- Rule: the connector and Admin Visitors show unique visitors in the last 30 days (not a sum of weeks) and signed-in users active in the last 30 days, by type (renters, owners, staff).
- Done when: one call gives both 30-day counts, matching the visitor records.

### REQ-163 Tip step shows at the end of every booking
- Status: done
- Proof: supabase/migrations/5255_r50h2_tips_without_card.sql; supabase/migrations/5256_r50h2_tips_review_fixes.sql; web/src/features/portal/TipPicker.tsx; web/src/features/money/EtransferPay.tsx; web/src/features/money/BookingTips.tsx; the checkout, booking and tip pages
- Test: supabase/tests/99_r50h2_tips_without_card.sql; web/src/features/money/tips.test.ts; web/src/features/money/card-pay.test.ts
- Asked: Nov 28 13:12
- Owner: "The tips seem to not be showing up as a final step when making a booking"
- Cause found: the tip picker on the checkout page, the receipt and the tip link only shows when card payments are on (web/src/app/account/bookings/[number]/checkout/page.tsx:234 `tips && !cardOff`); cards are off since Stripe closed, so nobody sees it.
- Rule: the tip step is the last step of every booking whatever the payment method: by card when cards are on, otherwise added to the e-Transfer amount (with the same e-Transfer instructions) or paid in cash at handover; tips split per REQ-161.
- Done when: with cards off, a renter finishing a booking sees the tip step, can add a tip, and the tip is recorded and split once the e-Transfer or cash is recorded.
### REQ-153 Referral $100 credits: only new referrals; 6 months for owners, after the first insurance invoice for lead generators
- Status: in progress
- Proof: supabase/migrations/5250_r50h2_referral_credits.sql; supabase/migrations/5290_r50h2_refer_owner_void.sql (Nov 28 16:15: app.refer_owner_void_old voids every unpaid refer-an-owner credit from before the cutoff with the reason, paid ones untouched; app.owner_referral_has_commission: a referral share link above 0 or an approved staff commission request for the referred owner means no credit); web/src/app/admin/owners/rewards/page.tsx; web/src/app/owner/rewards/page.tsx; web/src/app/staff/my-owner-leads/page.tsx; web/src/app/admin/lead-generators/page.tsx
- Test: supabase/tests/99_r50h2_referral_credits.sql; supabase/tests/99_r50s_sales.sql; supabase/tests/99_r48rw_rewards_calendar_notify.sql; web/src/features/owner-rewards/model.test.ts
- Asked: Nov 28 11:25, corrected Nov 28 11:27
- Owner (11:25, on Admin owner rewards, "Refer an owner: $100.00 credit once the new car has been live 30 days"): "The $100 for refer an owner shouldn't apply for previous referrals, only for future referrals and for Eric. Also, make it so that the owner has to be active with us for 6 months, not just one."
- Owner (11:27, for Eric only): "Eric should be paid probably like a week after signing, like once we collect the first invoice for insurance or something."
- Rule: both $100 credits, the owner-refers-owner credit (3262, owner_reward_refer_cents) and the lead generator's $100 (5134, lead_gen_flat_cents, Eric), are earned only for referrals and leads made on or after Program settings owner_refer_from (2026-11-28, Toronto). Owner refers owner: earned once the referred owner has been active with CarmaCars 6 months (owner_reward_refer_live_days = 180 days from the car going live, the car still listed and the owner still active). Lead generator: earned when the signed owner's first insurance invoice is paid, or lead_gen_wait_days (7) days after signing if that comes later; until then the credit shows as waiting. Past referrals and past leads earn nothing new. Credits already approved or paid stay as they are (never clawed back); a credit waiting for approval on a lead from before the cutoff is voided with the reason.
- Owner (Nov 28 16:15): "There should be no old refer an owner credits. Also, Karan doesn't qualify for the refer an owner credit thing because he's getting commission on those rentals."
- Rule (Nov 28 16:15): no refer-an-owner credit from before the cutoff stays open: every one not yet paid out is voided with the reason (a paid one is listed for the owner, never reversed here). A referrer who earns commission on the referred owner's car (a staff sales commission, for example Karan) earns no refer-an-owner credit for that owner.
- Done when: no unpaid refer-an-owner credit from before Nov 28 is open; a referrer with commission on the car earns none; a referral or lead before the cutoff earns nothing; an owner referral after it earns $100 only after 180 active days; a lead after it earns $100 only once the first insurance invoice is paid and 7 days have passed since signing; Admin owner rewards and the owner Rewards tab say "6 months"; My owner leads and Admin lead generators say when the credit is due; a 99_ test proves each.

### REQ-164 Retire the old Cloudflare Workers setup and its paid plan
- Status: in progress
- Proof: ci.yml deploy builds and deploys no Worker when WEB_LIVE_ON=vps; inventory in docs/changes/2026-11-28-cloudflare-retire.md. Nov 28 (owner yes 16:15): deploy-vps test run 46191269774 showed no email rule, cron or domain on carmacars-prod; Worker carmacars-prod and KV carmacars-prod-cache deleted in the dashboard; no D1 existed; the only R2 bucket is carmacars-backups (the server's backups, kept, R2 Paid); Workers Paid cancelled, active until Dec 21, 2026, then Free; workflows worker-rollback, worker-tail, cf-logs, web/scripts/cf-errors.mjs and the verify.yml Worker steps removed. Open: the next bill shows no Workers line
- Test: web/src/lib/platform/cloudflare-retire.test.ts; web/src/lib/platform/runtime.test.ts (no binding asked for on Node)
- Asked: Nov 28 14:01; deletions and the cancel approved Nov 28 16:15: "Yes retire it"
- Owner: "If a server switch is complete, then do the appropriate steps to organize the old server. If the server switch is complete to our own server, then make sure the previous server with Cloudflare has been deassembled and that the subscription has been terminated."
- Rule: once the company server carries all live traffic, nothing on the site depends on the paid Cloudflare Workers plan: the main Worker is no longer deployed or reachable, CI stops deploying it, paid-only pieces (Worker KV/D1 if unused, Workers AI if replaced) are moved or removed, and the Workers Paid subscription is cancelled. Free pieces that still serve the site stay (DNS and proxy, Email Routing, the free email forwarder Worker, Turnstile, R2 only if it still holds media, with a plan to move it). Deletions are listed and confirmed with the owner before they run; the cancel click is the owner's if billing asks for it.
- Done when: an inventory shows every Cloudflare piece with keep/move/delete; the live site and its emails, photos, AI and forms work with the main Worker gone; CI no longer deploys it; the Workers Paid plan is cancelled; the next Cloudflare bill has no Workers overage.

### REQ-165 Google sign-in fails for an existing account
- Status: in progress
- Proof: to be added with the work
- Test: GAP
- Asked: Nov 28 16:16 (owner forwarded owner Francis T.'s WhatsApp: "We could not finish signing you in with Google", "The forgot password feature isn't working either")
- Rule: an owner or renter whose account email matches their Google address can sign in with Google; when the auth server refuses, its reason is recorded in site errors (no email or token in it) and the page names a way in that works (the mobile code, or the emailed link). The password reset email arrives.
- Done when: the cause of the refusal is found and fixed; a refused provider sign-in shows in site_errors with the auth server's reason; an e2e or unit test covers the refused-with-reason path.

### REQ-166 One "Not opened" alert per request, not one per salesperson
- Status: done
- Proof: supabase/migrations/5300_req166_one_not_opened.sql (escalation loop of app.job_staff_alerts groups by the source event, skips the group once any recipient opened it or the booking left requested, raises one alert naming everyone, deduped on the first notification of the group); supabase/migrations/5330_req166_one_passed_to_you.sql (the on-duty "Passed to you" hand-off is one per request too, grouped the same way; index notifications_event_id_idx)
- Test: supabase/tests/99_not_opened_once.sql
- Asked: Nov 28 19:57 (screenshot: three "Not opened: New request CC-10675" alerts, one each for Jomar Montoya, Syed Ahmed and Rushaan Thayalan)
- Owner: "Why is a request being sent to multiple people and notifying me multiple times"
- Rule: a new request still alerts every Sales person on duty (REQ-016), so the fastest one answers. The "Not opened" escalation to Admins is one per request: it names everyone it was sent to, and none is raised once any of them opened it or the request was answered.
- Done when: a request sent to three people that nobody opens gives the Admin exactly one "Not opened" alert naming all three; one opened by anyone gives none; a 99_ test proves both.

### REQ-168 SEO, AEO and GEO check
- Status: in progress
- Proof: docs/seo/2026-11-28-audit.md (Search Console data to Nov 25, the Cloudflare challenge finding and its exact setting change, the pruning decision); branch h49o-seo (Service and offer data on the landing pages, the short answer on rental place pages); the Cloudflare change and the pruning wait for the owner
- Test: web/src/features/seo/landing-ld.test.ts
- Asked: Nov 28 19:53
- Owner: "Is our SEO AEO and GEO all perfect and tip top and ranking extremely well? Check it"
- Rule: audit technical SEO, answer engine readiness (AEO) and local search (GEO) from the code and the live Search Console data; ship the safe fixes on the core rental and city pages; the owner decides on pruning pages outside the service area.
- Done when: branded and core Toronto rental searches rank top 3, Search Console shows no errors and most submitted pages indexed, AI-answer readiness checks pass.

### REQ-169 Turned-off regions stay off, switchable back
- Status: done
- Proof: supabase/migrations/2402_r40_seo_scope.sql (place_regions.is_enabled: only Ontario on; off regions answer 404 and leave every sitemap; Admin > Settings > Search switches a region back on)
- Test: GAP (the sitemap check is REQ-167)
- Asked: Oct (release 40); confirmed Nov 28 19:57
- Owner: "We turned off USA and Mexico and other provinces didn't we? We can turn them back on in the future."
- Done when: no page outside Ontario answers 200 or appears in a sitemap, and an Admin can switch a region back on.

### REQ-170 Full SEO pages: business info and every offering
- Status: in progress
- Proof: branch h49o-seo: web/src/features/seo/BusinessInfo.tsx (business name, address, phone, email, hours, service area, the page's live rates, delivery, who can rent, how to book, links to the ways to rent and the core cities) on the landing, place (rental, sale, body shop, detailing), vehicle and term (/t/, through features/vehicles/parts.tsx Questions) and guide templates; the offerings module (ServicePromo, REQ-076) was already on each; Service and AggregateOffer data on the landing pages. Rent to own is not listed as an offering: the site does not offer it (supabase/migrations/0115_seo_coverage.sql). Live check waits for the deploy and the Cloudflare change (docs/seo/2026-11-28-audit.md section 3)
- Test: web/src/features/seo/landing-ld.test.ts
- Asked: many times; Nov 28 19:57
- Owner: "Did u do the work to make the seo pages much more full with info and include all our business info and our offerings?"
- Rule: every SEO page template (place, service, vehicle, guide) carries the business block (name, address, phone, hours, service area) and the offerings (daily, weekly, monthly, no credit card, under 25, insurance replacement, rent to own, delivery), with matching structured data, from the data the site already holds.
- Done when: every template shows both blocks and the schema validates; no thin page remains in the sitemaps.

### REQ-171 Team WhatsApp post per release: thorough, concise, by role
- Status: done
- Proof: Nov 28 20:00 post in the CarmaCars Team group covering everything since Nov 23, grouped by role
- Test: GAP (a manual step each release)
- Asked: Nov 28 19:46
- Owner: "make sure that you are thorough with your message to the team about the new update, but make it concise at the same time, and identify who it's relevant to"
- Rule: every live release gets one post in the CarmaCars Team group listing each change by name and where to find it, grouped by who it is for (Everyone, Sales, Field and Fleet, Finance, Customer service, Admins, Owners, Renters), and nothing skipped since the last post.
- Done when: each release has its post.

### REQ-172 Owner exit terms: 2 months' notice, buyout at blue book plus 10%
- Status: in progress
- Proof: branch h51o-owner-terms (not on main): migration 5322 (Program settings exit_notice_months 2; app.give_exit_notice ends the notice at 2 months, a fleet lease car at its own lease terms; app.owner_buyout_request starts the 2-month clock on vehicle_buyouts.closes_by, Black Book value on file plus 10%, never a made-up price, Admin To do owner_buyout and emails owner_buyout_requested, staff_buyout_requested; app.owner_buyout_decide: Admin enters the value, accepts, declines, closes, email owner_buyout_decided); docs/source/v2_enrollment.md 12.1, 12.2, 12.5 and Schedule B (Exit Notice Period 2 months), v2_flat_rate_enrollment.md 10.1; owner portal web/src/app/owner/vehicles/[id]/page.tsx (Leaving: notice and Ask us to buy it, web/src/features/owner/OwnerForms.tsx); Admin web/src/features/admin/LeavingCard.tsx on /admin/owners/[id]; list-your-car says 2 months. REQ-178: owners on the old agreement keep 30 days until they accept owner-v4-5322 (published by 5322 with Requires acceptance, app.exit_notice_rule); fleet lease cars show their lease notice; an accepted buyout raises the To do owner_buyout_close (sale papers, lender payoff); no answer by closes_by lapses (app.job_buyouts_lapse, hourly)
- Test: supabase/tests/99_h51o_owner_exit_terms.sql; supabase/tests/11_owners_forms_listings.sql (H, L); web/src/features/owner/exit-terms.test.ts
- Asked: Oct 5 (https://claude.ai/chat/bfd46e48-ead1-417f-90a4-9ffd24a476e9)
- Owner: "car owners must give us a 2 month notice if they want their car back or if they want us to purchase their car. if a vehicle owner wants, we can purchase their car for the blue book value plus 10% but we need that 2 month notice" (and after 6 months the company covers the transfer-back fees)
- Done when: the owner agreement, the owner portal (ask for the car back or a buyout) and Admin show these terms, and a request starts the 2-month clock.

### REQ-173 Leased and financed cars: lender permission and a "not advised" warning
- Status: in progress
- Proof: branch h51o-owner-terms (not on main): the permission choice for a financed or leased car already existed (ApplyWizard: I have it in writing, I do not have it yet, I will proceed without it, with the Form C warning; Title Agreement 7 and Form C); added the leased-car warning LEASED_NOT_ADVISED (web/src/features/owner/apply-schema.ts) on the application (ApplyWizard), the owner portal and staff Add a car (AddOwnerCar) and the VIN list (VinList). Methods unchanged: a leased car keeps Transfer (situation S6), the unprotected path stays open
- Test: web/src/features/owner/exit-terms.test.ts; e2e: GAP
- Asked: Oct 5 (https://claude.ai/chat/bfd46e48-ead1-417f-90a4-9ffd24a476e9)
- Owner: "a leased vehicle can follow the same instructions as a financed vehicle but there should be a warning that it is not advised" / "the unprotected paths should be offered yes"
- Done when: onboarding of a financed or leased car asks for the lender's permission, a leased car shows the warning, and the unprotected paths stay available.

### REQ-174 The Oct 16 site audit findings
- Status: in progress
- Proof: branch h51o-owner-terms (not on main), the non-SEO findings of the Oct 16 audit (artifact 49fe6d40): fixed: cancellation meta now states the 48-hour condition of the 95% tier (public.calc_cancellation 0003:196); terms of use no longer say Part 2 and Part 3 (migration 5322, legal.terms); how-it-works says documents are due right after paying when pickup is under 24 hours away (0020:3071 greatest(pickup - 24h, now)); requirements fee table lists the two damage administration fees; list-your-car says A short form instead of Seven questions; car page key specs say Automatic and Gasoline like the spec table; Also show cars booked for my dates shows only once dates are chosen. Struck: car-page date picker (CarBooking.tsx renders the Calendar on the client; the audit's fetcher ran no JavaScript; covered by web/tests/e2e/calendar-widths.spec.ts); Cookie choices (already a button, components/CookieBanner.tsx:36); daily-rate filter and result count (already a range and a count, FleetBrowser.tsx:276, 207); one business day vs 2 hours (owner reply and renter reply are different settings, ownerReply token); deposit wording (pay page already says charged now and refunded after the rental). Struck, owner decision (REQ-178, Nov 28 22:27, "No need for an authenticator app."): staff two-step stays off (require_staff_two_step false). SEO items: the SEO helper
- Test: supabase/tests/99_h51o_owner_exit_terms.sql (section 5, terms); others: GAP (copy, no test)
- Asked: Oct 16 (https://claude.ai/chat/dfa023a1-8c13-4f8f-b508-9cc72a2d52ec)
- Owner: "do a thorough check of carmacars.ca" / "describe any issues and how to fix them and how to make it better. do a deep dive on security"
- Done when: each finding of that audit (car pages noindex and missing from the sitemap, share-preview images, car-page date picker, copy fixes, staff two-step) is checked against the live site and fixed or struck with a reason.

### REQ-175 Rent to own is an offering (long-term renters)
- Status: done
- Proof: migration 5320_r50h2_rent_to_own_offered.sql sets the rent-to-own-cars page note and question (replaces 0115/2000 "not offered"); web/src/features/seo/offerings.ts holds the one wording; used in landing-ld.ts (business block row "Rent to own"), HubPage.tsx (Service data on the page), chat/agent.ts (facts line and no-model answer). Checked: tsc, check-seo-copy.mjs. Needs the migration applied and a deploy to show live.
- Test: web/src/features/seo/offerings.test.ts; web/src/features/chat/reply-path.test.ts
- Asked: Nov 28 20:19
- Owner: "Like yes, we've given long term renters the car before after a long time of renting it."
- Rule: rent to own is listed as an offering: a long-term renter may be offered the car after a long rental, case by case (no promised price or term). It replaces migration 0115's "not offered" wording everywhere (offerings module, landing page, schema, FAQ, chat answers).
- Done when: /car-rental/rent-to-own (or the existing page) and every offerings list show it with that wording, and the chat answers it the same way.

### REQ-176 SEO decisions of Nov 28
- Status: done
- Proof: Cloudflare custom rule "Challenge fake browsers on SEO pages" (Managed Challenge on /car-rental/, /cars/, /t/, /buy/, /body-shop/, /detailing/, /places for every non-verified-bot request; 54.9k challenges, 6.7% solved) disabled Nov 28 20:25, kept for re-enable; checked after: /car-rental/toronto and /cars answer 200, Mexico and Manitoba pages answer 404. Pruning: not done, by the owner's decision.
- Test: GAP (the uptime check of a car page should turn green)
- Asked: Nov 28 20:19
- Owner: "1. No 2. Yes" (1: take the 9.45M vehicle tier URLs out of the sitemaps and noindex places beyond delivery reach: no. 2: change Cloudflare so Google and real visitors are not challenged: yes)
- Rule: vehicle tier pages stay in the sitemaps; no Cloudflare rule challenges real visitors or verified crawlers on public pages.
- Done when: done.

### REQ-179 Additional drivers stepper is broken on the booking form
- Status: in progress
- Proof: fix on branch h61d-drivers (web/src/features/booking/RequestWizard.tsx, drivers-stepper.ts)
- Test: web/src/features/booking/drivers-stepper.test.ts
- Asked: Nov 28 22:21
- Owner: "Additional drivers is broken" (phone screenshot, renter details step: the stepper showed as a huge oval, the hint "Add the drivers first" wrapped one word per line inside the pill and the plus sat outside it)
- Rule: the stepper holds only minus, count and plus; the hint sits below it and says what to do (tap + to add a driver, then enter name, email and date of birth); plus adds a driver card and focuses its first name.
- Done when: the stepper is one line at 320px to 1440px, the hint sits below it, plus and minus are 44px targets, and adding a driver works end to end.

### REQ-167 Sitemaps list only live pages
- Status: in progress
- Proof: branch h48s-sitemap (not live yet): supabase/migrations/5321_r50h2_sitemap_rows_stored.sql (app.vehicle_language_paths lists only places app.vpage_place finds, as the city page does: 10 of 123 language addresses answered 404 on the test database); web/src/features/seo/sitemap.ts (a place sitemap file the database no longer lists answers 404, the languages file answers 404 when no language is ready). Nov 29, branch h61s-sitemap-lang: supabase/migrations/5390_req167_languages_landing_copy.sql (the languages sitemap and the main sitemap rows listed an active landing page with no text, which answers 404; both now skip it); web/tests/e2e/local-seo.spec.ts (a place file of no term answers 404 and the index never lists it). Checked by the test: off regions, years before vpage_min_year, synonym terms, unpublished cars and landing pages switched off are in no sitemap, landing pages with no text, and every generated address answers 200 and is indexed by its page's own read. Vehicle tier files stay (REQ-170).
- Test: supabase/tests/99_r50h2_sitemap_live_pages.sql; web/src/features/seo/sitemap-paths.test.ts
- Asked: Nov 28 20:01
- Owner: "The sitemaps shouldn't include pages that we turned off, that's a bad look with Google."
- Rule: no sitemap lists a page that is switched off or answers anything but 200: places in regions that are off (place_regions.is_enabled; 2402: everything outside Ontario), model years below vpage_min_year, synonym terms that answer 301 to their group, unpublished cars, noindex pages. Search Console lists 372 sitemaps (371 pending, 1 with errors, e.g. https://carmacars.ca/sitemap-families.xml): a retired sitemap file answers 404 or is dropped from the sitemap index, so Google stops reading it.
- Done when: no sitemap lists a URL that answers anything but 200 (off regions, years below vpage_min_year, synonym terms, unpublished cars, noindex pages); a 99_ test generates every sitemap and checks each URL against the same rules the pages use; retired sitemap files answer 404 or are not in the index.

### REQ-177 AI receptionist cheaper than Quo's Sona (later)
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 28 22:23
- Owner: "add it as a task that we want to do later, but I want to have a AI receptionist that is cheaper than Quos sona."
- Rule: a later task, not started until the owner says. An AI receptionist answers calls to the business line (questions, bookings, routing to staff), costing less per month and per minute than Quo's Sona, keeping the Quo number and staff routing.
- Done when: a cost comparison against Sona is written, the owner picks an option, and the receptionist answers live calls at a lower cost.

### REQ-178 New terms: one tap to accept at sign-in, for every account type
- Status: in progress
- Proof: branch h51o-owner-terms (not on main): the one-tap screen of 0721 (TermsGate, every portal: renter /account, owner, investor, staff and field, lead generators included as staff) now shows what changed, the full text behind Read the full text, and one Accept new terms button with no checkbox (web/src/features/terms/TermsGate.tsx, TermsAccept.tsx); acceptance stored with version, time, person, IP and text SHA-256 (terms_acceptances, 0721) and listed in Admin > Settings > Terms; migration 5322 publishes owner-v4-5322 (the 2-month notice) with Requires acceptance and app.exit_notice_rule gives 2 months only from acceptance (30 days before); signature documents keep their flow. Staff two-step stays off
- Test: supabase/tests/99_h51o_owner_exit_terms.sql (1b); web/src/features/owner/exit-terms.test.ts (one tap)
- Asked: Nov 28 22:27
- Owner: "whenever somebody signs in, there's a new agreement for any of the accounts across renter, staff, owners, investor, or anything. Then the new agreement should just be a simple tap here to accept new terms type of thing, right?"
- Rule: when a new version of any agreement or terms that a person's account is bound by is published (renter terms, staff agreements, owner agreements and the 2-month notice, investor documents, lead generator terms, and any other), that person sees one screen at their next sign-in: what changed in plain words, a link to the full text, and one "Accept new terms" button. Acceptance is recorded with the version, time and person, and the signed copy is kept. Nothing else is asked. A legal document that needs a real signature (a new car's Schedule A, a power of attorney) keeps its signing flow.
- Owner, Nov 28 22:27, on staff two-step sign-in: "No need for an authenticator app." Rule: staff sign-in does not require an authenticator app.
- Done when: publishing a new version of any account type's terms shows the one-tap screen at the next sign-in for those accounts, the acceptance is stored and shown in Admin, and the owner 2-month notice applies to an owner from the moment they accept it (owners on the old version keep 30 days until they do).

## 11. Townhall and weekly Admin call

### REQ-070 Townhall join and slide
- Status: in progress
- Proof: branch r50-hotfix2-academy (not on main)
- Test: to be added with the work
- Asked: Nov 25 18:35, 20:41
- Owner: "no way to join the town hall ... couldn't see the deck"
- Rule: Join opens the in-site call; the KPI slide shows real staff with KPIs only.
- Done when: both work.

### REQ-071 Weekly Admin call
- Status: done
- Proof: merge 32e867b2 (r50-hotfix2-ux); supabase/migrations/5150_r50h2_admin_call.sql
- Test: supabase/tests/99_r50h2ux_admin_call.sql; web/src/features/admin-call/model.test.ts; web/tests/e2e/r50h2-ux.spec.ts
- Asked: Nov 26 18:26, 18:43, Nov 27 07:13
- Rule: Abbas and Mahad weekly call, auto deck with approve and deny buttons: shifts, hours and pay, academy, hiring, social, numbers, owners, deposits, insurance billing, claims, tolls, fleet.
- Done when: the deck builds each week with working buttons.

## 12. Owners and calculator

### REQ-072 Calculator realism
- Status: done
- Proof: merge 4df06de9 (r50-hotfix2-ops); supabase/migrations/5141_r50h2_owner_calc.sql; web/src/features/owner/EarningsCalculator.tsx
- Test: supabase/tests/99_r50h2_owner_calc.sql; web/src/features/owner/earnings.test.ts
- Asked: Nov 25 19:23
- Owner: "2015 RDX beats a 2025 CR-V"
- Rule: 80% occupancy about $1,200 a month, floor $800, higher for better cars; rough-estimate disclaimer.
- Done when: a 2015 RDX never beats a 2025 CR-V.

### REQ-073 Ownership documents
- Status: done
- Proof: merge 4df06de9 (r50-hotfix2-ops); supabase/migrations/5144_r50h2_ownership_documents.sql
- Test: supabase/tests/99_r50h2_ownership_documents.sql; web/tests/e2e/r50h2-ops-uploads.spec.ts
- Asked: Nov 26 01:53
- Rule: every ownership document uploaded; VIN and plate read and attached to the car and owner portal.
- Done when: an upload fills VIN and plate.

### REQ-074 Owner and renter rewards
- Status: done
- Proof: merge 32e867b2 (r50-hotfix2-ux); supabase/migrations/5151_r50h2_rewards_game.sql (renter, owner and staff Rewards pages)
- Test: supabase/tests/99_r50h2ux_rewards_game.sql; web/src/features/rewards/game-model.test.ts
- Asked: Nov 20
- Rule: rewards per docs/blueprint and areas already built; discount games with points for every user type.
- Owner rewards details (Nov 20, recorded Nov 28 from the chat audit): the 6-month merch kit is redeemed by the owner pressing a button, never shipped automatically; 12 months: a premium merch kit (not a free detail); no 24-month tier; $25 rental credit on the owner's birthday; referring an owner earns $100 (rules in REQ-153).
- Done when: each user type has a rewards page.

### REQ-075 Tracker alerts
- Status: done
- Proof: docs/changes/2026-11-20-r48-tracker-alerts.md
- Test: supabase/tests/99_r48trk_tracker_events.sql
- Asked: Nov 20
- Rule: tracker alerts to owners and renters, pound database, location on interactions.
- Done when: alerts fire once trackers are installed.

## 13. SEO and growth

### REQ-076 Every offer on every page
- Status: in progress
- Proof: merge 52ff1ccb (r50-hotfix2-seo); web/src/features/seo (offers module); Done when needs the live site after the combined deploy (every SEO page)
- Test: web/src/features/seo/families-offers.test.ts
- Asked: Nov 16 to 20, Nov 26 06:37, repeated Nov 27
- Owner: "I don't think you built them"
- Rule: SEO pages carry every offer: rental, long-term, insurance replacement, chauffeur, GPS trackers and kill switch, owner program, body shop, detailing. They show in list bars and on every page, as designed modules not walls of text.
- Done when: each offer shows in the list bars and on every SEO page, verified on the live site.

### REQ-077 Area details
- Status: not started
- Proof: none yet
- Test: to be added with the work
- Asked: Nov 27
- Rule: area pages carry parking lots, transit, gas prices and local stats, only real cited data.
- Done when: each area page shows these with a source.

### REQ-078 Vehicle details
- Status: not started
- Proof: none yet
- Test: to be added with the work
- Asked: Nov 27
- Rule: vehicle pages carry full-tank price for that car, full-tank range, fuel efficiency, EV kWh and charge cost, tire and rim sizes and all specs, only real cited data.
- Done when: every field has a cited source or is left out.

### REQ-079 Search Console
- Status: in progress
- Proof: merge 52ff1ccb (r50-hotfix2-seo); supabase/migrations/5160_r50h2_search_console.sql; Done when needs the live site after the combined deploy (an auto-fix with proof and a keyword report)
- Test: supabase/tests/99_r50h2_seo_hiring_traction.sql
- Asked: Nov 26 06:37, Nov 27 04:01
- Owner: "Sure you implemented auto-correct of Search Console errors?"
- Rule: errors auto-fix with proof; full keyword research from Search Console.
- Done when: proof of an auto-fix and a keyword report exist.

### REQ-080 Tracker pages
- Status: in progress
- Proof: branch r50-hotfix2-seo (not on main)
- Test: to be added with the work
- Asked: Nov 20
- Rule: dedicated tracker product page and cluster; prices Owners free tracker with $150 install; monthly fee $25, $20, $15 by car count for everyone; waitlist wording, no in-stock claims.
- Done when: pages match these prices.

### REQ-081 White-label page
- Status: done
- Proof: merge 52ff1ccb (r50-hotfix2-seo); web/src/app/rental-software/page.tsx (in no menu)
- Test: web/src/features/software/content.test.ts
- Asked: Nov 26 06:36
- Rule: descriptive but vague, no pricing, hidden from navigation.
- Done when: the page exists and is not in navigation.

### REQ-082 Lead source
- Status: done
- Proof: docs/changes/2026-11-20-r48-seo.md
- Test: supabase/tests/99_r48seo_leads_trackers.sql
- Asked: Nov 16 to 20
- Rule: lead page shows source, search terms and landing page.
- Done when: each lead shows all three.

## 14. Renter experience

### REQ-083 Countdown and progress
- Status: done
- Proof: merge 32e867b2 (r50-hotfix2-ux); web/src/features/portal/PickupCountdown.tsx; web/src/features/portal/AddToCalendar.tsx; web/src/components/portal-ui/Milestones.tsx
- Test: web/tests/e2e/r50h2-ux.spec.ts; web/src/features/portal/booking-ics.test.ts
- Asked: Nov 26 07:00
- Rule: renter countdown to pickup, add to calendar, celebratory progress; progress trackers for booking, owner application, staff closing, loyalty.
- Done when: each shows for its user.

### REQ-084 Widgets and native app
- Status: not started
- Proof: none yet
- Test: to be added with the work
- Asked: Nov 26 06:58, Nov 20
- Owner, Nov 28 21:33: "Don't forget that we want to launch apps for everything."
- Rule: iOS and Android home, lock screen, control centre widgets per role; a real native app.
- Done when: widgets and app ship to the stores.

### REQ-085 Investor view
- Status: in progress
- Proof: merge 52ff1ccb (r50-hotfix2-seo); supabase/migrations/5162_r50h2_traction.sql (monthly active users and days rented on the deck and investor Home); "units" is not defined: confirm with the owner
- Test: supabase/tests/99_r50h2_seo_hiring_traction.sql; web/src/features/deck/traction.test.ts
- Asked: Nov 26 15:42
- Rule: investor deck and portal show monthly active users and units.
- Done when: both numbers show.

### REQ-086 Design reels
- Status: not started
- Proof: none yet
- Test: to be added with the work
- Asked: Nov 26, Nov 20
- Rule: each Instagram reel the owner sent is watched in his browser and applied.
- Done when: each reel has written rules and shipped changes.

## 15. Infrastructure and quality

### REQ-087 api.carmacars.ca certificate and server switch
- Status: in progress
- Proof: merge 38c7572a (r50-hotfix2-infra); scripts/deploy/cf-site.sh; Done when needs the live site after the combined deploy (certificate and /api/health)
- Test: scripts/deploy/cf-site.test.mjs
- Asked: Nov 20, Nov 25 20:13
- Owner: "server switch still not done, insane"
- Done when: api.carmacars.ca has a valid certificate and /api/health returns 200 on the new server.

### REQ-088 Build and deploy off the OVH server
- Status: in progress
- Proof: merge 38c7572a (r50-hotfix2-infra); .github/workflows/deploy-vps.yml; Done when needs the live site after the combined deploy (builds on GitHub runners)
- Test: GAP
- Asked: Nov 25 21:58
- Done when: tests and builds run on GitHub runners.

### REQ-089 Full test of every portal
- Status: not started
- Proof: none yet
- Test: to be added with the work
- Asked: Nov 27 00:26
- Owner: "Test every function of every portal with my Chrome. Extremely thorough"
- Done when: a written pass covers every function of every portal.

### REQ-090 Process
- Status: in progress
- Proof: branch r50-hotfix2-req (not on main)
- Test: to be added with the work
- Asked: Nov 20 to Nov 27
- Rule: GitHub is the source of truth for code and database; one combined CI run per release; full checks before every deploy; helpers do not run CI; queue new requests into the unreleased release; cheaper model for routine work; post an update in the Team WhatsApp group when a release goes live; push finished work without asking; watch for and fix machine limits.
- Done when: each release follows these.

### REQ-091 Review everything
- Status: in progress
- Proof: branch r50-hotfix2-req (not on main)
- Test: to be added with the work
- Asked: Nov 27 07:00
- Owner: "Review every single thing I've discussed"
- Owner (Nov 29 09:27): "make sure the audit of the entire chat is complete and youve done everything ive described to u"
- Rule: nothing the owner asked is dropped; the ledger and this file list all of it.
- Done when: every item here is Done or has a named owner and date.

### REQ-117 CI only on the integration branch
- Status: done
- Proof: .github/workflows/ci.yml (push only to main, r50-hotfix2 and release/**; pull_request; Run workflow; concurrency per ref); hotfix-notes/ci-root-cause-2026-11-27.md
- Test: the db-base, db and db-suite jobs of ci.yml (scripts/test-merge.sh fails when a file is not run exactly once)
- Asked: Nov 27
- Owner: "make sure you're not doing things systematically wrong; that's what's causing the long CI runs and test fails"
- Rule: CI runs only on the integration branch; helpers test locally; never push onto a red base. A helper branch runs the suites it touches locally (scripts/test.sh, or the db file alone on a copy of the base database; npm run test:unit; the node checks) and pushes with [skip ci]. When the integration branch is red, one CI doctor makes it green before anyone branches from it or merges into it. One push of the integration branch runs CI once for all merged helper work. A 99_ test never depends on the data or settings another 99_ test leaves.
- Done when: no CI run starts on a helper branch, and the integration branch is green before helpers branch from it.

### REQ-118 Amazon SES and the server switch
- Status: in progress
- Proof: branch r50-hotfix2-comms (5090 to 5092, not merged yet); branch r50-hotfix2-infra (server deploy)
- Test: GAP
- Asked: Nov 27 12:36
- Owner: "Setup amazon ses and the switch to the server ASAP"
- Owner (Nov 29 09:27): "make sure amazon ses emails r working for carmacars"
- Rule: site emails send through Amazon SES, and carmacars.ca is served from the company server.
- Done when: site emails send through SES (SES account ca-central-1 is out of sandbox, 50,000 a day, 0 sent so far) and carmacars.ca is served from the company server.

### REQ-119 Insurer emails and phone stay as they are
- Status: done
- Proof: owner decision, Nov 27 12:36: the current insurer sender, invoice link and phone stay (closes the Blind Spot domain and phone question)
- Test: GAP (an owner decision, nothing to build)
- Asked: Nov 27 12:36
- Owner: "The insurer emails are correct. And the phone number is fine"
- Rule: keep the current insurer email sender, invoice link and phone number.
- Done when: no change is made to the insurer sender, invoice link or phone.

### REQ-120 Every CarmaCars change also goes into each Almash build
- Status: in progress
- Proof: none yet (no port since Nov 24)
- Test: GAP
- Asked: Nov 27 12:36
- Owner: "Has always been built on Almash builds as well"
- Rule: every CarmaCars change is also built into each Almash build.
- Done when: each Almash build carries the CarmaCars changes up to the current release.

### REQ-121 Uncertain e-Transfers go to the Rental Desk
- Status: done
- Proof: the Rental Desk page, section "E-Transfers to match": the 9 unmatched or uncertain e-Transfers (outside the repository)
- Test: GAP (a working document, not code)
- Asked: Nov 27 12:36
- Owner: "The e-transfers u don't know for sure what they correlate to should go to the rental desk doc"
- Rule: an e-Transfer that cannot be matched for sure to a booking is listed on the Rental Desk page, not guessed.
- Done when: every unmatched or uncertain e-Transfer is listed on the Rental Desk page under "E-Transfers to match".

### REQ-122 Turo trip emails read by the site
- Status: in progress
- Proof: none yet
- Test: GAP
- Asked: Nov 27 13:14
- Owner: "Turn on the Turo email thing but make sure it doesn't break anything"
- Rule: Turo trip emails forwarded from rent@ go to trips@in.carmacars.ca and the site reads them; the root carmacars.ca mail (Google Workspace) stays as it is.
- Done when: Turo trip emails forwarded from rent@ reach trips@in.carmacars.ca and are read by the site, root carmacars.ca mail (Google Workspace) unchanged.

### REQ-123 Database busy errors after the server switch
- Status: in progress
- Proof: merge of r50-hotfix2-dbbusy (f02c7aa2): web/scripts/vps-server.mjs serves a long-tail page from the copy this build kept (src/lib/edge/page-cache.ts keptCopyFresh), as the Worker's edge copy did
- Test: web/src/lib/edge/page-cache.test.ts
- Asked: Nov 27 12:36
- Owner: "I'm getting a bunch of error notifications from the site, fix it"; "Setup amazon ses and the switch to the server ASAP"
- Rule: the site on the company's server never floods the Admins with "the database is busy" errors; the long-tail pages crawlers read are not rendered again while a good copy is fresh.
- Done when: site_errors shows no "gave up: the database is busy" spike for 24 hours after the deploy, and the 15-minute error spike incident does not reopen.

### REQ-124 Email first, texts only where speed matters
- Status: not started
- Proof: none yet (follow-up release; not built in hotfix 2)
- Test: GAP
- Asked: Nov 27 13:24
- Owner: "Go by email and in general try to move people to the emails because it's cheaper than text"
- Rule: when Quo credits run out, held texts go by email (keep 5090's email fallback; this answers the REQ-045 question). Everywhere a message can go by email or text, email is the default; texts only where speed matters (codes, same-day pickup and return).
- Done when: the notification map defaults every event with both channels to email, with a short list of text-only events.

### REQ-125 3D model of every car (future idea)
- Status: not started
- Proof: none yet (a future idea: not for this release)
- Test: GAP
- Asked: Nov 27 15:05, 15:30
- Owner: "We should be able to have a 3d model of every car eventually because of all the check in and check out photos right"; "No just keep 3d models as a future idea to implement later"
- Rule: later, not now. Note: it needs a walk-around video at each check-in and check-out (8 to 12 photos are too few for photogrammetry or Gaussian splatting), and it runs on our own server.
- Done when: to be set when the owner schedules it (a future idea, no build yet).

### REQ-126 The installed app and every redirect stay on the public host
- Status: in progress
- Proof: see the commit that adds web/src/lib/http/public-origin.ts and the guard test in web/src/lib/http/local-redirect.test.ts
- Test: web/src/lib/http/local-redirect.test.ts
- Asked: Nov 27 15:55
- Owner: "When doing the app bookmark thing, it says localhost and stops working. Wtf fix that"
- Rule: behind Caddy and vps-server.mjs, req.url reads http://localhost:3000. Same-site redirects use localRedirect(path) (relative Location). An absolute address (OAuth redirect_uri, links) uses publicOrigin(req). No route builds a browser-facing address from req.url or u.origin.
- Done when: the installed app (Add to Home Screen) and every redirect on carmacars.ca stay on the public host; no response sends a browser to localhost.

### REQ-127 E-Transfer requests for renters who pay by e-Transfer
- Status: in progress
- Proof: branch h57e-money (not on main, not live): migration 5350 (etransfer_requests; app.etransfer_request_send emails renter_etransfer_request with the exact amount, the e-Transfer email and the booking number as the message, once per amount; the unpaid hold runs at least 24 hours from the request; the received e-Transfer is matched by itself as in REQ-038 and the request is paid on Finance's confirm); web checkout page (sent with card payments paused; "Pay by e-Transfer instead" with cards on: EtransferChoose.tsx), EtransferPay.tsx shows the request; guide 5351 (renter, Sign and pay)
- Test: supabase/tests/99_h57e_money.sql (sections 1 to 3); web/src/features/money/card-pay.test.ts
- Asked: Nov 27 15:55
- Owner: "Need to implement e-transfer requests when someone wants to pay via e-transfer"
- Rule: open, next release.
- Done when: a renter who chooses e-Transfer gets an email request with the exact amount, the e-Transfer address and the booking number as the message, the booking waits for that payment, and the received e-Transfer is matched to the booking automatically.

### REQ-128 Never accept an offer for the renter
- Status: not started
- Proof: none yet (open; a rule for staff and Claude)
- Test: GAP
- Asked: Nov 27 15:55
- Owner: "don't accept the offer for him"
- Rule: a rule for staff and Claude.
- Done when: Admin tools and Claude never use Book it now (accept an offer without the renter) unless the owner names that action for that booking.

### REQ-129 "Not available" never blocks a free car, and always says why
- Status: in progress
- Proof: migration 5195 (app.vehicle_blocker; every "not available" or "not free" refusal ends with "blocked by" the booking or calendar block; offer_revise takes vehicle_id); 5111 (an ended booking never blocks) ships with it. Cause of CC-10674: the live database (build 97e9b615) has 3810 but not 5111, so the Kia Forte stayed "presumed out" behind CC-10602 (confirmed, pickup never recorded, return Nov 26).
- Test: supabase/tests/99_r50h2_avail.sql
- Asked: Nov 27 15:43, 15:50, 16:51 (CC-10674)
- Owner: "Trying to put this booking through, but it says ... the car is not available. Force the booking."; "Make sure that stops happening, because whatever is causing that has happened before, and that has become a regular issue."; "Why the fuck is it marked cleaning it's already available and put that booking into the Kia forte. Do it for me. And make sure that doesn't happen again"
- Rule: a car is refused only for a real overlap (another booking that holds it, or a calendar block), never for a past trip left open. Every refusal names the exact booking (number, status, dates) or block (reason, source, dates). The connector moves an offer to another car with the checks of Admin > Edit the offer.
- Done when: production runs 5111 and 5195; an offer moves to a car whose last rental was never closed and is booked; a refused car names its blocker on every screen and in the connector.

## 16. Earlier decisions (Oct to Nov 12, from the chat extraction)

### REQ-092 Corporation, shares and shareholder money
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Oct 2026 (T2, T12, T14)
- Owner: "CarmaCars.ca is 18122211 Canada Inc. My 50% shares should be under my own corp and Mahad's 50% shares should be under his own corp."
- Rule: Mahad and the owner share all workload, invest equally, own equally and withdraw in equal amounts. Shareholder personally owned cars: 90-10 (10% to the shared corp, 90% to the owner payout). Cohosted cars: revenue goes to the corp, then the owner share is paid out. Staff and owners get a 20% kickback on referred rentals ("referral kickback: 20% of the rental"). Shareholder cars pay the company monthly insurance and trackers and pay first and last upfront. Investor payments: 12 blended payments. Coverage sold to renters comes from a third party.
- Done when: Agreements, statements and payouts all follow these terms.

### REQ-093 One agreement per owner and owner money rules
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 6 (T600)
- Owner: One agreement per owner covers all cars; owner pays ServiceOntario, inspection and appraisal directly
- Rule: CarmaCars collects only $100 tracker install (now $150) plus monthly fees plus first and last month insurance. Self-managed owners are paid 100% of owner revenue on the 10th. Claim leftover after repair on third-party owner cars stays with CarmaCars (lawyer or broker approves). Referral kickback is deducted before owner revenue.
- Done when: Owner agreement and statement code match these rules.

### REQ-094 Public car code, not fleet size
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 24 (T1000)
- Owner: "Fleet numbers or codes r good for when a renter is describing a car they r looking at to us."
- Rule: The public site shows the car code CC-xxxx, never the fleet size. Staff AI assistant with usage alerts at 80%, investor deck, VIN-first car entry, native apps after the website.
- Done when: No public page shows the fleet size; codes show.

### REQ-095 List cars with no roadblocks
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 21 (T901)
- Owner: "It's a necessity to be able to list cars with no roadblocks."
- Rule: A car goes public with only year, make, model, plate or VIN, supply type and rates; missing photos, documents and signatures are warnings. Hard gates only at handover: car on the fleet policy and renter verified. Publish now button; auto-publish on by default.
- Done when: A car with only those fields publishes; handover is blocked until the two gates pass.

### REQ-096 Renter coverage rules (OPCF 27 and credit card)
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 21 (T901)
- Owner: "Renters must be able to upload their insurance policy if using OPCF 27 coverage, and if using credit card rental coverage, they must be paying with a credit card that actually has rental car coverage."
- Rule: Credit card, not debit or prepaid, the same card as the payment; staff approve before confirming.
- Done when: Both routes work and staff approval is required.

### REQ-097 Legal text word for word
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 21 (T800)
- Owner: "CarmaCars: legal text changes before launch" applied word for word
- Rule: PAD payee "[company legal name], operating as CarmaCars"; NSF-only single retry on the later of the 18th or 3 business days after return, never over 30 days; Late Fee as its own invoice line; renter-facing always "Protection Plan", never insurance, coverage or the provider name; investment agreements need an Admin countersign; signing officer Abbas Al-Mashita, Director. The only admin access is through rent@carmacars.ca.
- Done when: Every renter-facing page, email and agreement matches the legal review doc.

### REQ-098 Admin portal easy to navigate
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 21 (T800)
- Owner: Admin portal "super difficult to navigate and intense" (31 nav links)
- Rule: Fewer, grouped navigation links; every upgrade also applies to each relevant staff portal.
- Done when: Admin navigation is grouped and each role sees only its links.

### REQ-099 Edit renter details
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 25 (T1751, T1755, T1757)
- Owner: "There's no way to adjust a renters details. We accidentally entered someone's email wrong and need to change it asap"
- Rule: Admin and CS/Sales can edit name, email, phone, DOB, address and licence; an email change updates the auth user, is audit logged and warns on duplicates (case: yichengchen@gmail.com to yichengchen0923@gmail.com, booking CC-10012).
- Done when: An email edit changes sign-in and is in the audit log.

### REQ-100 Add any fee to any booking
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 25 (T1759, T1763)
- Owner: "the future we should be able to add in any sort of fee at all to any booking"
- Rule: Staff can add a fee line (young driver fee $70 case) to any booking including confirmed and in progress; the outstanding balance recalculates, the renter is notified with a pay link, the renter portal has a Pay button, owner statements update.
- Done when: A fee added to a confirmed booking is payable by the renter at once.

### REQ-101 01 Motors CRM sync excludes partner cars
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 25 (T1767, T1771)
- Owner: "it only syncs over the non-partner cars."
- Rule: The outbound GoHighLevel sync sends only our cars and cohost cars, never supply_type partner; enforced in the database and by a test.
- Done when: A partner car never appears in the outbound sync.

### REQ-102 Discount game rules
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 22 to 25 (T1306, T2012, T2013)
- Owner: "People that win a prize should be able to play again"
- Rule: Re-show after 60 s on site or the 2nd page view; at most 3 a visit and 6 a day; never in checkout; one code per person per day and per booking; codes expire in 7 days; "Play again after claiming" default cooldown 1 day; all admin settings.
- Done when: The game follows each limit.

### REQ-103 SEO page multipliers
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 22 (T1311, T1313, T1317, T1319, T1330)
- Owner: "Need seo multipliers for all those pages for DUI, bad drivers record, uber/ubereats/doordash/hopp/lyft rentals, and whatever else u suggest"
- Rule: Detailing, body shop, DUI, gig driver and occasion pages exist for every car, place, colour and term (terms from the place_terms table). The pages are for SEO only: do not change booking rules or site copy to match. Header menu adds only Chauffeur; no menu links to SEO or vehicle pages; a small quiet footer "Browse" section only. Programmatic SEO is a feature on the investor deck without page-count promises.
- Done when: The page families exist, the menu is as stated and the deck slide exists.

### REQ-104 CarmaCars phone line from settings
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Oct 21 (T1034, T1036, T1026)
- Owner: Real line is (289) 312-5991 (Quo), not 289-321-5991
- Rule: The number comes from site settings, never hard-coded. Quo set up with caller id, menu, text-backs, contacts, call hold and call transcripts. CarmaCars Quo, Cloudflare and GitHub accounts stay separate from Almash.
- Done when: No hard-coded number in code, emails, agreements or guides.

### REQ-105 VIN-decoded listing data is correct
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 22 (T1304)
- Owner: "the gearbox and seats info seems to be wrong too"
- Rule: Trim lists, gearbox and seats decode correctly (Beetle, Jetta, Forte cases); cited data only.
- Done when: The sample cars show the right trim, gearbox and seats.

### REQ-106 Fleet page filters can hide
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 22 (T1515)
- Owner: "there should be a way to hide the options menu because that takes up a lot of the screen"
- Rule: A small arrow hides and shows the filter menu on the fleet page.
- Done when: The filter menu collapses on desktop and phone.

### REQ-107 Facebook Marketplace
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 25 (T1753, T1765)
- Owner: "For fb marketplace I just need the auto replies and auto posting."
- Rule: Meta auto replies; posting and replying through Chrome; ready-to-post listings; a quick page /fb; Quo auto text reply.
- Done when: Listings and replies run without manual typing.

### REQ-108 Website needs real photos
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 25 (T1769, T1773)
- Owner: "My website also desperately needs photos."
- Rule: Licensed stock photos on SEO pages; real fleet photos through the guided photo flow.
- Done when: Every published page and car has a real or approved photo.

### REQ-109 Admin lists are in the order they came in
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Nov 12 (T4401)
- Owner: "it should probably be chronological in the order that it came in, not alphabetical."
- Rule: Renters, bookings, offers, leads and hiring lists default to newest or arrival order, not alphabetical.
- Done when: Each list opens in arrival order.

### REQ-110 Town hall and interview reminders
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Nov 12 (T4403, T4407)
- Owner: "I mean to remind them through notifications and through the actual staff portal."
- Rule: Remind everyone, including the owner, about the town hall and interviews by notifications and the staff portal, not WhatsApp or calendar. Google Calendar connect must work.
- Done when: Reminders arrive in the portal and as notifications.

### REQ-111 Hiring alerts and tough interviews
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Nov 12 (T4409)
- Owner: "You can notify me when a new applicant comes through, when an AI interview gets done and when a live call gets booked ... Make the interviews difficult, a pre-screening to the academy."
- Rule: Notify the owner on those three events, with no action required except when an interview is booked; interviews act as a hard pre-screen to the academy.
- Done when: The three notices fire and only a booked interview creates a task.

### REQ-112 Secrets in GitHub for setup steps
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Nov 12 (T4411)
- Owner: "put the values into a GitHub secrets thing, so I literally just have to copy and paste it in and click submit"
- Rule: Every setup the owner must finish is prepared so he only pastes and clicks (Google OAuth values to GitHub secrets).
- Done when: Each owner setup step is one paste and one click.

### REQ-113 Close unused browser tabs
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Nov 12 (T4413)
- Owner: "There are way too many tabs open. This is a mess."
- Owner (Nov 29 04:11): "the tabs are all a mess still, use what u were previously using and close out the tabs that ur done with"
- Rule: Close tabs when finished; use the CarmaCars Chrome profile for CarmaCars work.
- Done when: No stray tabs remain after a browser task.

### REQ-114 Insurer rental data on the rental
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Oct 2026 (T2200 to T2211)
- Owner: "insurer rentals can be longer than 30 days"
- Rule: Claim number, policy number, licence and adjuster details are saved on the renter profile or rental; insurer pays HST on top; VLF billed (target $20 a day); insurer rentals may exceed 30 days; the sales portal must let sales staff enter rentals and offers; the numbered company name (not CarmaCars) shows as the sender name on insurer emails.
- Done when: An insurer rental holds all those fields and sales can create it.

### REQ-115 Nightly storage cleanup
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Oct 21 (T1019)
- Owner: "ya why not"
- Rule: Nightly auto-cleanup of old test reports and guide screenshots (about 3:23am); photos, documents, signed agreements and backups are never touched.
- Done when: The cleanup runs and none of the protected data is deleted.

### REQ-116 Email and To do organiser
- Status: not started
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Oct 21 (T1010)
- Owner: "i need ur help with an automatic organizer for the emails and with everything in my to do list"
- Rule: Automatic email organiser and To do handling, running inside the account (not tied to one business inbox).
- Done when: Incoming mail is sorted and tasks are tracked automatically.

### REQ-180 Test accounts and bounced addresses never get email, texts or push
- Status: in progress
- Proof: supabase/migrations/5380_req180_no_mail_to_test_accounts.sql: trigger zzz_no_test_no_suppressed on notification_outbox, phone_outbox and push_outbox. Sender found: app.admin_email_digests (supabase/migrations/5051_r50_admin_email_quiet.sql:261) inserted the hourly staff_digest_hourly row as 'queued' for verify-admin@carmacars.ca, skipping the suppression check of 0018:877.
- Test: supabase/tests/99_req180_no_mail_to_test_accounts.sql
- Asked: Nov 28
- Owner: "every hour at :30 several Delivery Status Notification (Failure) bounces arrive for verify-admin@carmacars.ca" in the rent@carmacars.ca mailbox (test accounts must never be sent real email, SMS or push; a bounce stops repeat sends)
- Rule: Test accounts (verify-* addresses, Resend test inboxes) are excluded where the outbox row is written, not per email. An address on the email suppression list (bounce, complaint, manual) is never queued again, whichever job writes the row.
- Done when: the hourly Admin digest, any other outbox insert, a text and a push to a test account are not sent, and a bounced address gets no repeat.

### REQ-181 The owners' names never appear anywhere public
- Status: not started
- Proof: none yet. Live check Nov 29 03:20: /, /about, /terms, /privacy, /cancellation-policy, /contact, /owners, /investors, /careers and /llms.txt show no owner name; the page the owner saw is not identified yet. The public GitHub repository holds the names (0052 signing officer, test data, docs).
- Test: GAP
- Asked: Nov 29 03:18
- Owner: "Remove my name from the public website page. It shouldn't be anywhere public at all. That's unacceptable."
- Owner (Nov 29 08:42): "my name shows up on privacy policy and idk where else"
- Owner (Nov 29 04:11): "remove my name from everywhere asap"
- Rule: no owner or director name (Abbas Al-Mashita, Mahad Hussain or their first names) on any public page, structured data, sitemap, llms file, public PDF or public repository. Signed agreements shown only to their own parties may name the signing officer.
- Done when: the page the owner saw no longer shows the name, a build check fails if an owner name reaches a public page or the public build output, and the repository is private or holds no owner name.

### REQ-182 A ChatGPT business profile for CarmaCars
- Status: in progress
- Proof: Business Hub (chatgpt.com/business-hub, launched Nov 10 2026) opened in the CarmaCars Chrome; claiming needs the owner's ChatGPT sign-in, then verification (domain TXT record recommended), then a Persona identity check by the person managing it.
- Test: GAP (live check: the CarmaCars profile shows in ChatGPT with the verified check)
- Asked: Nov 29 03:18
- Owner: "Apparently, we can submit our business to ChatGPT so that they have a business profile for us"
- Done when: the CarmaCars listing is claimed and verified in ChatGPT Business Hub with the correct address, hours, phone, website and services, and the same is done for each Almash business with a public website.

## Added by the Nov 29 full chat audit

These items were found in the owner's chat (turns read and sampled are listed in the audit note) and were not in this file. Their dates are approximate (the chat turn is named). Status "in progress" with Proof "none yet" means the build state is not verified.

### REQ-185 Sitemap routes never time out
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: Nov 29 04:11 (repeats REQ-148, REQ-167)
- Owner: "fix the sitemap timeout"
- Rule: every sitemap route (/sitemap, /sitemap.xml, the index and each index file) answers from stored rows or stored counts, keyed and limited, with no request-time scan over the large tables. A cold or empty cache answers from a cheap fallback, never a timeout. The vehicle tier sitemaps are not pruned (Nov 28 20:19 decision).
- Done when: site_errors shows no statement timeout on any sitemap route for 24 hours after the deploy, EXPLAIN ANALYZE at production scale (about 10M rows) shows each route under 1 s, and a test or self-check fails on a slow sitemap.

### REQ-186 Every e-signature carries the signer's own signature
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: Nov 29 09:27
- Owner: "meishya's pdf thing still doesnt show her actual signature but she mustve signed on the website, everyone does..." "make sure everyone is actually signing out their name for the esignatures and it puts a signature on the contract"
- Rule: every e-sign flow (renter, owner, staff, investor, partner agreements, lead generator terms) makes the signer type or draw their full name before they can sign, stores it with the time, IP address and location, and prints that signature on the signed PDF next to their name and date. Signing by only clicking a Sign button is not allowed. Signatures already on file without a name image are listed to the Admin so the signer can be asked to sign again.
- Done when: a new signature on each agreement type shows the signer's name as a signature on the PDF page, the signed PDF of CC-10468 (RA-20038) is regenerated with it or its signer is asked to sign again, and a test fails when a signed agreement has no signature name.

### REQ-187 Owner terms: engine, transmission and major suspension problems are not covered
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "Need to include engine blowups and tranny problems and major suspension problems to terms with owners as things that we do not cover."
- Rule: the owner agreement and the owner terms on the site list engine failures, transmission failures and major suspension problems as not covered by CarmaCars, next to the other exclusions.
- Done when: the owner agreement text, the owner portal terms and the public owner page all list the three exclusions, and the agreement version is bumped so owners accept the new terms (REQ-178).

### REQ-188 Host vehicle pickups have a photo section
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "Need to include a section for host vehicle pickups so we can document photos of the vehicle when we picked it up from the host."
- Rule: when staff pick up a car from its owner (host), the field job has a photo section that records the car's condition at that pickup, kept on the car and visible to Admin and the owner.
- Done when: a pickup from a host shows a photo step, the photos appear on the car's record, and a test covers the step.

### REQ-189 Photos upload from the camera roll, several at a time; renters first, then staff
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "Also photos for pickups and returns need to be a thing where u can upload from camera roll and multiple at a time. Not one per angle. Maybe show a suggestion of angles or something but ya that shit is annoying. And u need to be asking renters to do these photos and if they don’t do it then we do it. Also we should be able to add onto the renters photos."
- Rule: pickup and return photo steps accept many photos at once from the camera roll or camera, with the angles only as a suggestion. Renters are asked to take them first; when they do not, staff take them; staff can add photos to the renter's set.
- Done when: a renter and a staff member each upload five photos in one action on a phone, staff add to the renter's set, and the angle list is a hint that does not block saving.

### REQ-190 A booking shows as booked before payment or pickup is recorded
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "And it’s still really weird with the bookings that come through and then they don’t show up as booked or whatever cuz payment hasn’t been recorded or pickup hasn’t been done. That’s not a good workflow and it fucks up our operations."
- Rule: a booking that comes through shows as booked on the calendar, the car's availability and the Today board from the moment it is confirmed, with payment and pickup shown as its own open steps. It never disappears or looks unbooked while it waits for payment or pickup.
- Done when: a confirmed booking with no payment and no pickup shows on the calendar and Today with two open steps, and a 99_ test covers it.

### REQ-191 Renters check themselves out; no non-return emails for returned cars
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "Renters are complaining that they returned cars and they’re getting spammed with non return emails cuz of the trip not being marked as completed. They should be able to do their own checkout and it’s still too complicated and weird to do the check-ins and checkouts for either party."
- Rule: a renter can finish their own checkout in a few taps; a return the renter reports stops all non-return emails and texts; check-in and checkout are simple for renters and staff.
- Done when: a renter who reports the return receives no further non-return message, and the check-in and checkout take no more than three screens each at 375 px.

### REQ-192 The logo is used everywhere
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "I attached the file for the logo in all formats. Please apply it everywhere applicable. And I mean everywhere. Even as profile pics where necessary and emails and everything."
- Rule: the CarmaCars logo files the owner supplied are used on every page, portal, email, PDF, profile picture, app icon, social image and share preview where a logo belongs.
- Done when: a check lists every surface (pages, portals, emails, PDFs, favicons, app icons, profile pictures, share images) and each shows the supplied logo.

### REQ-193 A custom fleet-lease agreement for the owner with 30+ cars
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "I have a vehicle owner named Andrew who is going to be giving us 30+ cars but under a very custom structure which is defined below. . We need a contract an agreement for him specifically." "Vehicles transferred to a numbered corporation and leased to our company." "Regular vehicle payment: $580/month per vehicle." "Troubled vehicles: $200/month per vehicle." "All vehicles must be well-maintained and in good condition upon delivery." "Engine and transmission: His responsibility." "Tires, brakes, oil changes and ball joints: Our responsibility." "Shocks and rustproofing: His responsibility." "Non-claim-related refurbishment: His responsibility." "Insurance claims: 20% claim split to him." "Monthly payments remain consistent during claims." "Write-off under 18 months: 100% of payout to him." "Write-off after 18 months: 50% of payout to him."
- Rule: one agreement for this owner with exactly those terms, built on the fleet lease flow (fleet_lease_car_set), and his cars paid at those monthly amounts and claim splits.
- Done when: the agreement exists with those terms, is signed, and a test or statement shows the $580, $200, 20% and write-off rules applied to his cars.

### REQ-194 VIN entry by camera or photo everywhere a VIN is typed
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "I also want to confirm. Have you added the ability to add vins by photo detection/camera detection across the whole website every single place that vins need to be entered?"
- Rule: every VIN field on the site (owner, Admin, staff, field) has a camera or photo option that reads the VIN and fills the field.
- Done when: each VIN field on a phone shows the camera option, reads a VIN photo, and a list of every VIN field is checked in a test.

### REQ-195 A referred owner keeps the 10% upcharge and sees the cars' performance
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "The owner listed as max should be at 40% management fee and $350 per month per car. However the 10% upcharge from 30% management fees should go to the vehicle owner, Karan. He referred the deal and wants to keep that margin for him and he wants visibility into any car under max’s performance."
- Rule: the owner listed as max pays a 40% management fee and $350 per month per car; the 10% above the normal 30% goes to the referring owner as a referral payout, who can see the performance of every car under max.
- Done when: max's cars carry the 40% and $350 terms, the 10% appears as a payout line to the referrer, and the referrer's portal shows max's cars' performance, read only.

### REQ-196 The website heals itself and learns from earlier fixes
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "The website should be self healing during any issues. And it should be learning from all previous fixes so that it can fix itself."
- Rule: known failures are matched against a stored library of earlier fixes and the fix is applied automatically, without Claude or the owner; each new manual fix adds a library entry (the heal agent and heal_status are the base).
- Done when: a failure of a known kind is repaired with no human step and logged, and every fix shipped adds a library entry or a recorded reason it cannot.

### REQ-197 Hero and sample photos rotate through our own cars
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "The sample photos you’ve used across the website such as in the hero and what not should maintain the same backgrounds as what exists on there now, it looks good.  but rotate through a collection of different vehicles of ours as the vehicle in there instead of the sample vehicle, and it can show a sample vehicle if no car loads."
- Rule: hero and sample-photo slots keep today's backgrounds and show our own cars in turn; the sample vehicle shows only when no car loads. Related to REQ-002 and REQ-144.
- Done when: the hero and home sections show a different one of our cars on a refresh, on the same background, and the sample car appears only when none loads.

### REQ-198 Emails never name a software provider
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "The emails still say we’re with supabase. Fix that"
- Rule: no email, banner or notice names a vendor such as Supabase, Resend or Cloudflare to staff or customers unless the page is about that service's own usage.
- Done when: a build check fails when an email template contains a vendor name, and the live emails show none.

### REQ-199 Search across the whole website
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "There should be a way to search the whole website for stuff, for example when investors want to find their portal"
- Rule: a site search finds pages, portals and help for the signed-in role and for visitors, for example an investor finding the investor portal.
- Done when: searching 'investor' as a visitor and as an investor leads to the investor portal, and a test covers three role searches.

### REQ-200 Agreement changes do not force a new signature
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "Changes to rental agreements should not force renters to sign again. Put it in the terms somewhere that we can change the agreements without needing a resignature. Because this is effecting extensions and adjustments to rentals. So to clarify, when changing something to a rental or an agreement, the agreement should just stay signed but with the new terms in place."
- Rule: the terms say CarmaCars can change a rental's terms without a new signature; an extension or adjustment keeps the signed agreement and shows the new terms in place, with no re-sign step.
- Done when: extending a signed rental leaves it signed with the new dates and price on the agreement, the terms carry the sentence, and no re-sign request is sent.

### REQ-201 The Blind Spot rental agreement is filled in completely
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "Fuel levels and kms and every single detail like that needs to be filled in on the blindspot car rental agreement, it’s important." "the line with an x right below box 2 should have the renter's signature" "the line with an x in box 40 should have the renter's signature" "the per hour late needs to be filled out with the hourly late fee" "VLF should exist in box 43 as a total and to the left of 43 as its daily rate, NOT in the pre adjustment (48) box" "i assume i dont have to reexplain this for u for the underage fee and CDW and winter tires and LDW and T&LDW and PAP/PEC and Waiver Saver" "fuel out and fuel in need to be filled out" "total charges have to be accurate" "Some other fields r confusing about which car goes in, such as “insured vehicle information” being the car that was getting driven and replaced by a rental car during an insurer billed rental" "There should be a way to type directly into the agreement and it updates your data."
- Rule: the Blind Spot rental agreement form is filled as listed (signatures in box 2 and 40, hourly late fee, VLF in box 43 with its daily rate, each fee in its own box, fuel and kms out and in, accurate totals, insured vehicle versus rental car in the right boxes) and Admin can type into it and the data updates.
- Done when: a generated agreement for an insurer rental and for a direct rental has every listed box correct and matches the booking totals, and typing in the form updates the booking.

### REQ-202 Cleaning fee for excessively dirty cars or smoking is 300
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "also our cleaning fee for excessively dirty cars or smoking should be updated to 300"
- Rule: the cleaning and smoking fee is 300 in settings, the agreement, the fee list and every public page.
- Done when: settings, the agreement text and the fee page all show 300 and no old amount remains.

### REQ-203 The offer preview sits under the Send the offer button
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "When submitting an offer, the “offer as the renter sees it” is way below at the bottom instead of being below “send the offer”"
- Rule: on the offer form, the 'offer as the renter sees it' preview sits directly below the Send the offer button.
- Done when: at 375 and 1440 the preview is the next block under the button.

### REQ-204 Deposit refunds stay with Stripe; deposit fees as low as possible
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "Also I believe the refunds aka deposit returns aren’t working because stripe paid out those funds into our account. Shouldn’t those funds just stay with stripe instead of getting deposited to us and then we have to upload the funds back? Fix this. Also make sure we have as low fees as possible on deposit collections."
- Rule: deposits are held as authorizations or kept in the processor so a return does not need funds sent back from the company account, and deposit collection uses the lowest-fee method available.
- Done when: a deposit return completes with no manual top-up, and the fee per deposit collected is documented and the lowest of the options tested.

### REQ-205 Google review points
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 2400 to 2404)
- Owner: "Keep the Google review thing" "Do not put a disclosure" "Lawyer signed off."
- Rule: renters earn 100 points once per completed rental for leaving a Google review, on by default, with an 'I posted my review' claim and an Admin list of claimed reviews that can be reversed. Points never depend on rating or wording. No disclosure line is shown (the owner's lawyer signed off).
- Done when: the Rewards page and the review email show the action when the Google review link setting is filled, points are granted on the claim, and Admin can reverse an entry.

### REQ-206 Late fee 17.5% of the daily rate per hour; fixed extension options
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 2906)
- Owner: "Ok do 17.5% and implement all this into r27" "And make the quick extensions as 1 hour and 3 hours and then go to 1 day and 3 days and then 1 week and then 1 month."
- Rule: the hourly late fee is 17.5% of the daily rate with a $25 minimum per hour (late_fee_hourly_bps 1750); the extend options are exactly 1 hour, 3 hours, 1 day, 3 days, 1 week and 1 month.
- Done when: an $850 per day car shows $148.75 per hour late, an $80 per day car shows the $25 minimum, and the extend panel lists the six options.

### REQ-207 Quiz guard against click-through and a higher pass mark
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3700 and 3701)
- Owner: "We need some sort of safety guard to make sure that staff are not just clicking every single button and try quizzes again and again and make the percentage pass for each quiz higher please" "Make Jamal safy redo his two academy things"
- Rule: the academy detects click-through and repeated quick attempts and voids them, and each quiz needs a higher pass percentage than before; the named staff member redoes his two academy items.
- Done when: a click-through attempt is voided, the pass percentage per quiz is higher than the old value in settings, and the named staff member has his two items reset.

### REQ-208 Book it now needs Admin approval; owner bookings are labelled
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3707 and 3708)
- Owner: "The book it now option on the request for staff to send back as an offer has to be a gate kept a little bit through an admin approval or something because it’s a bit too powerful" "When an owner is booking their own car, we need some sort of notification or something so we recognize that. Like I know it because I know who the owner is but a normal sales person would be very confused by there’s a zero dollar booking."
- Rule: Book it now on a request needs Admin approval or an Admin-set permission; a booking an owner makes of their own car shows an 'Owner booking' label and notice to staff.
- Done when: a Sales user cannot book it now without approval, and an owner's zero-dollar booking shows the label on the booking, calendar and request.

### REQ-209 Coverage choice is clear on the request page; credit card coverage is checked
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3706 and 3709)
- Owner: "And needs to be more clear on our request page what kind of coverage the renter wants to book with" "If a customer selecting credit card coverage, then they should be selecting what credit card they have and you should be checking it across your credit card coverage database and seeing if it does actually have coverage if it doesn’t, then it should notify them so they can move onto different kind of credit card coverage option. Also, since not every single credit card covers the value of the car you should be declining it as a protection option for certain vehicles as well." "And when a customer says, they want to use their own insurance policy such as using OPCF 27, then you’d have to be requesting the policy to be uploaded"
- Rule: the request page shows which coverage the renter chose; credit card coverage asks which card, checks it against a credit-card coverage list and tells the renter when it has none; credit card coverage is declined for cars above the card limits; OPCF 27 asks for the policy upload (REQ-096).
- Done when: a card with no rental coverage shows the notice and offers other options, a high-value car does not offer credit card coverage, and OPCF 27 requires the upload.

### REQ-210 SEO pages: every language, always a positive message, first-page relevance
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3710 and 3711)
- Owner: "Add to multiply for all the SUO pages for every single language" "Make sure every single seo page will rank on the first page of google because of its relevance and make sure every single seo page never says that we don’t have that car available, unless either show the similar cars we have available or ask them to sign up to request that vehicle. Never state we don’t do a specific service, keep things as positives not negatives."
- Rule: every SEO page multiplier (REQ-103) exists in every supported language; no SEO page says a car or service is unavailable: it shows similar cars or a request form; the copy is positive.
- Done when: a crawl of every SEO page in every language finds no 'not available' or 'we don't' wording, and each page shows similar cars or a request form when the car is not in the fleet.

### REQ-211 First Google result for Turo complaints; steer traffic off an over-requested car
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3712 and 3713)
- Owner: "I want to be the first Google result every single time somebody complains about Turo" "Why is the Cadillac 2015 CTS the hottest car on my website it’s getting absolutely ridiculous. How many people keep requesting it please somehow fix that because I want Traffic directed to other cars."
- Rule: SEO pages and answers target people who complain about Turo; the page for the over-requested 2015 Cadillac CTS and its internal links give way to other cars so traffic spreads.
- Done when: pages for Turo complaint searches exist and rank in Search Console data, and the CTS share of requests drops in the Visitors report after the change.

### REQ-212 Part sourcing tool for claims (later)
- Status: not started
- Proof: none yet. The owner said not to build it yet
- Test: GAP
- Asked: early Nov (chat turn 3714)
- Owner: "Don’t build this yet, but I want to build a part sourcing tool every time my car is in a claim, but don’t build it yet. Just remember that I want that."
- Rule: do not build now. When it is built: every car in a claim gets a part sourcing tool.
- Done when: built only after the owner says to start; until then this item stays open and unbuilt.

### REQ-213 A page for every major Toronto event
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3715)
- Owner: "For every major event that happens in Toronto, I want to have an SCO page/blog page about that event and how you might want to rent a car. For example, when somebody comes to Toronto for veld, they might type in veld Rent-A-Car and I want to rank for that so include that for every single major event happening in Toronto and the great Toronto area."
- Rule: every major event in Toronto and the Greater Toronto Area has an SEO page that explains renting a car for it.
- Done when: a list of the year's major events each has a live page in the sitemap, in every language.

### REQ-214 SEO pages carry rich, sourced car and area data
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3718 to 3724)
- Owner: "Make sure the vehicle tracker features and pricing and details are not hard coded but also offered as a page and on every single seo page and are very detailed" "Another thing to show on all the SCO pages as well as all the transit stops nearby is parking lots nearby as well as parking options for street parking" "Add more things to the SCO pages such as Park ability of cars a amount of suitcases you can fit into a car amount of passengers you can fit into a car amount of seats if it has a sunroof ranking, each feature out of 10. Charging speed full tank range type of gas. It takes type of light for the headlight how long there wide they are how tall they are how many of them have been produced how many of them are in North America and brainstorm more data points that we can get and put into these pages so that they are more interest to Google when indexing and ranking our website. Make sure to follow a writing kit for all of his data and source all of the data for free." "Also include things on the SCO pages like what kind of charging cable can be put into a car whether has CarPlay or not. Years of production, where they were made where they were sold common problems, average price point MSRP recalls."
- Rule: SEO pages show the tracker details from settings, nearby parking lots and street parking beside transit stops, and, per car, the listed data points (parkability, suitcases, passengers, seats, sunroof, scores out of 10, charging, range, fuel, lights, size, production counts, charging cable, CarPlay, years and places built and sold, common problems, price, MSRP, recalls), all from free cited sources and written to the writing kit. Never an invented value.
- Done when: a car page and an area page show the listed blocks with a source for each value, and a test fails on a value without a source.

### REQ-215 Lead intent signals from calls, notes, messages and site activity
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3720)
- Owner: "Make sure that call transcripts and notes and messages and also generate signals for leads and also the website signals generate an INTENT for each renter and signals like budget and car classes and duration and things like that"
- Rule: call transcripts, notes, messages and website activity produce signals for each lead and renter: intent, budget, car class and duration, shown on the lead.
- Done when: a lead with a recorded call and site visits shows intent, budget, class and duration chips, with their sources.

### REQ-216 Own Canadian address data instead of the Google Maps API
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3721)
- Owner: "Download all the addresses from Canada so that we don’t have to use a Google Maps api anymore"
- Rule: address search and validation use a stored Canadian address dataset on our own server, so the Google Maps API is not needed for addresses.
- Done when: address entry works with the Google key removed, and the dataset covers Ontario first, then Canada.

### REQ-217 Delivery price by distance, $75 base
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3722)
- Owner: "Deliveries should probably be auto calculated using distance with $75 as a base and then increasing price based off distance from our address"
- Rule: delivery fees are computed from distance to the delivery address, starting at $75 and rising with distance from our address.
- Done when: two addresses at different distances show different delivery fees starting from $75, and Admin can change the base and rate.

### REQ-218 Sending back an offer is simple
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3725)
- Owner: "The thing to send back offers is still too complicated and cluttered for the average stupid sales person to figure out the process has to be made simpler and smoother because right now it feels very buggy"
- Rule: the send-back-offer flow has few fields, clear steps and no clutter, usable by a new Sales person without training.
- Done when: a new Sales user sends an offer in under one minute on a phone with no help, and the e2e test covers the flow.

### REQ-219 VAs are paid every two weeks and each VA has KPIs
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3692)
- Owner: "Set up biweekly billing for the VA to pay them out" "Set up KPI’s for each VA"
- Rule: each VA's pay is computed and prepared for payout every two weeks, and each VA role has KPIs shown to the VA, their manager and Admin.
- Done when: a biweekly pay run lists each VA's hours and amount as an Admin To do, and each VA has KPI tiles.

### REQ-220 RentalCover affiliate API with markup; eligibility by Canadian Black Book or AI
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3692 and 3507)
- Owner: "Use my chrome browser to set up the affiliate API with rental cover. The markup is allowed. We’re a rental company lol this is legal we have the licenses." "No just use the Canadian black book or use ai to figure out value from online when trying to figure out vehicle eligibility for rentalcover" "1. whatever rentalcover shows"
- Rule: the RentalCover affiliate API is connected with our markup allowed; vehicle eligibility is set from the Canadian Black Book value or an AI estimate of online value; the Protection Plan details shown to renters are whatever RentalCover shows.
- Done when: a renter can buy RentalCover on a booking at our marked-up price, eligibility is decided by value, and the plan details match RentalCover's.

### REQ-221 A new salesperson needs approval after joining the WhatsApp chat
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3693)
- Owner: "There are sales people in the portal that are working with customers when they’re not in the WhatsApp chat, and I’ve never spoken to them. It’s very problematic. When a new sales person does the on boarding process and checks off that they have joined the WhatsApp chat, admins and fleet va should get a notification to approve their on boarding before they get any sort of access anywhere. Implement this for all previous sales people and anybody with the staff portal at all."
- Rule: after a staff member says they joined the WhatsApp chat, Admins and Fleet VAs are notified and must approve them before any access; this applies to all existing staff with a staff portal.
- Done when: a new staff member has no access until approval, existing staff were re-checked, and a test covers the approval.

### REQ-222 Staff working schedules
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3695)
- Owner: "Customer service : Your schedule is 6 days a week and 10 hours per day. 8am to 6pm. Your day off is every tuesday. And your breaks are up to your discretion, just be reasonable please" "Finance: Hey so your days are Monday Wednesday and Friday as well as every 10th and 15th. If you have overflow work, then it is suggested that you come into work one more day that week. You start on Wednesday. Your hours are 10am to 7pm. Breaks are up to your discretion; just be reasonable" "Fleet: 6 days a week, Sunday off. Your hours can be 11am to 9pm Toronto time. Breaks are flexible, just be reasonable"
- Rule: these schedules are the stored schedule for each role, used in welcome messages, the staff agreement, the shift and attendance views and the careers page.
- Done when: each role's page and agreement show its schedule exactly as written.

### REQ-223 Owner statements never show zero for rented cars
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3696)
- Owner: "Owner statements keep showing zero for everything and it’s very confusing because I have definitely been rentals on multiple of these cars"
- Rule: an owner statement shows every rental, payout and fee of the period for the owner's cars; zero is shown only when there was none.
- Done when: statements for owners with rentals in the period show the rentals, and a test compares statement totals with bookings.

### REQ-224 A rebooking lead goes to the agent who booked the renter first
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3697)
- Owner: "When a renter wants to rebook by default, give that lead to the same agent that booked them originally, but the release it after the normal release rules for leads"
- Rule: a rebooking lead is assigned to the agent who booked that renter before, then released under the normal lead release rules.
- Done when: a returning renter's new lead goes to the earlier agent and is released on the normal timer.

### REQ-225 Staff see the renter's original request and the history of offers
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3698)
- Owner: "Sales people and other staff should be able to see the original request that has been submitted by the customer as well as a history of offers so we can revert back to those"
- Rule: the request page shows the customer's original request and every offer sent, with a way to go back to an earlier offer.
- Done when: a request with three offers lists all three and the original request, and reverting to one works.

### REQ-226 All merch and promo items are CarmaCars
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 4802)
- Owner: "Merch is all carmacars."
- Rule: every merch and promo-item supplier thread and order (pens, caps, stickers, air fresheners, labels, business cards, plate frames) is for CarmaCars and signed as CarmaCars.
- Done when: no merch message goes out under another brand.
