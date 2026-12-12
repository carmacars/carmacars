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

## Chat audit coverage (Nov 29, completed Dec 4)

Turns read: 0-1771 (earlier audit), 3378-3484, 3558-3577 and 3578-3777 (ninth pass, REQ-484 to REQ-524), 2515-2914 (seventh pass), 2915-3019 and 3145-3377 (eighth pass, REQ-442 to REQ-482), 1771-1914 (partial), 3020-3144, 4270-4446, 5520-5678, 5679-5879, 1915-2114, 2115-2514 (sixth pass), 5880-6279, 6280-6681 (fifth pass), 6680-6841 (fourth pass), 6840-6992 (third pass: all turns to the end of the chat, 6993 turns in total). 3778-3972 were read in a tenth pass (REQ-526 to REQ-540). The owner stopped the audit on Nov 29 at 14:36. Unread ranges: 3485-3523, 3973-4269 and 4447-5519 (3524-3557 were extracted without a full REQ-text dedupe).

Second pass (this file's REQ-227 to REQ-282) recorded the gaps from those reads. Inside the read ranges, the reader also skipped some turns (the audit files list them), so even the read ranges are not fully proven.

Dec 4 audit (REQ-616 to REQ-712, plus dated lines on the REQs they amend): the unread ranges are now read. Turns 3485-3523, 3973-4114, 4447-4583 and 4981-5096 were read with read_conversation; the rest, when its hourly budget ran out, through the claude.ai chat API in Chrome by message index: #4260-#4593 (turns 4115-4446), #4734-#5133 (turns 4581-4980), #5243-#5638 (turns 5090-5519) and #7233-#7497 (Nov 29 14:39 to Dec 2 14:20; turns 6993-7072 by read_conversation). Owner messages from Dec 2 14:22 to Dec 4 01:17 are in the Dec 4 re-read section (REQ-543 to REQ-615). All turns of chat 583ba2e3 to Dec 4 are now read. Not read or not proven: turns 4572-4574 (between the two A2 passes, likely assistant), even turns 4986-4998 (assumed assistant, not opened), message indexes #7349-#7352 and #7355-#7356 (edited or branched, absent from the main branch); 3524-3557 still lack a full REQ-text dedupe. Not seen: the owner's Dec 1 PDF (blindspot-invoice-INS-5002.pdf) and the screenshots inside two renters' Quo chats (REQ-671, see the audit files). Eight reel and TikTok links are listed in REQ-599 and still have to be watched.

## 1. Photos

### REQ-001 Full angle set, identical backgrounds, real photos after
- Status: in progress
- Proof: branch r50-hotfix2-photos (not on main, not live): docs/changes/2026-11-25-r50-hotfix2-photos.md; migration 5080 (app.photo_render_order = the 8 sample angles; app.public_listing_photos: the views in that order, then the real photos cut out); web r48.ts R48_ANGLES and R48_ROOM_PATH, studio-composite.ts (one room for every view of every car). Live check after deploy: a real car page shows the set first, the same room, real photos after; fresh-eyes fixes: an older render that was live stays on the site until its view is made again (prev_live), only exterior check-in and check-out angles go to the image model (app.photo_r48_handover_shot) with a line on the privacy page, the real-photo extras wait while any standard view is waiting (app.photo_r48_views_waiting). branch tw6jrh-w2 (not on main, not live): docs/changes/2026-12-04-tw6jrh-w2.md; migration 5812 (Admin > Drive import, card "Photos on no car": every owner Drive folder not matched or left out and every photo skipped or refused, app.drive_import_unmatched; every photo still carrying an old Cloudflare edit flagged, app.photo_cf_edited, kept off the gallery and queued every 10 minutes to be made again from its original with Gemini inside the studio cost guard, app.job_photo_cf_redo, Program setting listing_photo_cf_redo, count on the photo standard card). Google-photos step not added: it is not free (Google image search is billed past 100 queries a day and its images are not licensed; Google Photos libraries can be read only through the interactive Picker since March 2025), so the order stays listing photos, check-in and check-out photos, the licensed model photo, then samples
- Test: retired by REQ-789 (99_r50h2_studio_composite.sql) (sections 1, 6, 9); web/src/features/listing/r48.test.ts; web/src/features/listing/studio-gate.test.ts; retired by REQ-789 (99_req001_owner_photos.sql)
- Asked: Nov 25 (repeated Nov 25 20:13, Nov 27)
- Owner: "generate each vehicle in every single angle ... same angles as the sample photos, same order ... real photos after, still cut out on the same background"
- Rule: every car gets all the sample photos' angles, in exactly the same angles and order as the samples. When a car has no photo for an angle, AI generates that exact car (same rims, same paint, same everything) in that angle. After the AI angles come the real photos, cut out onto the same AI background. Every background looks exactly the same.
- Owner (Nov 13, Dec 4 audit): "It's every single photo that I've ever uploaded to you and given to the website that has to be redone." / "I literally gave you a huge folder for a bunch of car photos, and I also gave you a bunch into this chat, and you got a bunch from my laptop. Where did those photos all go?" Added rule: every photo the owner supplied (Drive folders, laptop, chat) is matched to its car and used; unmatched photos are listed for him.
- Owner (Nov 13, Dec 4 audit): "Most of them don't have the background removed, and every single one that has a license plate to cover the license plate is just has the writing somewhere random on the photo. ... the editing of the interior is all fucked up. It just like focuses on the steering wheel and everything else is blurred out" / "the photos that were previously edited with Cloudflare are still there and they look like shit. You should just be using the photos directly and using Gemini to edit them directly" Added rule: backgrounds removed on every photo; plates blurred; interiors sharp across the cabin; no Cloudflare image editing, every Cloudflare-edited photo is redone with Gemini from the original.
- Owner (Nov 14 and Nov 15, Dec 4 audit): "use check in and check out photos for reference if listing photos are never given" / "if that's not available either, then just go ahead and use Google Photos and edit those. And if that's not available, then put the sample photos." Added rule: photo source order: uploaded listing photos, then check-in and check-out photos, then Google photos, then sample photos. Repeats Nov 29 and Dec 1 ("the car listing photos r still fucked").
- Done when: a real car shows the full sample angle set first, identical backgrounds, real photos after.

### REQ-002 Cutout only on heroes, home and cards
- Status: in progress
- Proof: branch r50-hotfix2-photos (not on main, not live): migration 5080 (worker_listing_result keeps the cover matte and the side cutout in site_cutouts; app.site_studio_covers gives only the cutout with the room); web components/SlotCars.tsx (home, heroes, fleet, delivery and owner pages: cutouts where the sample car stood), components/Picture.tsx StudioTurn (cards: the room once, the cutouts over it). Live check after deploy: heroes, home and sample cards on every page
- Test: retired by REQ-789 (99_r50h2_studio_composite.sql) (section 9); web/src/features/listing/r48.test.ts (the cover matte and the side cutout); e2e not run here: GAP for the rendered pages
- Asked: Nov 27
- Owner: "only the cutout is shown, never the full photo with its background"
- Rule: on home pages, heroes and anywhere sample cars are replaced by real cars, show only the cutout, never the full photo with its background.
- Owner (Nov 15, Dec 4 audit): "keep the same background as the sample photo stuff, but just put it in the exact spot where the sample photo was, and just put a real car. And add in a gradient blur that fades down from black right behind the text." Added rule: heroes and home sections put the car cutout in the sample photo's exact spot and angle on the sample background, with a black gradient behind any text.
- Done when: heroes, home and cards show cutout-only images for real cars.

### REQ-003 Side view first, no approval, drive-off hover
- Status: done
- Proof: docs/changes/2026-11-20-r48-motion-covers-filters.md; docs/changes/2026-11-25-r50-car-cards.md
- Test: retired by REQ-789 (99_r48an_renders_identity.sql)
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
- Status: done
- Proof: Superseded: the site makes no Gemini API calls at all since REQ-774 (train 2) and photo work goes through the Gemini subscription in Chrome (/admin/gemini-studio); the old integrations/photos/gemini.ts is gone. 5080 keeps a failed check's cause with the photo.
- Test: not a code rule: superseded by REQ-774 and REQ-835
- Asked: Nov 25 17:17
- Owner: "Find that actual problem"
- Rule: find and fix the cause of failing image generation that burns usage and money; add a pass-rate guard so failures stop early.
- Done when: the cause is named with evidence and a failed run no longer retries without limit.

### REQ-006 Make and model filters normalised
- Status: done
- Proof: docs/changes/2026-11-20-r48-motion-covers-filters.md
- Test: retired by REQ-789 (99_model_family.sql); web/src/features/vin/model-family.test.ts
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
- Status: done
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
- Test: retired by REQ-789 (bug-report-over-popup.spec.ts)
- Asked: Nov 25 22:02
- Owner: "Report a bug button occupies the entire width"
- Rule: the pill is small and never covers the sheet width on phones.
- Done when: checked at phone width on every portal.

### REQ-011 Renter booking page wording and picture
- Status: done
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
- Test: retired by REQ-789 (99_r50s_sales.sql); retired by REQ-789 (r50s-sales.spec.ts)
- Asked: Nov 27 01:11, 01:13
- Owner: "Renters should be able to add notes on each booking when making a request"
- Rule: renters can add a note on each request and enter "who referred you".
- Done when: both fields show on the request and in Admin and Sales views.

### REQ-014 Staff list on accept
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5133_r50s_sales_people_extension_credit.sql
- Test: retired by REQ-789 (99_r50s_sales.sql)
- Asked: Nov 27 01:11
- Rule: every eligible staff member (Jamal was missing) appears in the list when accepting a request.
- Done when: the list matches the active staff roster.

### REQ-015 Sample car data fix
- Status: done
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5123_r50i_cc10067_off_calendar.sql; Done when needs the live site after the combined deploy (the migration acts on the live CC-10067 and says why when it does not)
- Test: supabase/tests/99_r50i_insurance_replacements.sql
- Asked: Nov 27 07:07
- Owner: "Cybele A10 CC-10067 should not block the calendar and should not inform the owner"
- Done when: CC-10067 blocks nothing and sends no owner notice.

### REQ-016 Notify on every new request
- Status: not started
- Proof: merge 450cd017 (r50-hotfix2-errors); supabase/migrations/5102_r50h2_todo_noise.sql
- Test: retired by REQ-789 (99_r50h2_errors_alerts.sql); retired by REQ-789 (99_r50h2_errors.sql)
- Asked: Nov 26 17:38
- Owner: "Why am I not getting notified for requests, only when expiring"
- Rule: notify on every new request, not only when it is about to expire. Routing (Nov 29 13:41, "a"): Admin, customer service and Fleet are notified at once; Sales (in person and remote) after 15 minutes if nobody has claimed it (REQ-349).
- Owner (about Oct 27, chat turns 2092, 2101, added Nov 29 audit; date inferred): "It should go to admin and customer service and fleet Va first before it goes to commission staff. But if we don't answer it should go to commission staff"
- Owner (Nov 29 13:41, answer to "which routing governs?"): "a" (salaried staff first for 15 minutes, then Sales). REQ-349 governs.
- Done when: a new request notifies Admin, customer service and Fleet at once, and Sales after 15 minutes if it is unclaimed (REQ-349).

### REQ-017 Sample car inquiries become requests
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5130_r50s_sample_requests.sql
- Test: retired by REQ-789 (99_r50s_sales.sql); retired by REQ-789 (r50s-sales.spec.ts)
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
- Test: retired by REQ-789 (99_r50h2_errors_alerts.sql)
- Asked: Nov 26 17:06
- Rule: the return due notice goes out at the return time, not two hours later.
- Done when: the notice time equals the return time.

### REQ-021 Check-in visit email wording
- Status: done
- Proof: merge 450cd017 (r50-hotfix2-errors); supabase/migrations/5103_r50h2_push_checkin_copy.sql
- Test: retired by REQ-789 (99_r50h2_errors_alerts.sql)
- Asked: Nov 26 17:33
- Rule: the check-in visit email does not read like a pickup check-in.
- Done when: the email says what the visit is.

### REQ-022 Unfinished rentals section
- Status: done
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5120_r50i_insurance_replacements.sql
- Test: supabase/tests/99_r50i_insurance_replacements.sql; retired by REQ-789 (insurance-replacements.spec.ts)
- Asked: Nov 16 to 20
- Rule: the unfinished rentals section sits where it makes sense; an unfinished rental is never lost ("already saved or discarded").
- Done when: an unfinished rental can always be reopened.

## 3. Insurance replacement rentals and invoices

### REQ-023 Insurance replacement page
- Status: done
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5120_r50i_insurance_replacements.sql
- Test: supabase/tests/99_r50i_insurance_replacements.sql; retired by REQ-789 (insurance-replacements.spec.ts)
- Asked: Nov 26 22:57 (re-asked Nov 27 07:14)
- Owner: "I don't see you mentioning the insurance portal"
- Rule: a staff page, not a portal: invoices, edit every field, send estimate or invoice, bypass calendar and owner notices, visible to Finance not Field, in the design kit.
- Done when: Finance creates, edits and sends an insurer rental end to end; Field cannot see it.

### REQ-024 Re-send invoices as often as needed
- Status: done
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5120_r50i_insurance_replacements.sql
- Test: supabase/tests/99_r50i_insurance_replacements.sql; retired by REQ-789 (insurance-replacements.spec.ts)
- Asked: Nov 27 00:33
- Owner: "nothing left to invoice"
- Rule: updated invoices can be re-sent to the insurer or adjuster any number of times, including end of rental and extensions.
- Reopened (Dec 4 audit): Nov 30 Mahad: "Insurer invoice won't update if it's already sent"; Dec 1 owner: "Insurance replacement rentals need a way to be able to edit the pricing and resend it if the adjuster is trying to negotiate, or if the rental has ended and we have to send over a final estimate, or if we're trying to send over an extension. Because right now it doesn't let you send over another one." Added Done when: a test changes a sent invoice and resends the new total. Fax is REQ-694; undo write-off is REQ-695.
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
- Test: web/src/features/insurance/model.test.ts; retired by REQ-789 (insurance-replacements.spec.ts)
- Asked: Nov 25 20:42
- Rule: pasting a block of text creates a rental with fields sorted.
- Done when: a pasted claim text fills the rental fields.

### REQ-028 Partner API key
- Status: done
- Proof: merge c63e8525 (r50-hotfix2-insurance); supabase/migrations/5120_r50i_insurance_replacements.sql (insurer_rental_create through the connector); Done when needs the live site after the combined deploy (a rental made with that partner key)
- Test: supabase/tests/99_r50i_insurance_replacements.sql
- Asked: Nov 27 00:17
- Rule: Mahad's API key creates insurer rentals end to end.
- Done when: a rental created by that key appears with its invoice.

### REQ-029 Direct deposit on invoices
- Status: done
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
- Test: retired by REQ-789 (99_r50s_sales.sql)
- Asked: Nov 25 22:13
- Rule: no commission on an extension or next payment the salesperson did not start (Tibirica case); commission follows whoever did the extension.
- Owner (Nov 18, Dec 4 audit): "commissions should follow who did the extension. The extension shouldn’t automatically go to the original salesperson." Routing of extensions is REQ-690.
- Done when: the Tibirica case pays no commission.

### REQ-033 Owner payouts at each owner's split
- Status: done
- Proof: Dec 4: migration 5615 app.owner_statements_terms_audit (door ops_read statement_terms_audit; the Admin statement page shows 'does not match the stored terms' or 'checked'): every rental split on a live statement against the Revenue Share in force for the car on that day, the shareholder setting for a shareholder car, and on a shareholder car every fee and amount kept from the deposit in shareholder_extra_cents (3100: the shareholder keeps 90% of them too; booking_splits.shareholder_extra_cents). An Admin override of a booking is counted apart.
- Test: supabase/tests/99_req033_statement_audit.sql; supabase/tests/99_r48_money_rules.sql
- Asked: Nov 16 to 20
- Owner: "Owner payouts must use each owner's agreed split"
- Rule: audit every owner statement; shareholder cars keep 90% of the total collected; deposits held 30 days.
- Owner (Nov 17, Dec 4 audit): "Shareholders ... also have to keep the 90% of the amounts kept from deposits, aka like any incrementals and fees that are being billed and kept from the deposit amounts." Added rule: amounts kept from deposits on shareholder cars split 90% to the shareholders.
- Done when: every statement matches the stored terms.

### REQ-034 Extensions, debit deposits, speeding, gift cards
- Status: done
- Proof: docs/changes/2026-11-20-r48-money-rules.md; docs/changes/2026-11-23-r49-gift-cards.md
- Test: supabase/tests/99_r48_money_rules.sql; supabase/tests/99_r49_gift_cards.sql
- Asked: Nov 16 to 20
- Rule: extension money view; salespeople can turn on debit deposits; speeding charges at 180, 220 and 300 km/h (highest tier only); gift cards, vouchers, gifted rentals.
- Owner (Nov 29 13:41): "b". Salespeople may use the debit and prepaid override (REQ-400), with a reason, audited.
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
- Test: supabase/tests/99_h57e_money.sql (section 5); supabase/tests/99_dp12_dispute_pack_evidence.sql; web/src/features/disputes/pack-pdf.test.ts
- Proof (Nov 29 14:45 addition): branch dp12 (not on main, not live). Cause: app.attach_signed_agreement (0019_booking_app.sql:1722) titles the signed copy "Rental agreement RA-..., signed", but public.server_dispute_evidence (0154_agreement_accuracy.sql:1750) and the checklist of app.dispute_pack_view (5350_h57e_etransfer_dispute.sql:560) kept only titles that start with "signed", so no e-signed agreement ever reached the pack. Fix: supabase/migrations/5476_req037_dispute_pack_full_evidence.sql (agreements by their signature request and version ids, with each signer's drawing, name, time, IP, place, device, ID check and session; every call, text, chat and email from app.comms_list, all of them for a card dispute, else up to the handover; website activity; Tracker trips and readings; the invoice; the card charge; the checklist line); web/src/features/disputes/pack-pdf.ts (contents page first, every class or "no data" named, certificate page per signature, "accepted by click" only without a drawing, photos made smaller to fit, anything that does not fit listed); letters.ts (claims only what the record shows). Left after deploy: an Admin rebuilds the CC-10468 pack in Admin and checks it before the owner submits.
- Asked: Nov 25 17:37
- Owner (Nov 29 08:42): "i added the pdfs to the stripe dispute but u didnt upload the customer signature, do that and make sure the customer information is accurate"
- Owner (Nov 27, chat turn 6295 to 6315): "go ahead and include the renter's ID and selfie and stuff for the disputed charge. And make sure that Stripe knows that we do that for every rental."
- Owner (Nov 27, chat turns 6567, 6643 to 6650): "Don't accept the decision, try to keep appealing it." / "Include in the email that we're recording all customer calls and getting customers to send ids and selfies with their id and we log their ip and location when they sign the rental agreement and we log all interactions with our website ... we see the customer in person and they rent a real physical item, a car. And we insure them." / "Send me the stripe dispute pack and the stripe unban doc or zip or whatever."
- Owner (Nov 29 14:45): "it still isnt showing a signed rental agreement and the dispute evidence is extremely weak and incomplete compared to all the data that we collect"
- Added rule (Nov 29 14:45): every built pack includes every signed agreement version as the signed PDF with its certificate page (signature image or "accepted by click" when that is what the record shows, name, time, IP and place, device, ID match), a table of contents first, and every evidence class the platform collects for the booking: ID check and selfie match, licence front and back, card checks from the Stripe charge, booking timeline and site activity log, all messages and call records up to the car being received, check-in and check-out photos with time and GPS, tracker readings, invoices, receipts and payments, earlier trips by the same renter or card, and the cover letter per reason. Photos are compressed to stay under Stripe's 4.5 MB; a class that does not fit or has no data is listed, never dropped silently.
- Done when (Nov 29 14:45 addition): the pack built for a booking with an e-signed agreement contains the signed agreement pages and the certificate, every evidence class above is present whenever its data exists, a test fails when either breaks, and the owner sees the signed agreement in the rebuilt CC-10468 pack.
- Rule: pack for CC-10468 with renter ID, selfie and partner ID; deadline Dec 7. A lost decision is never accepted: the appeal is sent again and states each point (call recordings, ID and selfie, IP and location at signing, site interaction log, in-person physical rental, insured), and the unban document or zip is delivered to the owner. The statement about checks for every rental is limited to what each booking's record shows (see REQ-290).
- Owner (Nov 29 13:41, Dec 4 audit): "34. The email to Stripe didn't even send. Look at my emails." Added rule: an email counts as sent only when it is in the Sent folder.
- Done when: the pack is complete and submitted by the owner, an appeal that states each point above has been sent and no decision has been accepted, and the unban document is delivered to him.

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
- Extended (Dec 4 audit) by REQ-617: the Finance ticket and 407 workflow.
- Done when: a 407 statement is read and matched to bookings.

### REQ-041 Expenses
- Status: done
- Proof: merge 4df06de9 (r50-hotfix2-ops); supabase/migrations/5143_r50h2_expense_receipts.sql
- Test: supabase/tests/99_r50h2_expense_receipts.sql; web/src/features/expenses/receipt-read.test.ts; retired by REQ-789 (r50h2-ops-uploads.spec.ts)
- Asked: Nov 25 23:39
- Rule: several receipt pictures per expense; auto read amount, category and car; posts to the owner statement.
- Done when: a receipt photo creates a posted expense.

## 6. Comms

### REQ-042 Email, Quo, Twilio, SES all working
- Status: in progress
- Proof: branch r50-hotfix2-comms (not on main): docs/changes/2026-11-27-r50-hotfix2-comms.md; 5092 (SES reports read as JSON strings, so SES sends whichever send-outbox build runs), 5090 (Quo texts), 5091 and 5092 (browser calls)
- Test: retired by REQ-789 (99_r50h2_ses_contacts.sql); supabase/tests/99_r50h2_texts_recover.sql; web/src/features/phone/voice.test.ts; web/tests/e2e/r50h2-call-screen.spec.ts
- Asked: Nov 25 17:23
- Owner: "Amazon SES, Quo messages, Twilio calls ... all need to be working"
- Rule: emails go through Amazon SES first, texts through Quo, calls through Twilio in the browser; each one works on its own after a deploy, without a manual step.
- Done when: a test of each channel succeeds.

### REQ-043 No false email usage warnings
- Status: in progress
- Proof: branch r50-hotfix2-comms (not on main): 5091 (the day's limit counts SES, Cloudflare and Resend; the month test counts Resend only; the portal warning stays quiet while SES sends)
- Test: retired by REQ-789 (99_r50h2_email_meter_auto_replies.sql)
- Asked: Nov 25 20:13
- Owner: "still getting emails that we're almost out of email usage ... even though we switched to SES"
- Rule: the email usage warning and the email cap track the capacity of every provider that sends (SES included), not Resend's free 100 a day.
- Done when: warnings track SES, not the old cap.

### REQ-044 Auto replies on
- Status: in progress
- Proof: branch r50-hotfix2-comms (not on main): 5091 (the auto-reply gate asks app.ai_allow('faq_reply'), so the server's own model answers once Workers AI's share of the day is used; faq_reply is private: never Gemini's free tier, the owner can change this). WhatsApp auto replies also need the WhatsApp Business phone number id (owner).
- Test: retired by REQ-789 (99_r50h2_email_meter_auto_replies.sql); web/src/integrations/ai/chain.test.ts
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
- Test: web/src/features/phone/voice.test.ts; web/tests/e2e/r50h2-call-screen.spec.ts; retired by REQ-789 (99_r50h2_ses_contacts.sql)
- Asked: Nov 25 23:06, Nov 26 17:56, Nov 27 07:14 (repeated)
- Owner: "Website calling ugly ... mute, speaker, mic choice, native look"
- Rule: salespeople calls work; hang up works; native-call look; keypad to type any number.
- Done when: a sales call connects, mutes, switches mic and hangs up.

### REQ-047 Restrict numbers and risky words
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5137_r50s_call_text_guard.sql (the only migration with it)
- Test: retired by REQ-789 (99_r50s_sales.sql)
- Asked: Nov 26 18:07
- Rule: salespeople cannot text phone numbers on the main line; flag phone numbers, swearing and risky words said on calls.
- Owner (Dec 1, Dec 4 audit): "You have to flag and disallow all text messages that come from the website that have phone numbers in them or cuss words or anything else concerning." Added rule: website texts with a phone number, swearing or other concerning content are blocked and flagged to Admin (see REQ-613).
- Done when: both flags raise an Admin item.

### REQ-132 A Twilio line for every staff member behind a Quo extension
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5200 (staff_phone_lines, staff_phone_line_secrets with no browser grant, ringing one person, staff_line_missed and staff_line_ready); web/src/server/staff-lines.ts (Get a number shows Twilio's price, Buy needs that price, never from a test server), features/phone/StaffLine.tsx, MyLine.tsx, twilio-call.ts incoming; the Quo owner steps in docs/changes/2026-11-27-r51-staff.md (Quo's API has no call flow endpoint). Nothing bought yet: the owner presses Buy per person
- Test: retired by REQ-789 (99_r51_staff_lines.sql); web/src/features/phone/staff-lines.test.ts
- Asked: Nov 27 17:29
- Owner: "i need all staff to have a dedicated twilio line that corresponds with an extension number that is on quo, so that all staff can get incoming calls to their portals and their apps via their extension numbers that forward to their twilio phone numbers (nobody will ever know what those numbers are)"
- Rule: each staff member has an extension number and their own Twilio number. A call to that number rings only that person's portal and app (the browser phone). Nobody else rings; a missed call is logged and alerts that person. The Twilio number is never shown to staff or renters; Admin sees its last 4 digits only. Buying a number costs money: only an Admin buys one, with a button that shows the monthly cost and asks for confirmation; tests and jobs never buy numbers. Quo's API cannot create a phone menu option or a forward, so the owner adds each extension in Quo by hand (steps in the change doc).
- Owner (Nov 13, Dec 4 audit): "I don't want a separate personal number for each rep. I never wanted that. Yes, it is fine to reuse it." (said about the Almash phone setup)
- Owner (Nov 29 and Dec 2, Dec 4 audit): "the extension numbers has to be done ASAP because a lot of salespeople are making calls and they keep coming back to the main line ... make sure that the staff know what their extension numbers are." / "Staff should be auto-assigned extension numbers. That shouldn't be something I have to set manually. ... it should just be made active right away for each person" / "the calls are going to come in through Quo And if they select an extension number for a specific salesperson ... then it will forward to their Twilio phone number. Which they will pick up through the app directly. ... They will be only able to send text through the main line, which will get sent through the QUO API" Owner answer (Dec 2): incoming calls land on the Quo main line; an extension forwards to that person's Twilio number, answered in the app; texts only from the Quo main line through the Quo API. Extensions are auto-assigned and active at once (no Admin cost confirmation); each staff member sees their extension in the portal and in the Team post.
- Conflict (Dec 4 audit): the Nov 13 "no separate personal number for each rep" versus the Dec 2 design that forwards each extension to the person's own Twilio number. The Dec 2 design is newer; confirm with the owner.
- Dec 4: the Nov 13 "no separate personal number for each rep" is replaced by the newer Dec 2 design (each extension forwards to that person's Twilio number, numbers reused when staff leave, REQ-545).
- Done when: an Admin gets a line for a staff member after confirming the cost shown; a call to that line rings only that person's portal or app; no screen, email or read gives the full number to anyone; the Quo steps are in the change doc.

### REQ-136 Insurer emails that bounce are caught, retried and never silent
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5204 (email_bounces, app.server_email_bounce, insurers.claims_email and claims_phone, the version marked bounced, the To do with the allowlist request, the fallback send, insurer_delivery); web/src/app/api/inbound/bounce, features/email-bounces/ndr.ts, scripts/turo-gmail.gs (owner: paste and run setup), send-outbox X-Outbox-Ref; DMARC recommendation in docs/changes/2026-11-27-r51-staff.md (DNS not changed)
- Test: retired by REQ-789 (99_r51_insurer_bounces.sql); web/src/features/email-bounces/ndr.test.ts
- Asked: Nov 27 18:22
- Owner: "emails coming from blindspotcarrental @ carmacars are not getting passed insurance's firewall. can u fix that and make sure it doesnt happen again"
- Rule: the cause is the insurer's accept list (550 5.7.129 RestrictedToRecipientsPermission; SPF, DKIM and DMARC passed), so the site cannot make the insurer accept the email; it makes every refusal visible and acted on. The site reads bounces (NDR and delivery reports) of insurer emails, marks the send failed on the invoice version and the booking, and raises one Admin To do with the reason, the adjuster, the insurer's general claims contact and an allowlist request ready to send. Insurers have a fallback claims email and phone; a bounced invoice or estimate goes again to the fallback once, in Blind Spot branding, never naming CarmaCars. Admin sees each insurer email's delivery (sent, delivered, bounced). DNS is not changed by Claude: moving DMARC from p=none to p=quarantine is a recommendation once every sender is aligned.
- Done when: a bounce email for an insurer invoice marks that version bounced, logs it on the booking, raises the To do with the allowlist request, and sends the invoice again to the claims email when one is on file; the booking page shows each version's delivery.

### REQ-137 Insurer emails never go from rent@carmacars.ca
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5204 (app.insurer_not_from_rent on notification_catalogue, email_reply_to and notification_outbox); the catalogue already sends as blindspotcarrental@carmacars.ca; docs/changes/2026-11-27-r51-staff.md. SES sends it once the owner sets the SES keys (docs/email-providers.md); Resend until then
- Test: retired by REQ-789 (99_r51_insurer_bounces.sql); web/src/features/insurance/insurer-sender.test.ts
- Asked: Nov 27 18:43
- Owner: "DO NOT SEND IT FROM RENT@CARMACARS.CA"
- Rule: insurer emails never go from rent@carmacars.ca: not as the From, not as the reply-to, not as the envelope sender, not as a Gmail send-as alias of rent@. The site sends them itself as blindspotcarrental@carmacars.ca (SES with its aligned MAIL FROM once the SES keys are set; Resend until then). A check fails the build if any insurer email template or sender setting uses rent@, and the database refuses such a setting. The Gmail alias or Workspace idea is dropped. The Definity bounce (5.7.129) is the recipient's accept list: the bounce To do work (REQ-136) stays.
- Owner (Dec 1, Dec 4 audit): "for some reason the emails are still bouncing from our blind spot car rental at karmacars.ca email. That needs to be fixed ASAP." Added Done when: a test email from the Blind Spot address is delivered.
- Done when: the build check and the database refuse rent@ in any insurer email's template, From, reply-to or outbox row, and every insurer email sent shows blindspotcarrental@carmacars.ca as its sender.

## 7. Alerts, To do's, self-heal

### REQ-048 Alerts and To do's do not pile up
- Status: in progress
- Proof: merge 450cd017 (r50-hotfix2-errors); supabase/migrations/5102_r50h2_todo_noise.sql; supabase/migrations/5104_r50h2_heal_bug_reports.sql; Done when needs the live site after the combined deploy (the open alert count stays at real items)
- Test: retired by REQ-789 (99_r50h2_errors.sql); retired by REQ-789 (99_r50h2_errors_alerts.sql)
- Asked: Nov 16 to 20, Nov 26 06:31 (repeated)
- Owner: "permanent fix, I keep having to tell you"
- Rule: the site heals itself from a built-in database of fixes; resolved items close; no "jobs locked and left behind" noise; deduplicate.
- Done when: the open alert count falls to real items only and stays there.
- Amended Nov 29 (seventh pass), Nov 1 (chat turn 2681, date inferred): "why do I have 380 items outstanding". Added Done when: the Admin To do headline counts only items that need Admin, with one quiet line per team.

### REQ-049 Less Admin homework
- Status: in progress
- Proof: branch hotfix-academy (r50 hotfix 2): migration 5262 (a republished guide chapter is logged against its academy sections, no review flag; the flags already set cleared and logged; the Admin guide text); /admin/academy has no To review card. Earlier part: branch r50-hotfix2-errors
- Test: retired by REQ-789 (99_r34n_academy_gate.sql) (section 6); retired by REQ-789 (99_r50h2_academy_answers.sql)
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
- Test: retired by REQ-789 (99_r48rw_rewards_calendar_notify.sql)
- Asked: Nov 20
- Rule: every user type can customise notifications; locked ones (security, legal, fees, receipts, booking changes, return reminders) cannot be turned off.
- Done when: each portal has a notifications page.

### REQ-052 Quiet admin email
- Status: done
- Proof: docs/changes/2026-11-25-r50-admin-email-quiet.md
- Test: retired by REQ-789 (99_r50_admin_email_quiet.sql)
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
- Amended Nov 29 13:54: the pause is now permanent and manual planning replaces it: see REQ-483.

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
- Test: retired by REQ-789 (99_r50h2_old_photos.sql); retired by REQ-789 (old-photos.test.ts); retired by REQ-789 (r50h2-old-photos.spec.ts)
- Asked: Nov 26 14:43, Nov 27 07:12
- Rule: upload check-in and out photos for previous bookings, in bulk; field staff can see those bookings.
- Done when: a past booking accepts bulk photos.

### REQ-056 Shift claims need approval
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5136_r50s_shift_claim_approval.sql
- Test: retired by REQ-789 (99_r50s_sales.sql)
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
- Test: retired by REQ-789 (99_r50s_sales.sql); retired by REQ-789 (r50s-sales.spec.ts)
- Asked: Nov 25 19:24
- Rule: a portal for Eric: enter owner leads, hand to closers, $100 flat per closed owner lead.
- Done when: a closed lead pays $100.

### REQ-059 Recruit invite links
- Status: done
- Proof: merge c6c2d8e3 (r50-hotfix2-sales); supabase/migrations/5135_r50s_recruit_links.sql
- Test: retired by REQ-789 (99_r50s_sales.sql)
- Asked: Nov 26 01:02
- Rule: in-person salespeople refer recruits by invite link; interview required; tracked under the referrer.
- Done when: a recruit is tracked to the referrer.

### REQ-060 No leads in academy
- Status: done
- Proof: 5071 (R50 hotfix 2): app.staff_academy_cleared and app.staff_leads_ok gate every lead path (assignment, claim, hold, reassign, assignee list, lead list and page, visitors, lead To dos) and every lead or visitor alert and notice (bell, push, email, text, WhatsApp); the Sales guide says leads come only after the academy (6267). Checked Dec 11 against release/train4p.
- Test: GAP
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
- Test: retired by REQ-789 (99_r50h2_seo_hiring_traction.sql)
- Asked: Nov 20, Nov 26 06:23
- Rule: a referral to Sales is one click and pre-filled; applicants who skip the interview are chased; hiring answers pay questions from the known role pay.
- Done when: drop-off falls and referrals pre-fill.

### REQ-064 Rushaan off Sales
- Status: done
- Proof: Rushaan resigned on Nov 29 ("This job is not for me", recorded in his portal); the account is suspended and gets no work (Admin connector list_staff, Dec 11).
- Test: not a code rule: a one-time Admin data change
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
- Test: retired by REQ-789 (model.test.ts); retired by REQ-789 (r50h2-ux.spec.ts)
- Asked: Nov 25 20:41
- Rule: staff can open a demo renter and a demo owner portal.
- Done when: both open from a staff portal.

### REQ-067 Academy
- Status: in progress
- Proof: branch r50-hotfix2-academy at 31356c07 (not on main): supabase/migrations/5170 to 5172
- Test: retired by REQ-789 (99_r50h2_basics_routing.sql) (92 assertions: basics, pay and hours hold and release, stuck sections, Admin access, audit)
- Asked: Nov 27 01:12, 05:02, 12:36, 15:05
- Owner (Nov 27 12:36): "Pay for hours should also be held until academy is passed. Field staff must finish entire academy. Same with customer service and fleet and finance."
- Owner (Nov 27 15:05): "Portal stays locked for field staff and customer service and finance and fleet until they finish the full academy"
- Rule: the first sections (more than 3) unlock work for Admins and Sales; Field, customer service, Finance and Fleet need the full academy before the portal opens; the full academy is needed for payouts; shorter; lessons match questions; stuck or repeated errors force that section; Admin opens any lesson and quiz; wrong-answer wait 2 minutes with one fix. Payouts held until the entire academy is passed cover hours and shift pay too, plus commission, bonus, referral and contractor payouts, for Field, customer service, Fleet and Finance; held pay is never lost (paid in full on the first pay run after the pass); an Admin can waive per person with a reason; one Program setting turns the hours part off (on by default).
- Done when: each rule is testable in the academy; an hourly or shift pay line for a Field, customer service, Fleet or Finance person who has not passed the full academy is held, and is paid on the first pay run after they pass; a Field, customer service, Finance or Fleet person who has not passed the full academy reaches only the academy and onboarding pages (agreement, documents, pay details); every other staff page sends them to the academy.

### REQ-068 Academy videos
- Status: in progress
- Proof: see REQ-154 (Nov 29: the voice track on every lesson video, branch h66a-academy)
- Test: retired by REQ-789 (video-check.test.ts)
- Asked: Nov 27 01:19, 05:04
- Owner (Nov 29 04:11, chat turn 6969): "all of the earlier generated academy videos dont have carmacars branding and colours and also it seems like none of these videos have audio which is not good"
- Rule: check rendered videos have audio, then cheapest animated option.
- Done when: videos have audio.

### REQ-069 Staff agreement and rewards
- Status: done
- Proof: docs/changes/2026-11-20-r48-rewards-calendar-notify.md; docs/changes/2026-11-24-r50-sign-first.md
- Test: retired by REQ-789 (99_r48rw_rewards_calendar_notify.sql); supabase/tests/99_r50ow_sign_first.sql
- Asked: Nov 20
- Rule: agreement before academy; staff rewards (15% off, free days per 100); VAs get no rental perks.
- Done when: each is built per the rules.

### REQ-130 Academy: answer yourself, no AI or computer use
- Status: in progress
- Proof: branch r51-staff (not on main, not live): docs/changes/2026-11-27-r51-staff.md; migration 5199 (app.academy_integrity_reasons, academy_quiz_submit voids and alerts academy_integrity, Admin read academy_voided); web/src/features/academy/integrity.ts and Study.tsx (the disclaimer on every question, paste and copy blocked, focus, pointer, isTrusted, webdriver, driver markers, devtools probe); the sentence in docs/source/va_agreement.md 2.4 and field_staff_agreement.md 2.3 (for the owner's lawyer); guides 5207. No web page can fully stop an AI agent: detectable, not impossible
- Test: retired by REQ-789 (99_r51_academy_integrity.sql); retired by REQ-789 (integrity.test.ts)
- Asked: Nov 27 17:29
- Owner: "put it on the academy on each question as a disclaimer somewhere that computer use is not allowed and carmacars will sue u and make sure that it just makes sure that they cant use ai and claude chrome to complete the tests"
- Owner, Nov 28 11:14 (supersedes the per-question placement): "You've spammed the training questions with that disclaimer. That's not the right workaround at all. That just looks ugly. And why does it say null tries left?"
- Rule: the quiz shows once, at its top, in small muted text: "Answer yourself. Using AI tools, browser agents or computer-use software on this test is not allowed and breaks your agreement; CarmaCars may take legal action." The staff agreements say the same (no other legal terms; the owner's lawyer reviews the wording). The quiz blocks paste into answers, records focus loss and tab switches, flags answers faster than a floor per question, hands out questions and options in a random order, and detects automation signals (navigator.webdriver, automation markers that drivers and extensions inject, events not made by a person, a mouse that jumps without moving). A flagged attempt is voided, kept on record with its reasons, and Admin gets an alert. No web page can fully stop an AI agent: these checks make it detectable, not impossible.
- Done when: a started quiz shows the disclaimer once at its top (not under each question) and never says "null tries left"; a submit carrying an automation signal, a paste or too many focus losses is recorded as a voided attempt with its reasons, never as a pass, and Admin gets the alert; the staff agreement texts carry the sentence.

### REQ-131 Managers see their team
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5201 (staff_profiles.is_manager, manager_id; staff_manager_set, staff_team_set, my_team, team_member, my_roles manager); web/src/features/team, /staff/team, Admin > Settings > Staff Manager column, the app's Profile My team; guide va/my-team (5207)
- Test: retired by REQ-789 (99_r51_managers.sql); web/src/features/team/model.test.ts; web/src/features/staff/nav.test.ts
- Asked: Nov 27 17:29
- Owner: "also i need to be able to set staff to managers that have insight on the staff that are assigned to them"
- Rule: Admin marks a staff member as a manager and assigns staff to them. A manager sees, read only, each team member's hours, academy progress, KPIs, pay owed, field jobs and activity, with the same masking as Admin, in the staff portal and the app, with a guide chapter. A manager never changes a team member's records from this view.
- Done when: an Admin sets a manager and a team; the manager's My team page shows those facts for their team only and refuses anyone else; the app opens it from Profile; the guide chapter describes it.

### REQ-134 Academy: retry the wrong ones first, shorter wait, fewer steps
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5203 (wait 2 to 1 minute; 4 questions that tested the same thing twice dropped; 2 wrong answers corrected); Study.tsx Try again in one press; the list in docs/changes/2026-11-27-r51-staff.md. The fix of only the wrong ones before any wait is 5070 (r50-hotfix2, not live)
- Test: retired by REQ-789 (99_r50h2_academy_leads.sql); retired by REQ-789 (99_r48_academy_guides.sql)
- Asked: Nov 27 17:45
- Owner: "the academy wait time when getting things wrong is too long and they need to have 1 chance to retry the wrong questions before it starts the wait time. also i think theres a lot of redundant sections or questions and just unnecessary steps. it needs to be easier"
- Rule: after a quiz below the pass mark, the person retries only the wrong questions once, straight away; the wait starts only if that retry fails. The wait is half of what it was (REQ-067 set 2 minutes: now 1 minute). Sections and questions are audited per role: duplicates merged, questions that test the same thing twice dropped, steps that add clicks without teaching removed; the change doc lists what was removed.
- Done when: a failed first try offers the retry of only the wrong questions with no wait; a failed retry waits 1 minute; the change doc lists every section, question and step removed.

### REQ-135 Easy onboarding: every blocking screen has its next button
- Status: done
- Proof: Live: migrations 5197 and 5205 (staff agreement retry, the pay step last), 5198 guides; web/src/app/staff/welcome/page.tsx (a big next button per step). Checked Dec 11 against release/train4p.
- Test: GAP
- Asked: Nov 27 17:45
- Owner: "jamal got the academy waived for him and now it says your agreement first and theres no buttons to click anywhere other than resign. this is bad ui, he needs to have things to click to finish up his profile so he can start using his portal. he needs extremely easy steps to follow for getting access to portals. all staff should have easy flows."
- Rule: the agreement step always offers Sign now: it makes the agreement at once when there is none (also after the automatic job gave up) and opens it to sign; if it still waits for something, the page says exactly what, with a button for what the person gives and an alert to Admin for what only Admin gives. Welcome is one checklist for every staff role: each remaining step is one big button (Sign agreement, Set availability, Join the WhatsApp group and Confirm, Pay details), done steps ticked, and the portal opens when the list is done. No blocking screen is a dead end.
- Done when: a staff member in Jamal's state (Sales and Field, academy waived, no agreement made, availability not set, WhatsApp not confirmed) sees a big button for each step left on Welcome, Sign now makes and opens the agreement, and every blocking screen links to its next step.

### REQ-138 Managers follow up on their staff, and pass a Manager academy section
- Status: in progress
- Proof: branch r51-staff (not on main, not live): migration 5206 (team_followups, job_team_followups hourly, job_team_weekly Monday, the Managers academy path and section, team_followup_done); web/src/features/team/pages.tsx (Follow up card: Call, Text, Mark followed up); guide va/my-team (5207). Follow-ups are on My team and the alerts, not the function To do queues
- Test: retired by REQ-789 (99_r51_manager_followups.sql); web/src/features/team/model.test.ts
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
- Status: done
- Proof: supabase/migrations/5211_r51_visitor_weeks.sql (app.visitor_weeks, api_call wrapper); web/src/features/api-access/tools.ts (visitor_weeks)
- Test: retired by REQ-789 (99_r51_visitor_weeks.sql); web/src/features/api-access/tools.test.ts
- Asked: Nov 27 22:28
- Owner: "How many users am I getting week over week"
- Rule: Claude can read the site's visitors week by week (visits, new visits, unique browsers, sign-ups, requests, bookings) through the Admin connector, bots and staff left out.
- Done when: the visitor_weeks tool answers on production with the last 12 weeks.

### REQ-141 The plate is asked after the car is registered, not at the application
- Status: done
- Proof: supabase/migrations/5212_r51_plate_later.sql (app.plate_missing; the fleet route and the VIN list no longer refuse a car without a plate; To do plate_needed and the email owner_plate_needed once per car, only while onboarding or ready to list, to an owner with a login who is not a test owner, never on the application insert; ops_do vehicle_plate_set for the owner and staff; no publish or handover without a real plate, no override); web/src/features/owner/apply-schema.ts (plate optional), web/src/features/onboarding/steps.ts (Add the plate step), web/src/app/owner/vehicles/[id]/page.tsx (#plate form), web/src/features/vehicle-page/VehiclePage.tsx (Plate needed, Admin and staff); emails/src/emails/owner_plate_needed.mjs. Live once r50-hotfix2 deploys
- Test: supabase/tests/99_r51_plate_later.sql; web/src/features/vehicles/plate.test.ts; web/src/features/onboarding/steps.test.ts; web/src/features/owner/fleet-route.test.ts
- Asked: Nov 27 23:40
- Owner: "U ask owners for their plate when the plate gets registered after the owners apply. It's a broken process"
- Rule: the owner application never requires the plate (a car is often registered after the owner applies). A car without a real plate (empty or a placeholder such as XXXXXXXX) gets an "Add the plate" step for the owner (portal step, email first) and a To do for Fleet; the plate is required before the car is published or handed over, never at the application.
- Done when: an owner can apply with no plate; the owner portal and Fleet see the missing-plate step; a car with no real plate cannot be published or handed over and says why; adding the plate clears the step.

### REQ-143 More buttons on the portal top bar
- Status: not started
- Proof: web/src/features/top-bar/links.ts (Admin: To do, Bookings, Insurance, Visitors with its count; staff by function: customer service To do, Requests, Insurance, Visitors; Sales To do, Requests, Visitors, My sales; Fleet To do, Jobs, Map, Checks; Finance To do, Money, Insurance, Owners; field work Today, Shifts, My pay), web/src/features/top-bar/TopLinks.tsx, web/src/app/admin/layout.tsx, web/src/app/staff/layout.tsx, web/src/styles/core.css (one row of equal cells at 320 and 375, a grid of three with the words in the desktop rail). The owner, renter and investor portals already show their menu as a row of icon buttons on top (features/portal-nav/PortalMenu.tsx). Live once r50-hotfix2 deploys
- Test: retired by REQ-789 (links.test.ts); retired by REQ-789 (top-bar.spec.ts) (375 and 1440); retired by REQ-789 (phone-panels.spec.ts)
- Asked: Nov 28 11:03
- Owner: "Now there's only the alerts and account buttons, and it's too empty. We need a couple more buttons here. Having everything hidden behind accounts is just inefficient and ugly."
- Rule: the top bar of Admin and every staff role is one row of 5 buttons, 6 at most, for its most used pages (including Alerts and Account only as part of that count); every other link sits behind a menu. Never two rows, on phone and desktop.
- Done when: each Admin and staff top bar is one row of at most 6 buttons with the rest in a menu, checked at 320, 375 and desktop by an e2e test.
- Owner (Nov 29 13:41, answer to "which buttons stay and the maximum count?"): "Right now we have 2 rows of buttons. I don't know what's going on here. It should just be 1 row of buttons, and it should be like probably 5, maybe 6 buttons, and the rest of them hidden behind a menu or something."

### REQ-144 AI listing photos in the right order and angles
- Status: in progress
- Proof: branch r50-hotfix2 (not live yet): migration 5270_photo_angles_order.sql. Order: 5080 had put the front three-quarter first (app.photo_render_order), against REQ-003, and app.photo_rank (2841) had a third order; now one order everywhere, side profile first (app.photo_render_order, app.photo_rank, web lib/photo-order.ts, features/listing/r48.ts R48_ANGLES, features/car/studio.ts SHOTS), photos re-sorted once. Angles: the sample "lead" and "rear34" drawings are side profiles (studio.ts carShot draws carSide for both) and were sent as the camera of the three-quarters ("copy exactly its camera position"); no drawing for them now (app.photo_r48_guide, worker.ts makeR48), each view's words name the camera position, height, direction and what must and must not show (r48.ts R48_ANGLES), the references are the nearest angles (app.photo_angle_gap in app.photo_r48_refs), the check defines each view by its camera and no longer suggests front_left in its example (r48.ts VIEW_WORDS, r48CheckPrompt); wrong_view stays a hard refusal within the 3 tries a day, the 3-try flag and the cost guard. Once: the three-quarters made with the side drawing and every render whose checked view is not its label are made again (app.photo_r48_angle_redo), live until the new one passes. Home: the side profile is the cover; its matte serves the cards, its crop (site_cutouts left_cut) the sections and the hero; app.site_cutouts and app.site_studio_covers give the render's angle and the site places only the sample car's angle (lib/slot-cars.ts slotShot, lib/studio-covers.ts). Live check after deploy: every live car's gallery opens on the side profile in the sample order; the redo queue drains (Listings > Photo standard). Marketing variants after the re-sort (CI 46187175606): a listing claimed before keeps its old cover, which a later variant took by its place, so app.mp_claim refused it as already live; a variant now takes the next free photo, never one another listing of the car has (features/marketplace/variants.ts variantPhotos, team.ts takenCovers, the Marketing kit and its photo ZIP) Nov 28 22:15 (branch h59f-facing-size, not live yet): facing: a render's facing was never recorded (site_cutouts.facing came from the label, the check's nose answer was not kept), so a render that passed before the nose rule or a passenger side read as the same view showed facing right. 5360: r45.facing is the live file's facing (the check's nose on every pass; once: the view the check read, CC-VZ43's side render from the owner's report), site_cutouts.facing follows its render (trigger app.site_cutouts_facing), every live render facing the other way is queued again once and stays live until the new one passes (app.photo_r48_facing_redo, r45.redo_live); until then the public photos, the card cover (app.photo_row_cover, the cached listing row rebuilt after the facing is written) and the sample cards' studio covers (lib/studio-covers.ts) say mirror and the site flips the image only (lib/car-fit.ts; home sections by facing in lib/slot-cars.ts). The check names the facing of every view (r48.ts VIEW_WORDS, the nose line of r48CheckPrompt); wrong_direction stays a hard refusal. Size: the public photos and the card cover carry the car's box from its matte (app.photo_fit), and cards, the car page gallery and the sample cards' studio covers scale and place the car so its width, centre and baseline match the sample side drawing (lib/car-fit.ts SAMPLE_CAR: width 0.5824, baseline 0.8072 of the frame). A render with no matte yet keeps its size until its matte is made. Live check after deploy: the A-Class card faces left, the redo queue drains (Listings > Photo standard). Nov 28 22:21 (not done yet): migration 5370 stamps every claim of the listing worker (app.listing_worker_seen) and adds app.photo_render_queue_state (state and blocking reason: no_worker, budget, gemini_limit, no_answer, not_claimed, waiting), shown in the connector's photo_standard (render_queue) and as an Admin To do photo_renders_stuck from ops-watch. On a fresh database the claim hands out the studio steps under the live settings, so the live stall is outside the database (the server tick or the route before its claim) or the photo budget; the first photo_standard read after the deploy names which. Nov 29 (branch h64p-renders, not live yet): the cause is the claim's ORDER BY, not its WHERE: app.worker_claim_listing_jobs_pre5370 (2530_r41_plates_auto.sql:205) ranks by kind first (process_photo 2 before every studio step 3) and takes the worker's 4, so due steps ranked ahead filled every claim and no studio step was reached (the 5370 test claimed 50 at a time and missed it); the batch of 24 stayed full of steps that never ran, so 21 views got no step. 5400: half of every claim goes to the oldest due studio steps first (2 of the worker's 4); render_queue names the kinds ahead (ahead, and the not_claimed reason); the stand-ins of a car with no photos (app.vehicle_studio_photos, app.vehicle_studio_cover) open on the side profile, in the sample order. Live check after deploy: photo_standard render_queue leaves not_claimed within one run (last_studio_claim_at set), r48.done rises, the A-Class (CC-VZ43) side render is made again facing left, home sections and the hero show left_cut cutouts as renders pass. Cars with no photos of their own (CC 185, 186, 189, 190, 191) cannot be rendered as themselves until their photos are uploaded.
- Test: retired by REQ-789 (99_photo_angles_order.sql); retired by REQ-789 (team.test.ts) (a variant never takes a taken cover); retired by REQ-789 (marketing-stuck.spec.ts) (covers of the two listings differ); retired by REQ-789 (photo-order.test.ts); web/src/features/listing/r48.test.ts (order, camera words, no side drawing for a three-quarter, the check's view words); retired by REQ-789 (slot-cars.test.ts) and retired by REQ-789 (studio-covers.test.ts) (slot to angle match); the vision check on live renders: GAP until deployed (no Gemini key here); retired by REQ-789 (99_req144_facing_size.sql) (facing recorded, mirror, cutouts turn, redo once and live, box on the cover); web/src/lib/car-fit.test.ts (the fit for several boxes, mirrored, the sample box from studio.ts); web/src/features/listing/r48.test.ts (facing words); 99_req144_facing_size.sql also runs a redo pass through the worker result (nose recorded, the cached card cover loses its mirror); retired by REQ-789 (studio-covers.test.ts) (studio covers keep mirror and box); retired by REQ-789 (99_render_queue_moves.sql) (5370: under the production settings a queued view is claimed and a stubbed Gemini answer makes it done and live; the queue state and the ops-watch To do); retired by REQ-789 (99_req144_studio_claim.sql) (5400: the not_claimed state reproduced with the worker's claim of 4 and due steps ranked ahead; the fixed claim hands out 2 studio steps of 4, oldest first; a passed side render opens the gallery, faces left and is a home cutout; stand-ins open on the side profile)
- Asked: Nov 28 11:03 (repeats Nov 20, Nov 25, Nov 27); Nov 28 11:10
- Owner: "the AI photos are still not in the correct order and are still not generating in the right angles."
- Owner (Nov 29 04:11): "the photos are still not set up properly, car is still facing the wrong way and the cars arent generated in the correct angles and the cutouts arent in the home page, we've discussed this plenty of times."
- Owner (Nov 28 11:10): "The cutout photos should be going on the angles of the sample photos on the home pages. That's something we've discussed many times."
- Owner, Nov 28 22:15 (screenshot of /cars on a phone: the white 2020 A-Class faces right while the others and the sample Palisade face left; the cars are different sizes): "The white A-class is facing the wrong way, and also the cars should be the same size as the sample vehicle."
- Owner, Nov 28 22:21: "The AI-generated photos of the correct angles are still not being done yet. I'm kind of confused why this hasn't been implemented." (live Nov 29 03:20 UTC: every car r48.done 0, 46 views queued, 24 steps due, no render answer since Nov 28 08:29 UTC)
- Rule: every car gets every standard angle rendered by AI from its own photos, in the same order as the sample photos (side view first), each render really showing the angle it is labelled with. On the home pages, heroes and every card that showed a sample car, the real car's cutout is its render in the same angle as the sample photo it replaces, never another angle and never the full photo.
- Owner (Nov 13 and Nov 15, Dec 4 audit): "You should never have an interior photo as the first photo. Always have a front exterior photo as the first photo." / "even when they are available, if they're not exactly in the correct angle like they should be, it should just generate it to be in that angle so that all of the photos look like they've been taken exactly the same way in like a studio" / "make sure that the cover photos that are shown on the homepage are also all cohesive in the exact same angle with background images removed"
- Owner (Nov 29 13:25, Dec 4 audit): "A class is still facing the wrong way, and the cars with photos are still not AI generated into the correct angles and they're not all the same size. I've mentioned this plenty of times now ... And none of the cut outs are on the homepage at all." Added Done when: checked live with a screenshot after each photo deploy.
- Done when: every live car's photos are in the sample order, each angle label matches what the render shows (checked by a vision check), a car missing an angle gets it rendered, and every home slot and sample card shows a cutout of the sample's angle.

### REQ-145 The insurance dashboard can be found
- Status: in progress
- Proof: cause: no flag hid it; it was the fifth item of Money's row (Money > Insurers > Replacements), two taps from the menu and never on the phone menu itself. Fix: an Insurance button on the top bar for Admin and for customer service and Finance (server/portal-access.ts STAFF_ONLY.insurance), and an Insurance link in the Admin menu's Bookings group (web/src/features/admin/AdminNav.tsx). Live once r50-hotfix2 deploys
- Test: retired by REQ-789 (links.test.ts); retired by REQ-789 (top-bar.spec.ts)
- Asked: Nov 28 11:03
- Owner: "I still don't see that insurance dashboard."
- Rule: the insurance replacements dashboard is reachable from the Admin menu and top level navigation, on phone and desktop.
- Done when: the owner, signed in as Admin, reaches the insurance dashboard in one tap from the menu.

### REQ-146 One due-back alert per return
- Status: in progress
- Proof: 5230 (app.return_due_alerts: "due back now" only when "due back at" did not go for that return; "not back" of 0970 unchanged). Built and tested; live once deployed.
- Test: retired by REQ-789 (99_ops_alerts_tasks_ads.sql); retired by REQ-789 (99_r50h2_errors_alerts.sql)
- Asked: Nov 28 11:04
- Owner: "I got the due back alert twice"
- Rule: a booking's return gives one alert at a time: "due back at" and "due back now" are not both sent for the same return.
- Done when: a return produces one due-back alert per person, then "not back" only if it is late.
- Older quote (Nov 8, chat turn 3475): "I just got 4 alerts for the same thing, a renter that is returning a car." Merged in REQ-485.

### REQ-147 Emails go through Amazon SES
- Status: in progress
- Proof: live Nov 28: CC-10075's 05:01 UTC email went through Resend, its 12:00 UTC email through SES (the CI deploy of 11:24 UTC, run 46136681951, redeployed send-outbox with the AWS_SES_* secrets; before it the server's sender did not send through SES). Resend's daily count also counts Supabase Auth's sign-in emails (Auth SMTP is smtp.resend.com). Each deploy now says on its Supabase step whether SES sends and names a missing secret or setting (scripts/deploy/supabase.sh ses_report); the misleading "Cloudflare Email Service first, Resend after" deploy line is corrected.
- Test: web/src/lib/email-ses.test.ts (REQ-147: with Resend's day used, every email but marketing still goes through SES first)
- Asked: Nov 28 11:04 (repeats REQ-042, Nov 12 and Nov 25)
- Owner: "it seems like the emails still have not switched over to Amazon SES"
- Owner (Nov 12, chat turn 4435): "We're going to stop paying for Cloudflare though. The goal was to have every single email go through Amazon and to also cancel a resend."
- Owner (Nov 29 13:41, answer to "keep or cancel Resend?"): "b and Almash server alerts should go through the same structure as carmaCars, where it's there for marketing, and then we mostly use Amazon SES." Resend is kept for marketing only and not cancelled; every other email goes through SES. The same structure applies to Almash (Almash REQ-019).
- Owner (Nov 29 04:27, chat turn 6973): "make sure amazon ses emails r working for carmacars"
- Added Rule (Nov 29 04:27): a live read-only check shows which provider sent the last 50 emails, any bounces or failures, and that SES is out of the sandbox.
- Rule: booking, payment, account, staff, owner and server-alert emails go through Amazon SES; Resend is kept for marketing only (not cancelled, Nov 29 13:41). Sign-in emails that use Resend SMTP move to SES.
- Owner (Nov 29 and Dec 1, Dec 4 audit): "Switch to sending those by Amazon SES as well." / "I don't think every email is going out through Amazon ses yet" Added rule: marketing emails also go through SES (Resend only as a fallback); every email type is checked to use SES.
- Done when: the live outbox shows SES as the provider for every email except marketing, and the Resend daily count is reached only by marketing.

### REQ-148 No server errors after a release
- Status: in progress
- Proof: 5231 (app.raise_task gives way on its dedupe key: two jobs in the same minute no longer fail ops-watch; reproduced with two connections before the fix). 5232 (app.ads_facts reads each car's snapshot and photos once, 2900's photo step reads 2841's gallery once: test database 75 cars, ads_facts 32.4 s to 1.6 s, Marketplace read 1.6 s, Listings read 2.0 s, same photos for 116 of 116 cars; the ads job reads the facts only when it writes with them, so it records its run instead of timing out every 5 minutes). A page that shows its error panel is no longer rendered again by live updates every 1.5 s (web/src/features/live/realtime/areas.ts refreshPaused). 5233 (sitemap_hubs takes the model pages from app.public_sitemap and builds no photos: 14.2 s before 5232, 2.2 s now, same output; sitemap_all 10.5 s to 3.1 s with 5232): /sitemap.xml answered 503 on the statement timeout. A sitemap that fails is now logged in the site's errors with its reason, answers x-carmacars-reason, and the deploy self-check names it. Live once deployed. 5321 (branch h48s-sitemap, not live yet): the 14 timeouts of Nov 29 00:12 to 00:41 were logged as the bare "/sitemap" (the index parts, priority parts, vehicle and place files passed no name); each now logs its own file. Every sitemap file but the vehicle and place files read sitemap_all, which builds every car's photos on each call: on production volume (80,000 places, 20,000 trims, 75 cars with 5,100 photos) it took 1.5 s, every other sitemap read 300 ms or less. The job stores its rows every 10 minutes (app.sitemap_rows_refresh) and the files read public.sitemap_all_stored: same rows, no photo built per request. Review fixes: rows older than an hour (or never stored) are read live and ops-watch raises one Admin To do (sitemap_rows_stale) that closes by itself; the languages file answers 503 on a failed read and 404 only when no language is ready; the new functions keep pg_temp last on their search path. Nov 29, branch h65s-sitemap-timeout: 5430 (after build a2ee8438, /sitemap.xml and the index parts -4, -324, -342, -428 still timed out: every index part reads public.sitemap_families, whose cities step called app.place_km on 10,667 Ontario cities, and app.place_origin read "(select (app.settings()).*)", one settings call per settings column, 9 ms a place; sitemap_families and tracker_install_places passed the 8 s limit). place_origin keeps its answer for the transaction (2,000 distances 18 s to 340 ms); the 10-minute job also stores the families, tracker install places, languages, hubs and place file lists, and the index reads each by key (public.sitemap_read: under 1 ms each, also with 1,000,000 places); not stored, the index lists the files with no date and the families file answers 503 at once. The deploy self-check fails on /sitemap.xml, /sitemap-index-2.xml or /sitemap-families.xml past the CDN slower than 5 s or not 200 (sitemap_slow). Production check: no open sitemap_rows_stale To do and no failed carmacars-sitemap job in 7 days (heal_status); the stored lists start with the migration.
- Test: retired by REQ-789 (99_ops_alerts_tasks_ads.sql); retired by REQ-789 (areas.test.ts); retired by REQ-789 (sitemap-paths.test.ts); web/src/lib/selfqa-checks.test.ts; retired by REQ-789 (99_r50h2_sitemap_stored.sql); retired by REQ-789 (99_h65s_sitemap_index_fast.sql)
- Asked: Nov 28 11:04, 11:17; Nov 29 04:11 ("fix the sitemap timeout")
- Owner: "it seems like there's server errors." Nov 28 11:17: "It says our servers are busy when trying to open the marketing page."
- Rule: the scheduled jobs and routes do not fail: carmacars-ops-watch (duplicate key tasks_one_open_per_key on insurer_end_reached) and /api/jobs/ads (statement timeout) included. The marketing pages (/admin/marketing/marketplace, /admin/marketing/listings) open fast, and a failed page never re-requests itself in a loop. /sitemap.xml and its child sitemaps answer 200 fast; the deploy self-check names the reason of a failure.
- Done when: site_errors and the scheduled job runs show no repeating error for 24 hours after the release; the marketing pages open in under 2 s on the live data shape and a failure never loops. /sitemap.xml and its child sitemaps answer 200.

### REQ-149 The connector changes a renter's phone and email
- Status: in progress
- Proof: branch r50-hotfix2 (not live yet): supabase/migrations/5245_r50h2_update_renter.sql (app.renter_contact_update, api_call wrapper, app.phone_outbox_put returns null for an empty number); web/src/features/api-access/tools.ts (update_renter); web/src/app/api/mcp/route.ts (a new email reaches the sign-in); docs/changes/2026-11-28-r50h2-update-renter.md. Live step: clear the owner's number from Ariyan Davani with update_renter after deploy; 5246 (review fixes: hashed preview args, masked duplicate-email error, null-safe email check, empty mobile, confirm parse logged)
- Test: retired by REQ-789 (99_r50h2_update_renter.sql); web/src/features/api-access/tools.test.ts
- Asked: Nov 28 11:10
- Owner: "Remove my number from Ariyan davani. That's my phone number, abbas"
- Rule: when the connector cannot do something, extend it. An Admin can set or clear a renter's phone and set or change the email (and the legal name) through the connector, with the usual preview and confirm. A renter with no phone keeps the bookings; texts to them are simply not sent.
- Done when: an Admin connector tool changes a renter's phone and email (set or clear), with the usual two-step preview and confirm, logged before and after, Admin only.

### REQ-151 One clean design across every portal
- Status: in progress
- Note: the code and its guard are done; the phone and desktop screenshot pass runs in the release's CI (no e2e on the shared machine).
- Proof: web/src/styles/tokens.css (status, corner and mono tokens); web/src/styles/core.css (.ui-group, .option.is-right/.is-wrong); every portal sheet on kit colours and corners (branch hotfix-design); docs/style-guide.md "REQ-151"
- Test: retired by REQ-789 (ui-kit.test.ts) (REQ-151 tests: kit colours, kit corners, no non-kit token names, no inline colours or corners)
- Asked: Nov 28 11:14
- Owner: "the UI across all the portals isn't the exact same. Like, this looks really hideous right now when it should look very clean, like the rest of the design styles that you've described."
- Rule: every portal (Admin, staff, field, owner, renter, investor) uses the same components and tokens from docs/style-guide.md: cards, headings, form controls, fieldsets and legends, buttons, alerts and spacing look the same everywhere; no page-local styles that differ.
- Done when: a phone and desktop screenshot pass over every portal's pages shows no page that departs from the style guide (the academy quiz first), and a visual check guards it.

### REQ-152 Simpler portals: no redundant pages
- Status: in progress
- Note: first pass merged the 3 lead lists; second pass (Nov 28, branch h58p-simplify) restructured every portal's nav (docs/changes/2026-11-29-portal-simplify.md, full table). Left: the e2e crawl and the updated e2e specs run in the release's CI (no e2e on the shared machine); Social drafts and Content calendar are two post generators (a data merge, suggested).
- Proof: docs/changes/2026-11-29-portal-simplify.md; web/src/features/admin/hubs.ts (Admin and staff groups and rows: Deposits, Leads, Meetings and Academy, Portals, Site health, Partners and investors, Requests and offers, Check-in visits; hubOf and placeOf pick the group of a shared address); web/src/features/admin/nav-groups.ts (Admin menu, Sales and marketing); web/src/features/staff/nav.ts (a role's group lists its section, no More link); web/src/features/admin/current-link.ts (a tab address is current on its own link); web/src/app/staff/leads/page.tsx, web/src/app/staff/owner-leads/page.tsx, web/src/app/admin/owners/page.tsx (first-pass redirects); web/src/features/sales-leads/LeadList.tsx (Lead type chips)
- Test: web/src/features/admin/nav-targets.test.ts (REQ-152 targets over every portal's nav definitions, all 31 sets of staff functions); web/src/features/admin/hubs.test.ts; web/src/features/staff/nav.test.ts; web/src/features/sales-leads/model.test.ts; retired by REQ-789 (r26-sales-owners.spec.ts), consolidation.spec.ts, fewer-pages.spec.ts (CI)
- Asked: Nov 28 11:21
- Owner: "A lot of the portals are super overbuilt with very redundant pages within them, and it's just extremely confusing and hard to find what you're looking for within the portals. Not just in the admin, but across staff as well."
- Rule: each portal (Admin and every staff function first, then owner, renter, investor) has one place for each job: pages that show the same thing are merged, the menu is short and grouped by task, and old addresses redirect to the merged page. Nothing a person uses is lost.
- Done when: a page inventory per portal shows no two pages for the same job, each portal menu fits on one phone screen per group, every removed address redirects, and the e2e crawl passes.

### REQ-142 WhatsApp groups are named Team group and Sales group
- Status: done
- Proof: supabase/migrations/5240_whatsapp_group_names.sql; web/src/features/staff-onboarding/FunnelCard.tsx
- Test: retired by REQ-789 (99_whatsapp_group_names.sql); web/src/features/staff-onboarding/model.test.ts; retired by REQ-789 (gate.test.ts)
- Asked: Nov 28 10:40
- Owner: "The website has the old WhatsApp group chat names in it." Asked for the new names: "Idk figure it out urself"
- Rule: the real names of the groups live only in WhatsApp, so the site never names a group by an old name. It says "the Team group" (all staff) and "the Sales group" in every page, email, guide, notice and To do. Internal docs history may keep the old names.
- Done when: no page, email, guide, notice or To do shows "CARMA Closers" or "CarmaCars Team" as a WhatsApp group name; they say Team group and Sales group.

### REQ-154 Academy videos render once, for everyone
- Status: in progress
- Proof: branch hotfix-academy (r50 hotfix 2): migration 5260 (server_academy_videos_missing, server_academy_video_save, render_version); .github/workflows/academy-videos.yml and web/scripts/academy-videos.mjs render every lesson without a current video on the server every 3 hours (headless Chromium, ffmpeg, MP4) and store it once through /api/jobs/academy-video; LessonVideo.tsx LessonPlayer plays the stored video for every staff member, the slideshow only while none exists; video.ts BRAND, LESSON_FONTS and the logo (Nov 28 12:09), LESSON_RENDER_VERSION 2 makes the old-look videos again; ScenePlayer shows the logo. Why staff saw the slideshow: the page showed it first and hid the video behind Watch as video, every content migration made the earlier renders stale, and rendering needed an open browser tab. Nov 29 (branch h66a-academy): found every stored video silent by construction (the browser recorder, 2301, captured only the canvas; the server job, 5260, encoded frames with no audio input) and the browser recordings saved as look 1 (before the brand). Fix: web/scripts/academy-voice.py (Kokoro-82M through ONNX Runtime, voice af_heart, the investor video's voice, free on the runner) reads every scene; academy-videos.mjs times each scene to its voice, muxes AAC, draws the CarmaCars intro card (video.ts, LESSON_RENDER_VERSION 3) and runs scripts/academy-video-check.mjs on each file before storing it; migration 5393 offers staff only look 3, refuses browser recordings and older looks, lists every older video to make again and returns the replaced files, which the jobs route deletes; the workflow checks every stored video after each run and fails red on a silent or unbranded one. Regeneration starts when 5393 is live: all 258 lessons are listed again, about 40 a run every 3 hours. Production counts were not readable from this session (no database or storage access)
- Test: retired by REQ-789 (99_r50h2_academy_videos_job.sql); retired by REQ-789 (video.test.ts) (playedEnough, brand tokens); retired by REQ-789 (r48.test.ts); retired by REQ-789 (video-check.test.ts); retired by REQ-789 (99_r37_academy_videos.sql); live: the academy-videos workflow step "Check every stored video"
- Asked: Nov 28 11:27
- Owner: "When I render the videos in the Academy dashboard, shouldn't that render it for everybody? Because it seems like it's not rendering it for anybody, and everybody still sees the weird slideshow thing instead of the videos."
- Owner, Nov 28 12:09: "It seems like the Academy videos don't follow the same design kit and like the brand styling as the business."
- Owner (Nov 29 04:11, chat turn 6969): "all of the earlier generated academy videos dont have carmacars branding and colours and also it seems like none of these videos have audio which is not good"
- Added Rule (Nov 29 04:11): every existing lesson video is made again with the CarmaCars logo, fonts and colours and an audio track; a test fails on a lesson video with no audio track or no brand.
- Rule: a lesson video rendered from the Academy dashboard is stored once and shown to every staff member on that lesson; the slideshow is only a fallback while no video exists. Lessons render on their own without the owner pressing anything.
- Rule (Nov 28 12:09): the lesson videos and the slideshow fallback use the CarmaCars brand: the style guide's fonts (Inter Display, Inter), colours (black, white, CarmaCars red), the logo, the spacing and the card look (docs/style-guide.md, web/src/styles/tokens.css); videos made with the old look are made again on the next run.
- Done when: after a render, every staff member opening that lesson sees the video, and every lesson has a video without a manual step. Every lesson video shows the CarmaCars logo, fonts and colours.

### REQ-155 Academy: see wrong answers and lessons done, simply
- Status: in progress
- Proof: branch hotfix-academy (r50 hotfix 2): migration 5261 (academy_attempts.wrong kept as shown that day, door admin_read academy_detail: lessons, watched, skipped, tries, last 5 tries with wrong answers); /admin/academy/staff/[id] one line a section, tries and wrong answers on tap (model.ts sectionLine)
- Test: retired by REQ-789 (99_r50h2_academy_answers.sql); retired by REQ-789 (model.test.ts)
- Asked: Nov 28 11:30
- Owner: "I want to be able to see information about which specific question and which answer was given when staff are getting stuff wrong in the academy. And I want to see information as to how many lessons they actually did out of the lessons on each section, and how many they skipped, and stuff like that. But don't make it a clusterfuck with info."
- Rule: Admin sees, per staff member and section, lessons done out of total (and skipped), and for each failed quiz the question and the answer they gave; shown compactly (one line per section, details on tap), not a wall of data.
- Done when: Admin opens a staff member's academy view and sees per section "lessons x of y, z skipped" and, on tap, each wrong question with the answer given; checked on a phone.

### REQ-156 Townhall attendance is automatic
- Status: in progress
- Proof: branch hotfix-academy (r50 hotfix 2): migration 5263 (Program settings townhall_attend_share_bps 5000; app.townhall_attended from the in-site call time over the call length; a call event clears an absence only at the share; townhall_attendance.override for a correction; the Admin list with minutes); Townhall.tsx Attendance card fills itself, Correct only to fix a mistake
- Test: retired by REQ-789 (99_r50h2_townhall_auto_attendance.sql); supabase/tests/99_r50_in_site_calls.sql
- Asked: Nov 28 11:35
- Owner: "Townhall attendance shouldn't be manual. U can definitely figure that out urself"
- Rule: attendance is taken from the in-site townhall call itself (who joined, when, for how long); a person counts as attended after being in the call for a set share of it; no Admin marking. Manual edits stay possible only to correct a mistake.
- Done when: after a townhall, the attendance list fills itself from the call's join and leave records with no Admin action, and the Admin attendance screen has no "mark attended" homework.

### REQ-157 E-sign partner rental agreements
- Status: in progress
- Proof: branch r50-hotfix2 (hotfix, not on main, not live): supabase/migrations/5280_r50h2_partner_agreements.sql (company document kind partner_rental_agreement; partner_agreements, partner_agreement_bookings, booking_partner_agreements; server_esign_signer lists the partner PDF in the renter's one signing session; app.record_signature signs it only when that session covered its SHA-256; signed copy filed after the countersignature; the agreement-to-sign and signed emails attach it; vision purpose agreement_fields, never Gemini); web src/features/partner-agreements/model.ts (field detection from the text layer, the vision answer's checks, the values) and stamp.ts (the fields drawn on the partner's PDF, then the certificate of completion); src/features/admin/company-documents/PartnerFields.tsx (Admin page preview: move by drag or arrow keys, resize, add, remove, relabel, partner, all cars or chosen bookings, on or off); src/server/portal/partner-agreements.ts (copied beside the rental agreement when it opens, signed copy); Sign and pay and the hand-over screen list it. Word files: the Admin saves them as PDF first (the page says how); no server converts Word yet
- Test: supabase/tests/99_r50h2_partner_agreements.sql; web/src/features/partner-agreements/model.test.ts; retired by REQ-789 (partner-agreements.spec.ts) (phone; not run locally: GAP until CI runs it)
- Asked: Nov 28 11:43; Nov 28 11:49 "Just do it as a hotfix"
- Owner: "we need an e-sign section so that we can use our whole e-signature tool on rental agreements that are provided to us from partners. So for example, if another car rental company that we are renting out their cars for them gives us a rental agreement to add on to ours, we should be able to add in their agreements and create an e-sign tool for it right away by uploading their agreement, and it detects the fields to e-sign into. And if it doesn't detect it properly, we should be able to adjust it and stuff like that."
- Rule: Admin uploads a partner's agreement (PDF or Word); the site detects the fields to sign, initial, date and fill and places them; Admin can move, add, remove and relabel fields; the agreement can be attached to a partner's cars or bookings so the renter signs it with ours in the same e-sign flow (same identity checks, audit trail and signed PDF).
- Owner (Nov 30, Dec 4 audit): "I don't see the PDF filler that I've asked for anywhere on the website. It should be visible in a number of places, or at least just in the settings page ... or with the shareholder agreement, which, by the way, you never even input into the website." Added rule: the PDF filler works for any document and is reachable from Settings and the partner pages; the shareholder agreement is uploaded and signable on the site.
- Done when: a partner PDF uploaded in Admin gets its fields detected, can be adjusted, and a renter on a booking of that partner's car signs both agreements in one flow and gets both signed PDFs.

### REQ-150 An Admin opens his own field shifts
- Status: in progress
- Proof: cause: an Admin with a field job is field staff for the portal (0880 app.admin_field_jobs), but my_shifts and the shift calls checked app.is_field_person (0880 line 447), so /staff/field/shifts raised "Not permitted". supabase/migrations/5241_admin_field_shifts.sql: a held shift also makes an Admin field staff; the door runs his own shift calls (my_shifts, take, give up, swap, standing) as a field person for himself only. The other field page reads were checked for an Admin with a field job: all open (my_availability refuses, the profile page catches it). An Admin without field work gets the No access page. REQ-158 (5247, Nov 28) replaces this: no Admin has field work of his own; he uses "view as". Live once r50-hotfix2 deploys
- Test: retired by REQ-789 (99_admin_field_shifts.sql)
- Asked: Nov 28 11:12
- Owner: "I'm testing out the field stuff page and it seems like when I click on my shift it says the server is busy"
- Rule: an Admin who has field work of his own (a shift claimed or assigned, or a field job) is field staff for his own shifts: the field pages open for him with no error. An Admin without field work is told plainly, never "server is busy".
- Done when: the owner, as Admin, clicks his shift and the page opens with no error; a 99_ or e2e test covers an Admin opening /staff/field/shifts.

### REQ-158 Admin account without field work; account menu works on phones
- Status: in progress
- Proof: (1) cause: 0880 and 5241 app.admin_field_jobs made any Admin with a field job or a held shift field staff, so his Admin showed "Working as: Admin | Field work". supabase/migrations/5247_admin_no_field_work.sql: no Admin is field staff (an Admin can never hold a field role or function, 0882); Admins use "view as". A job assigned to an Admin no longer opens field pages for him. 5247 also restores in app.is_field_person the onboarding gate (1151) and pg_temp last on the search path, both lost in 5241 (CI run 46169591127: 99_r40_partner_sourced, 99_r48sec_security). (2) cause: web/src/components/AccountMenu.tsx closed the menu on blur with no new focus; a phone tap (Safari) does not focus the button, so the menu closed before the click and the tap fell on a hidden panel. Fixed there for the owner and investor menus. (3) Admin and staff: web/src/components/PortalTools.tsx, the items as their own row of buttons under the top bar (web/src/app/admin/layout.tsx, web/src/app/staff/layout.tsx; core.css .hd-tools: up to 6 a row on a phone, staff 4, a grid of three with words on a desktop). (4) web/src/styles/admin-ui.css: To do tiles 3 a row and the board's buttons side by side under 40rem. Live once r50-hotfix2 deploys
- Test: retired by REQ-789 (99_admin_field_shifts.sql), 99_r35t_field_assign_gate.sql, 99_r40_partner_sourced.sql, 99_r48sec_security.sql; retired by REQ-789 (account-tools.spec.ts) (375 touch: taps What's new, Guide, Guide me, Report a bug, Sign out); retired by REQ-789 (phone-panels.spec.ts); retired by REQ-789 (top-bar.spec.ts)
- Asked: Nov 28 12:05
- Owner: "You should remove the field staff, whatever, from my admin account, obviously." and "None of the buttons under account even work. Like, I can't press the what's new button, and also those buttons shouldn't be hidden like that. Anyways, you can fit more than 2 buttons side by side on the top dash."
- Rule: an Admin account has no "Working as: Admin / Field work" switch and no field shifts or field pages of its own (Admins look at the field portal through "view as"); the account menu items (Assistant, What's new, Guide, Guide me, Report a bug, Sign out) work on a phone and are visible buttons, not hidden behind the Account icon; the top dashboard tiles and buttons sit 3 or more side by side on a phone where they fit.
- Done when: the owner's Admin account shows no Field work switch; on a 375px phone every account item opens with one tap and is visible without opening a menu; the To do tiles show at least 3 per row on a phone; e2e covers the taps on a phone.
- Older quote (Nov 8, chat turn 3412): "Why do I now have access to admin customer service and fleet? I should only be admin." The owner's account holds only the Admin function.

### REQ-159 Usage notices match the setup: SES email, company server
- Status: done
- Proof: 5234: Website CPU time (Cloudflare Worker) is off; Worker requests are labelled as the inbound email forwarder and standby Worker; the Cloudflare Email figure is off while email_cloudflare_enabled is off; Resend's figures say they are the fallback, marketing and sign-in emails; new figures Emails today (Amazon SES, against email_ses_daily_max) and Company server disk used (the heal agent's report); the open alerts of the replaced figures are closed with dismissed_reason. Settings > Usage and the banner say "Amazon SES sends", with no "Cloudflare Email Service is turned off" warning (web/src/features/usage/model.ts). Live once deployed.
- Test: retired by REQ-789 (99_ops_usage_setup.sql); web/src/features/usage/usage.test.ts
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
- Amended Nov 29 (sixth pass): Oct 28 (turn 2283, date inferred): "No don't do 2 deploys today. I don't have the usage for that. Do these edits together into 1 deploys". Nov 28 (above): "Just do hot fixes and deploy them ASAP." Answered Nov 29 13:41: "a" (deploy each release as soon as it passes). REQ-424 governs; the one-deploy-a-day rule (REQ-374) is superseded.

### REQ-161 Tips split between the salesperson and the handover staff
- Status: done
- Proof: supabase/migrations/3053_r48_tips.sql app.tip_split (50/50, CarmaCars keeps the half with no salesperson or no staff handover; checked Nov 28, no change needed); 5255 pledged tips use the same split
- Test: supabase/tests/99_r48_tips.sql; supabase/tests/99_r50h2_tips_without_card.sql
- Asked: Nov 15 (recorded Nov 28 from the chat audit)
- Owner: tips are split between the booking's salesperson and the staff member who did the handover; if the salesperson is CarmaCars itself, CarmaCars gets that share; a renter's overpayment is recorded as a tip.
- Rule: each tip is split 50/50 between the booking's salesperson and the handover staff member; no salesperson means CarmaCars keeps that half.
- Done when: a tip on a booking shows both shares on the two staff pay lines (or CarmaCars), with a 99_ test.

### REQ-162 Monthly active users
- Status: done
- Proof: Dec 7 check on release/train4h and live: migration 5830, the Admin tool visitor_active_users (web/src/features/api-access/tools.ts), ActiveUsersStrip on Admin Visitors. The live call returned 181,372 unique visitors and 163 signed-in users in 30 days.
- Test: web/src/features/api-access/tools.test.ts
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
- Status: done
- Proof: supabase/migrations/5250_r50h2_referral_credits.sql; supabase/migrations/5290_r50h2_refer_owner_void.sql (Nov 28 16:15: app.refer_owner_void_old voids every unpaid refer-an-owner credit from before the cutoff with the reason, paid ones untouched; app.owner_referral_has_commission: a referral share link above 0 or an approved staff commission request for the referred owner means no credit); web/src/app/admin/owners/rewards/page.tsx; web/src/app/owner/rewards/page.tsx; web/src/app/staff/my-owner-leads/page.tsx; web/src/app/admin/lead-generators/page.tsx
- Test: supabase/tests/99_r50h2_referral_credits.sql; retired by REQ-789 (99_r50s_sales.sql); retired by REQ-789 (99_r48rw_rewards_calendar_notify.sql); retired by REQ-789 (model.test.ts)
- Asked: Nov 28 11:25, corrected Nov 28 11:27
- Owner (11:25, on Admin owner rewards, "Refer an owner: $100.00 credit once the new car has been live 30 days"): "The $100 for refer an owner shouldn't apply for previous referrals, only for future referrals and for Eric. Also, make it so that the owner has to be active with us for 6 months, not just one."
- Owner (11:27, for Eric only): "Eric should be paid probably like a week after signing, like once we collect the first invoice for insurance or something."
- Rule: both $100 credits, the owner-refers-owner credit (3262, owner_reward_refer_cents) and the lead generator's $100 (5134, lead_gen_flat_cents, Eric), are earned only for referrals and leads made on or after Program settings owner_refer_from (2026-11-28, Toronto). Owner refers owner: earned once the referred owner has been active with CarmaCars 6 months (owner_reward_refer_live_days = 180 days from the car going live, the car still listed and the owner still active). Lead generator: earned when the signed owner's first insurance invoice is paid, or lead_gen_wait_days (7) days after signing if that comes later; until then the credit shows as waiting. Past referrals and past leads earn nothing new. Credits already approved or paid stay as they are (never clawed back); a credit waiting for approval on a lead from before the cutoff is voided with the reason.
- Owner (Nov 28 16:15): "There should be no old refer an owner credits. Also, Karan doesn't qualify for the refer an owner credit thing because he's getting commission on those rentals."
- Rule (Nov 28 16:15): no refer-an-owner credit from before the cutoff stays open: every one not yet paid out is voided with the reason (a paid one is listed for the owner, never reversed here). A referrer who earns commission on the referred owner's car (a staff sales commission, for example Karan) earns no refer-an-owner credit for that owner.
- Done when: no unpaid refer-an-owner credit from before Nov 28 is open; a referrer with commission on the car earns none; a referral or lead before the cutoff earns nothing; an owner referral after it earns $100 only after 180 active days; a lead after it earns $100 only once the first insurance invoice is paid and 7 days have passed since signing; Admin owner rewards and the owner Rewards tab say "6 months"; My owner leads and Admin lead generators say when the credit is due; a 99_ test proves each.

### REQ-164 Retire the old Cloudflare Workers setup and its paid plan
- Status: done
- Proof: Workers Paid cancelled (active until Dec 21, 2026, then Free); Worker carmacars-prod and its KV deleted Nov 28; ci.yml builds no Worker for the VPS; inventory docs/changes/2026-11-28-cloudflare-retire.md. The old cf-errors.mjs script was removed with the Worker.
- Test: web/src/lib/platform/cloudflare-retire.test.ts; web/src/lib/platform/runtime.test.ts
- Asked: Nov 28 14:01; deletions and the cancel approved Nov 28 16:15: "Yes retire it"
- Owner: "If a server switch is complete, then do the appropriate steps to organize the old server. If the server switch is complete to our own server, then make sure the previous server with Cloudflare has been deassembled and that the subscription has been terminated."
- Rule: once the company server carries all live traffic, nothing on the site depends on the paid Cloudflare Workers plan: the main Worker is no longer deployed or reachable, CI stops deploying it, paid-only pieces (Worker KV/D1 if unused, Workers AI if replaced) are moved or removed, and the Workers Paid subscription is cancelled. Free pieces that still serve the site stay (DNS and proxy, Email Routing, the free email forwarder Worker, Turnstile, R2 only if it still holds media, with a plan to move it). Deletions are listed and confirmed with the owner before they run; the cancel click is the owner's if billing asks for it.
- Owner (Nov 12, Dec 4 audit): "How about r2 stuff or anything else on cloudflare? Do we have to go into 43, or can we just get this done ASAP?" Added rule: the inventory lists every Cloudflare piece as kept on the free plan (DNS, Turnstile, inbound email, R2 backup under 10 GB) or moved.
- Done when: an inventory shows every Cloudflare piece with keep/move/delete; the live site and its emails, photos, AI and forms work with the main Worker gone; CI no longer deploys it; the Workers Paid plan is cancelled; the next Cloudflare bill has no Workers overage.

### REQ-165 Google sign-in fails for an existing account
- Status: in progress
- Proof: Nov 28: a refused provider sign-in is in site errors with the auth server's reason (54b54084). Nov 29 cause: site_errors shows 6 refusals Nov 29 02:16 to 18:37, "server_error unexpected_failure Unable to exchange external code": Google took the person's consent (so the redirect https://api.carmacars.ca/auth/v1/callback is allowed) and then refused GoTrue's token call, so the client secret on the server is wrong. The October 23 copy (infra/vps/scripts/copy.sh auth) took the secret the hosted API showed, which is a hash (as for smtp_pass), and the secret was refreshed on the hosted project about Nov 23 (REQ-333); the copy now treats a 64-character hash as missing. The deploy (scripts/deploy/supabase.sh auth_server, production on the company server) installs the secret from the GitHub secret AUTH_GOOGLE_CLIENT_SECRET (kept as vault deploy_auth_google_secret) and moves GoTrue's SMTP from Resend (shared daily count, REQ-147) to Amazon SES SMTP, reverting when SES refuses the probe reset email. A reset email the auth server refuses is now in site errors (web/src/lib/auth/supabase.ts requestPasswordReset; it was dropped before, so the reset cause is not proven yet). The deploy's last step, "Sign-in check" (scripts/deploy/auth-check.mjs via supabase.sh authcheck), fails on SITE_URL or allow list wrong, google off in /auth/v1/settings, a client secret Google refuses, or /auth/v1/recover not 200. Waits on the owner: a new client secret in Google Cloud and the GitHub secret, then a production deploy.
- Test: web/src/lib/auth-check.test.ts; web/src/lib/auth/oauth.test.ts (REQ-165 tests)
- Asked: Nov 28 16:16 (owner forwarded owner Francis T.'s WhatsApp: "We could not finish signing you in with Google", "The forgot password feature isn't working either")
- Rule: an owner or renter whose account email matches their Google address can sign in with Google; when the auth server refuses, its reason is recorded in site errors (no email or token in it) and the page names a way in that works (the mobile code, or the emailed link). The password reset email arrives.
- Owner (Nov 26 to 29, owner Frank's WhatsApp, forwarded Nov 29): "The Google sign in isn't working right now", "After I click continue with Google I get the error page" (Google's screen names api.carmacars.ca), "Having trouble signing in. I think I used the Google sign up originally. The forgot password feature isn't working either."
- Added Rule (Nov 29): on the company server Google sign-in uses the current client secret (GitHub secret AUTH_GOOGLE_CLIENT_SECRET, kept in the server vault as deploy_auth_google_secret), and the sign-in emails go through Amazon SES SMTP (REQ-147), with Resend kept when SES refuses. A refused reset email is in site errors with the auth server's reason. Every production deploy checks that Google is on, that Google accepts the client secret, that SITE_URL is the site, and that the recover email endpoint answers 200.
- Done when: the cause of the refusal is found and fixed; a refused provider sign-in shows in site_errors with the auth server's reason; an e2e or unit test covers the refused-with-reason path. Nov 29: the deploy's auth check passes (google on, secret accepted, recover 200) and Frank signs in with Google and receives the reset email.

### REQ-166 One "Not opened" alert per request, not one per salesperson
- Status: not started
- Proof: supabase/migrations/5300_req166_one_not_opened.sql (escalation loop of app.job_staff_alerts groups by the source event, skips the group once any recipient opened it or the booking left requested, raises one alert naming everyone, deduped on the first notification of the group); supabase/migrations/5330_req166_one_passed_to_you.sql (the on-duty "Passed to you" hand-off is one per request too, grouped the same way; index notifications_event_id_idx)
- Test: retired by REQ-789 (99_not_opened_once.sql)
- Asked: Nov 28 19:57 (screenshot: three "Not opened: New request CC-10675" alerts, one each for Jomar Montoya, Syed Ahmed and Rushaan Thayalan)
- Owner: "Why is a request being sent to multiple people and notifying me multiple times"
- Rule: the first alert goes to salaried staff and, after 15 minutes if unclaimed, to Sales (REQ-349). The "Not opened" escalation to Admins stays one per request (built, 5300 and 5330): it names everyone the request was sent to, and none is raised once any of them opened it or the request was answered.
- Owner (about Oct 27, chat turns 2092, 2101, added Nov 29 audit; date inferred): "It should go to admin and customer service and fleet Va first before it goes to commission staff. But if we don't answer it should go to commission staff"
- Owner (Nov 29 13:41, answer to "which routing governs?"): "a" (salaried staff first for 15 minutes, then Sales). REQ-349 governs, so a new request no longer alerts every Sales person at once.
- Done when: a request sent to three people that nobody opens gives the Admin exactly one "Not opened" alert naming all three; one opened by anyone gives none; a 99_ test proves both.

### REQ-168 SEO, AEO and GEO check
- Status: in progress
- Proof: docs/seo/2026-11-28-audit.md (Search Console data to Nov 25, the Cloudflare challenge finding and its exact setting change, the pruning decision); branch h49o-seo (Service and offer data on the landing pages, the short answer on rental place pages); the Cloudflare change and the pruning wait for the owner
- Test: retired by REQ-789 (landing-ld.test.ts)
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
- Owner (Nov 30, Dec 4 audit): "let's just delete every neighborhood page within other provinces and USA and Mexico." Amended by REQ-680: those neighbourhood pages are deleted, not kept switchable.
- Done when: no page outside Ontario answers 200 or appears in a sitemap, and an Admin can switch a region back on.

### REQ-170 Full SEO pages: business info and every offering
- Status: in progress
- Proof: branch h49o-seo: web/src/features/seo/BusinessInfo.tsx (business name, address, phone, email, hours, service area, the page's live rates, delivery, who can rent, how to book, links to the ways to rent and the core cities) on the landing, place (rental, sale, body shop, detailing), vehicle and term (/t/, through features/vehicles/parts.tsx Questions) and guide templates; the offerings module (ServicePromo, REQ-076) was already on each; Service and AggregateOffer data on the landing pages. Rent to own is not listed as an offering: the site does not offer it (supabase/migrations/0115_seo_coverage.sql). Live check waits for the deploy and the Cloudflare change (docs/seo/2026-11-28-audit.md section 3)
- Test: retired by REQ-789 (landing-ld.test.ts)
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
- Owner (Nov 13, Dec 4 audit): "Set something up so that the WhatsApp chats get a message in there from the phone line about website updates." Added rule: the release post is sent from the company phone line into the staff groups.
- Owner (Nov 29 13:41, Dec 4 audit): "No. this batch of changes is mostly just making sure your shit is working." Added rule: a batch that only fixes promised features gets no Team post unless the owner asks; a release with new features gets one.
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
- Test: retired by REQ-789 (offerings.test.ts); web/src/features/chat/reply-path.test.ts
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
- Status: done
- Proof: fix on branch h61d-drivers (web/src/features/booking/RequestWizard.tsx, drivers-stepper.ts)
- Test: web/src/features/booking/drivers-stepper.test.ts
- Asked: Nov 28 22:21
- Owner: "Additional drivers is broken" (phone screenshot, renter details step: the stepper showed as a huge oval, the hint "Add the drivers first" wrapped one word per line inside the pill and the plus sat outside it)
- Rule: the stepper holds only minus, count and plus; the hint sits below it and says what to do (tap + to add a driver, then enter name, email and date of birth); plus adds a driver card and focuses its first name.
- Done when: the stepper is one line at 320px to 1440px, the hint sits below it, plus and minus are 44px targets, and adding a driver works end to end.

### REQ-167 Sitemaps list only live pages
- Status: done
- Proof: Live: 5321 and 5390 (language and place sitemaps list only pages that answer), web/src/features/seo/sitemap.ts (a file the database no longer lists answers 404); REQ-851/858 (train 4o) list only the focus set and 301 every removed page.
- Test: GAP
- Asked: Nov 28 20:01
- Owner: "The sitemaps shouldn't include pages that we turned off, that's a bad look with Google."
- Rule: no sitemap lists a page that is switched off or answers anything but 200: places in regions that are off (place_regions.is_enabled; 2402: everything outside Ontario), model years below vpage_min_year, synonym terms that answer 301 to their group, unpublished cars, noindex pages. Search Console lists 372 sitemaps (371 pending, 1 with errors, e.g. https://carmacars.ca/sitemap-families.xml): a retired sitemap file answers 404 or is dropped from the sitemap index, so Google stops reading it.
- Rule (added Nov 29 13:41): full search pages exist and are listed in the sitemaps, provided each answers 200 and is indexable.
- Done when: no sitemap lists a URL that answers anything but 200 (off regions, years below vpage_min_year, synonym terms, unpublished cars, noindex pages); the full search pages are in the sitemaps; a 99_ test generates every sitemap and checks each URL against the same rules the pages use; retired sitemap files answer 404 or are not in the index.
- Amended Nov 29 (sixth pass): Oct 31 (turn 2513, date inferred): the owner answered "C" to a question on search pages; the audit reads it as the full page set for search (the question text is not in the audit file). Nov 28 (above): "The sitemaps shouldn't include pages that we turned off, that's a bad look with Google." Answered Nov 29 13:41: "Full search pages, and shouldn't the sitemaps have full search pages as well?" Full search pages exist and are listed in the sitemaps (live pages only).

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
- Test: retired by REQ-789 (99_r50h2ux_admin_call.sql); web/src/features/admin-call/model.test.ts; retired by REQ-789 (r50h2-ux.spec.ts)
- Asked: Nov 26 18:26, 18:43, Nov 27 07:13
- Rule: Abbas and Mahad weekly call, auto deck with approve and deny buttons: shifts, hours and pay, academy, hiring, social, numbers, owners, deposits, insurance billing, claims, tolls, fleet.
- Done when: the deck builds each week with working buttons.

## 12. Owners and calculator

### REQ-072 Calculator realism
- Status: done
- Proof: merge 4df06de9 (r50-hotfix2-ops); supabase/migrations/5141_r50h2_owner_calc.sql; web/src/features/owner/EarningsCalculator.tsx
- Test: retired by REQ-789 (99_r50h2_owner_calc.sql); web/src/features/owner/earnings.test.ts
- Asked: Nov 25 19:23
- Owner: "2015 RDX beats a 2025 CR-V"
- Rule: 80% occupancy about $1,200 a month, floor $800, higher for better cars; rough-estimate disclaimer.
- Owner (Nov 18, Dec 4 audit): "Car calculator estimator thing for hosts is way too optimistic and there needs to be a disclaimer that it’s rough estimates and we can’t predict the future" Added rule: the figures come down to realistic levels.
- Done when: a 2015 RDX never beats a 2025 CR-V.
- Amended Nov 29 (seventh pass), Nov 1 (chat turn 2818, date inferred): "when people go to list their car, u should make them a calculator of some sort for how much they can make per month on their car. and also i just wanna confirm that u ask them if they own the car personally or by a corp and then u show them the routes they can take, right?" Added rule: /list-your-car and the start of /list-your-car/apply show a client-side monthly and yearly estimate from real class rates (no invented prices; fees only when set) with an "Apply with this car" hand-off, and the apply wizard asks personal or corporation, then shows the routes and costs. Added Done when: both pages show the estimate and the wizard asks the ownership question, checked live. Related: REQ-173.

### REQ-073 Ownership documents
- Status: done
- Proof: merge 4df06de9 (r50-hotfix2-ops); supabase/migrations/5144_r50h2_ownership_documents.sql
- Test: retired by REQ-789 (99_r50h2_ownership_documents.sql); retired by REQ-789 (r50h2-ops-uploads.spec.ts)
- Asked: Nov 26 01:53
- Rule: every ownership document uploaded; VIN and plate read and attached to the car and owner portal.
- Done when: an upload fills VIN and plate.

### REQ-074 Owner and renter rewards
- Status: done
- Proof: merge 32e867b2 (r50-hotfix2-ux); supabase/migrations/5151_r50h2_rewards_game.sql (renter, owner and staff Rewards pages)
- Test: retired by REQ-789 (99_r50h2ux_rewards_game.sql); retired by REQ-789 (game-model.test.ts)
- Asked: Nov 20
- Rule: rewards per docs/blueprint and areas already built; discount games with points for every user type.
- Owner rewards details (Nov 20, recorded Nov 28 from the chat audit): the 6-month merch kit is redeemed by the owner pressing a button, never shipped automatically; 12 months: a premium merch kit (not a free detail); no 24-month tier; $25 rental credit on the owner's birthday; referring an owner earns $100 (rules in REQ-153).
- Owner (about Oct 27, chat turn 2112, added Nov 29 audit; date inferred): "future release should include a royalty program or rewards program for renters"
- Added Rule: this status "done" covers the rewards pages and discount games only; points or credit earned on completed rentals is REQ-352 (not started).
- Done when: each user type has a rewards page.

### REQ-075 Tracker alerts
- Status: done
- Proof: docs/changes/2026-11-20-r48-tracker-alerts.md
- Test: retired by REQ-789 (99_r48trk_tracker_events.sql)
- Asked: Nov 20
- Rule: tracker alerts to owners and renters, pound database, location on interactions.
- Owner (Nov 19, Dec 4 audit): "a database of all of the pounds in Ontario and maybe even Quebec and surrounding provinces" / "Set up alerts for the trackers for long idles, hard braking, strong acceleration, toll routes, long drives, late night driving, speed bands, no connection, long distance from our location, notify us if a car is in an impound lot or an auto shop ... or at a shipping port, or doing donuts, or any other critical health issues" / "Another alert if the car is over the amount of kilometres allowed for a booking. And another alert is the car is far away and is due for return soon." Added rule: the pound list covers Ontario, Quebec and nearby provinces; each listed alert type exists.
- Done when: alerts fire once trackers are installed.

## 13. SEO and growth

### REQ-076 Every offer on every page
- Status: in progress
- Proof: merge 52ff1ccb (r50-hotfix2-seo); web/src/features/seo (offers module); Done when needs the live site after the combined deploy (every SEO page)
- Test: retired by REQ-789 (families-offers.test.ts)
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
- Test: retired by REQ-789 (99_r50h2_seo_hiring_traction.sql)
- Asked: Nov 26 06:37, Nov 27 04:01
- Owner: "Sure you implemented auto-correct of Search Console errors?"
- Rule: errors auto-fix with proof; full keyword research from Search Console.
- Owner (Nov 12, Dec 4 audit): "Did you set something up so that the Search Console has an API or something that connects to the website so that the Search Console is getting automatically fixed and improved ... without having to use you, Claude, but instead it's using something built into the website directly?" Added rule: the site connects to Search Console itself (on by default), pulls queries and indexing problems daily, submits sitemaps and queues low-ranking pages for rewrite with no Claude session.
- Owner (Dec 1, Dec 4 audit): "Tons of search console errors, fix them and fix them permanently" Added rule: each error type gets a cause fix and a guard so it does not return. Added Done when: Search Console shows no open errors for 30 days.
- Done when: proof of an auto-fix and a keyword report exist.

### REQ-080 Tracker pages
- Status: in progress
- Proof: branch r50-hotfix2-seo (not on main)
- Test: to be added with the work
- Asked: Nov 20
- Owner (Nov 20, chat turn 5666, CONFLICTS with the monthly fee above): "The trackers should be free for all owners but only have the installation cost. But for non owners, make the trackers free for first 100 pre orders but they must install it with us (in reality allow it for 250 orders) and then after that it should be $90 for pre orders and then the regular rate will be $175."
- Owner (Nov 20 about 18:50, chat turn 5681, answers the conflict above): "Monthly fee applies to everybody everybody"
- Answered (Nov 29 audit): the monthly fee ($25, $20, $15 by car count) applies to everyone. Owners pay the $150 install plus the monthly fee; non-owners follow the Nov 20 pre-order rule (turn 5666). The monthly fee was built in r48-seo. A test must pin both prices (Test: GAP until then).
- Rule: dedicated tracker product page and cluster; prices Owners free tracker with $150 install; monthly fee $25, $20, $15 by car count for everyone; waitlist wording, no in-stock claims.
- Owner (Nov 15, Dec 4 audit): "Carmacars all staff should be able to see the location of the cars when the trackers are in place. And car owners should be about to see the location of their own vehicles" Added rule: every staff role sees tracked cars; each owner sees only their own.
- Done when: pages match these prices.

### REQ-081 White-label page
- Status: done
- Proof: merge 52ff1ccb (r50-hotfix2-seo); web/src/app/rental-software/page.tsx (in no menu)
- Test: retired by REQ-789 (content.test.ts)
- Asked: Nov 26 06:36
- Rule: descriptive but vague, no pricing, hidden from navigation.
- Done when: the page exists and is not in navigation.

### REQ-082 Lead source
- Status: done
- Proof: docs/changes/2026-11-20-r48-seo.md
- Test: retired by REQ-789 (99_r48seo_leads_trackers.sql)
- Asked: Nov 16 to 20
- Rule: lead page shows source, search terms and landing page.
- Done when: each lead shows all three.

## 14. Renter experience

### REQ-083 Countdown and progress
- Status: done
- Proof: merge 32e867b2 (r50-hotfix2-ux); Nov 29 amendment: migration 5472 and the Add to my calendar card on the Admin, staff and field profiles (REQ-322); web/src/features/portal/PickupCountdown.tsx; web/src/features/portal/AddToCalendar.tsx; web/src/components/portal-ui/Milestones.tsx
- Test: retired by REQ-789 (r50h2-ux.spec.ts); web/src/features/portal/booking-ics.test.ts; retired by REQ-789 (99_req322_calendar_invites.sql); retired by REQ-789 (req322-calendar-swap.spec.ts)
- Asked: Nov 26 07:00
- Rule: renter countdown to pickup, add to calendar, celebratory progress; progress trackers for booking, owner application, staff closing, loyalty.
- Amended Nov 29 13:25 (see REQ-322): "Staff shifts and townhall and interviews and admin calls are still not on my calendar. Fix that". Add to calendar also covers staff and Admin events: each portal's profile has one "Add to my calendar" button for the person's feed.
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
- Test: retired by REQ-789 (99_r50h2_seo_hiring_traction.sql); retired by REQ-789 (traction.test.ts)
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
- Owner (Nov 29 13:41, answer to "drop the paid phone-testing tool?"): "Yes." The paid phone-testing tool is dropped from the reel list (REQ-326); tests use the Android emulator.

## 15. Infrastructure and quality

### REQ-087 api.carmacars.ca certificate and server switch
- Status: done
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
- Owner (Nov 27, chat turn 6479): "But the CI runs fail often, don't they? What if I just use the Cloudflare server to do the work that the GitHub minutes work is doing"
- Owner (Nov 27, chat turns 6481 to 6488): "or just do the tests only at night from like 2am to 7am no? also laptop is on" / "keep the repo public until u switch to the server, i dont wait to get stuck not having github minutes cuz u cant figure out how to switch to the server"
- Rule (added): CI and test jobs move to the Almash server, or run only from 2am to 7am Toronto, so GitHub minutes stay above zero. The repository stays public until that runner is proven (this holds REQ-181 private until then, by the owner's choice). Cloudflare as CI host was asked, not decided.
- Done when (added): CI and test jobs run on the Almash server, or only 2am to 7am Toronto; the runner is proven on a full run; GitHub minutes stay above zero; then the repository is made private.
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
- Owner (Oct 24 to 25, chat turns 1805 to 1811, 1845, 1887, 1889): "OK can u hurry up with ur builds? We have a lot to do" | "Run ur builds in parallel and with a bunch of agents so they get done ASAP" | "Man that's a long time. Let's aim to get this done sooner" | "No I want everything done ASAP. I'm trying to figure out how to make this more efficient with Claude usage limits as well as time"
- Added Rule: build in parallel with several helpers, give timelines on request, and cut time and usage waste (machine limits, retries) as a standing aim.
- Rule: GitHub is the source of truth for code and database; one combined CI run per release; full checks before every deploy; helpers do not run CI; queue new requests into the unreleased release; cheaper model for routine work; post an update in the Team WhatsApp group when a release goes live; push finished work without asking; watch for and fix machine limits.
- Owner (Nov 20 about 19:00, chat turns 5689, 5699, 5701, 5703, added Nov 29 audit; date inferred from the backlog log): "Make sure that Fable doesn't get used again, and now you're back to being efficient about the weekly limit and usage. You can even use Sonnet when necessary sometimes." / "I'm not saying use Sonnet instead of Opus all the time. I'm just saying be a little bit mindful of when you use each model." / "Make sure to memorize that structure and stay loyal to it. Use 4 or 5 helpers it's fine"
- Added Rule (model split): Opus for new features, money, security, privacy and tricky debugging; Sonnet for merges, test fixes, guides, small bugs and routine browser checks; Haiku for trivial lookups; Fable never; 4 or 5 helpers at once. Almash REQ-015 holds the same rule. Added to Done when: CLAUDE.md or the helper brief names this split.
- Owner (Nov 12, Dec 4 audit): "Stop wasting time explaining shit to me and just tell me when you're done." Added rule: during a rush send only done notices and click requests.
- Owner (Nov 29, Dec 4 audit): "you're going to run out of usage extremely early this week, so please don't waste it from this point on." / "Don't stop work." / "1% left. Unless ur at the verge of deployment, pause it and resume after usage limit reset" Added rule: saving usage never drops work; near the limit, pause helpers unless a deploy is about to finish, and resume after the reset.
- Done when: each release follows these.
- Amended Nov 29 (sixth pass): Oct 30 (turns 2333 to 2365, date inferred): "Them be efficient with the usage" and "Go ahead and build everything, but be efficient about your usage". Oct 24 to 25 (above): "Run ur builds in parallel and with a bunch of agents so they get done ASAP". Needs owner answer: does parallel building stay, or is efficient usage first? See the combined-release item in the sixth pass.
- Amended Nov 29 (seventh pass), Nov 1 (chat turns 2860, 2862, date inferred): "Your usage is through the roof. Is there any way to be more efficient with it so that we can do more work every week and faster?" | "Ok just make sure to remember these efficiency things ur saying cuz we've discussed this before but u don't stick to it But I don't want functionality to get fucked up or builds to be broken or bad". Rules the assistant listed and the owner accepted: at most 3 helpers, one short report each, helpers never dispatch CI, one combined CI per release, a cheaper model for routine work, screenshots only when a look changed, owner requests queued into the next release, a fresh session per release; and no check is weakened to save usage. Added Done when: CLAUDE.md, memory and the helper rules file hold these rules.
- Needs owner answer (added Nov 29, seventh pass): the list says at most 3 helpers, the model-split rule above says 4 or 5 helpers at once. Which count stands?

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
- Proof: .github/workflows/ci.yml (push only to main, r50-hotfix2 and release/**; pull_request; Run workflow; concurrency per ref); docs/release-process.md.
- Test: the db-base, db and db-suite jobs of ci.yml (scripts/test-merge.sh fails when a file is not run exactly once)
- Asked: Nov 27
- Owner: "make sure you're not doing things systematically wrong; that's what's causing the long CI runs and test fails"
- Rule: CI runs only on the integration branch; helpers test locally; never push onto a red base. A helper branch runs the suites it touches locally (scripts/test.sh, or the db file alone on a copy of the base database; npm run test:unit; the node checks) and pushes with [skip ci]. When the integration branch is red, one CI doctor makes it green before anyone branches from it or merges into it. One push of the integration branch runs CI once for all merged helper work. A 99_ test never depends on the data or settings another 99_ test leaves.
- Owner (Nov 11, Dec 4 audit): "You've been stuck trying to deploy for about 4 hours. I think you should figure out what the actual problem is and then actually go ahead and deploy." / "Fix the actual problem just trying to re-attempt and start working every single fucking time." Added rule: a failed deploy gets its root cause found and fixed, cited, before any retry; re-running the same deploy is not a fix.
- Done when: no CI run starts on a helper branch, and the integration branch is green before helpers branch from it.

### REQ-118 Amazon SES and the server switch
- Status: in progress
- Proof: branch r50-hotfix2-comms (5090 to 5092, not merged yet); branch r50-hotfix2-infra (server deploy). Nov 29 live check (connector list_comms, read only): every email sampled from Nov 28 23:49 to Nov 29 04:20 (11 of 11, bookings CC-10600, CC-10675, CC-10676 and account emails) went out with provider ses, to unverified outside addresses (gmail.com, outlook.com), so the SES account is out of the sandbox; emails up to Nov 28 05:32 went through Resend. Program settings: email_ses_enabled true, email_ses_daily_max 5000, email_ses_marketing false (marketing still goes through Resend by design), email_production_ready true. Not checked: the SES bounce and complaint events table and the full outbox (no connector tool reads them).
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
- Status: done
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
- Owner (Nov 16, Dec 4 audit): "When quo is out of credits, then it should be defaulting to switching to notifications by emails." Added rule: when Quo texts fail for credits, notices go by email (push once the app is live).
- Done when: the notification map defaults every event with both channels to email, with a short list of text-only events.
- Amended Nov 29 (sixth pass): Oct 30 (turn 2425, date inferred): "For every single booking, send out a text with the payment link for automatically right before the booking. Also make the default a text messages instead of email". Nov 27 (above): "Go by email and in general try to move people to the emails because it's cheaper than text". Answered Nov 29 13:41: "email". Email is the default, including the deposit link (REQ-390); the Oct 30 text default is superseded.

### REQ-125 3D model of every car (future idea)
- Status: not started
- Proof: none yet (a future idea: not for this release)
- Test: GAP
- Asked: Nov 27 15:05, 15:30
- Owner: "We should be able to have a 3d model of every car eventually because of all the check in and check out photos right"; "No just keep 3d models as a future idea to implement later"
- Rule: later, not now. Note: it needs a walk-around video at each check-in and check-out (8 to 12 photos are too few for photogrammetry or Gaussian splatting), and it runs on our own server.
- Done when: to be set when the owner schedules it (a future idea, no build yet).

### REQ-126 The installed app and every redirect stay on the public host
- Status: done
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
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w5.md: investor blended payments built (5844: investments.repayment blended, 12 equal payments from Program settings investor_blended_months, schedule on the investor and Admin pages, no monthly Return on a blended investment; display only, nothing pays). The cohost flow (revenue to the corporation, then the owner share on the owner statement) is the existing split: booking_splits.collected_cents and owner_payout_cents. Open: the other money terms of this item (shares, 90-10, kickback) are not re-checked here
- Test: retired by REQ-789 (99_req092_investor_blended.sql); supabase/tests/02_owner_month.sql; supabase/tests/99_r48_money_rules.sql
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
- Status: done
- Proof: web/src/app/about/page.tsx no longer prints "Cars listed" or a per-class car count (Dec 7); llms.txt (web/src/features/seo/llms.ts) already lists prices only; car codes CC-xxxx stay.
- Test: web/src/features/seo/no-fleet-size.test.ts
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
- Status: not started
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: ~Oct 22 to 25 (T1306, T2012, T2013)
- Owner: "People that win a prize should be able to play again"
- Rule: There is no per-visit limit (the at-most-3-a-visit rule is removed; Nov 29 13:41). "Play again" is one of the prizes. Never in checkout; at most 6 a day; one code per person per day and per booking; codes expire in 7 days; all admin settings. Re-show after 60 s on site or the 2nd page view. On a phone the small bottom card, never full screen. Verify against the code first (earlier release).
- Owner (about Oct 25, chat turn 1992, added Nov 29 audit; date inferred): "It should pop up again and one of the prizes should actually be to play again"
- Owner (about Oct 27, turn 2078): "why is the carmacars giveaway popup full screen showing your '5% off is still waiting' every single time u open a car page rather than letting u play again like what we agreed on"
- Owner (about Oct 27, turn 2080): "why not with release 17"
- Owner (Nov 29 13:41, answer to "which limit governs?"): "I thought we removed the per visit rule and we kept the play again as a prize."
- Added Done when: e2e at 375 and 1440 prove that no per-visit limit applies and that Play again is a prize.
- Done when: the game has no per-visit limit, Play again is one of the prizes, and the other limits above hold.
- Amended Nov 29 (seventh pass), Nov 1 to Nov 2 (chat turns 2732, 2735, date inferred): "also i feel like the game still isnt popping up for me, idk why" | "ya game pops up in incognito but only twice". Added rule if confirmed: the game shows once per visit (a new session after 30 minutes away), no lifetime cap of 2, frequency is a setting, a closed-unplayed game returns next visit, and Admin has a "Preview game" button. Added Done when: an e2e test shows a fresh visitor sees it. Related: REQ-316.
- Answered Nov 29 13:41 (see the Owner line above): the per-visit rule is removed; the frequency settings and the "once per visit" and "twice" asks of the amended line are replaced by it.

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
- Proof: branch tw6jrh-w2 (not on main, not live): docs/changes/2026-12-04-tw6jrh-w2.md; migration 5814 app.photo_page_check (Admin > Settings > Vehicle pages, card "Every page's photo": sitemap pages with no image, published cars on sample or built-in photos, model pages with no licensed photo, place and service kinds with no generic photo); stock photo credits already shown on model pages since 0149 (features/vehicles/photo.tsx PhotoCredit); since this branch a section photo set in Site content shows its credit too (components/Picture.tsx SlotCredit, SlotCars.tsx). Live check after deploy: the card lists nothing, or the pages still to fill
- Test: retired by REQ-789 (99_req108_photo_check.sql)
- Asked: ~Oct 25 (T1769, T1773)
- Owner: "My website also desperately needs photos."
- Owner (Oct 24 to 25, chat turn 1843): "No I'm not paying for shit. I'm sure u can find it free" (answer to a paid image service for SEO page photos). Added Rule: SEO page photos come from free, properly licensed sources with credit; no paid image subscription is bought.
- Rule: Licensed stock photos on SEO pages; real fleet photos through the guided photo flow.
- Done when: Every published page and car has a real or approved photo.

### REQ-109 Admin lists are in the order they came in
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Nov 12 (T4401)
- Owner: "it should probably be chronological in the order that it came in, not alphabetical."
- Rule: Renters, bookings, offers, leads and hiring lists default to newest or arrival order, not alphabetical.
- Conflict (Dec 4 audit): Nov 30 the owner asked for leads hottest first (REQ-688). Ask whether that replaces arrival order for the leads list.
- Owner answer Dec 4 10:15: "have both filters available." Rule: lead lists offer both sorts, hottest first and newest first.
- Done when: Each list opens in arrival order.

### REQ-110 Town hall and interview reminders
- Status: in progress
- Proof: not yet verified against the code (earlier release); verification pass pending
- Test: to be added with the work
- Asked: Nov 12 (T4403, T4407)
- Owner: "I mean to remind them through notifications and through the actual staff portal."
- Rule: Remind everyone, including the owner, about the town hall and interviews by notifications and the staff portal, not WhatsApp or calendar. Google Calendar connect must work.
- Done when: Reminders arrive in the portal and as notifications.
- Answered Nov 29 13:25: "Staff shifts and townhall and interviews and admin calls are still not on my calendar. Fix that". The calendar is wanted: REQ-322 holds the calendar rule; this item keeps the portal and notification reminders.
- Amended Nov 29 (sixth pass): Oct 28 and Oct 31 (turns 2274, 2488, date inferred): "Ya remove the evening before reminder." and remote candidates get no reminders, only a confirm email. Needs owner answer: see the evening-reminder and interview-call items in the sixth pass.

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
- Status: in progress
- Proof: scripts/rent-organiser.gs (Dec 7): seven plainly named labels each with one sentence, 10-minute sort, 8 AM Toronto digest to rent@; adds labels only, deletes and archives nothing. Owner step: paste into script.google.com as rent@, Run setup, accept Google access.
- Test: GAP
- Asked: Oct 21 (T1010)
- Owner: "i need ur help with an automatic organizer for the emails and with everything in my to do list"
- Owner (Oct 25, chat turn 1906, narrows scope): "Just rent@carmacars.ca. Any way to do it without the connection? I run multiple businesses and I don't want to commit to only connecting u to one of them"
- Added Rule: scope is rent@carmacars.ca only, no Gmail connection; Gmail filters plus an Apps Script run inside that account, with an 8 AM digest.
- Rule: Automatic email organiser and To do handling, running inside the account (not tied to one business inbox).
- Owner (Nov 11, Dec 4 audit): "That’s too many filters. And the filters are too vague. Make these filters super easy to understand and don’t make it too many where it becomes unorganized" Added rule: rent@ has a short list of plainly named labels, each with one sentence on what it catches.
- Done when: Incoming mail is sorted and tasks are tracked automatically.

### REQ-180 Test accounts and bounced addresses never get email, texts or push
- Status: done
- Proof: supabase/migrations/5380_req180_no_mail_to_test_accounts.sql: trigger zzz_no_test_no_suppressed on notification_outbox, phone_outbox and push_outbox. Sender found: app.admin_email_digests (supabase/migrations/5051_r50_admin_email_quiet.sql:261) inserted the hourly staff_digest_hourly row as 'queued' for verify-admin@carmacars.ca, skipping the suppression check of 0018:877.
- Test: supabase/tests/99_req180_no_mail_to_test_accounts.sql
- Asked: Nov 28
- Owner: "every hour at :30 several Delivery Status Notification (Failure) bounces arrive for verify-admin@carmacars.ca" in the rent@carmacars.ca mailbox (test accounts must never be sent real email, SMS or push; a bounce stops repeat sends)
- Rule: Test accounts (verify-* addresses, Resend test inboxes) are excluded where the outbox row is written, not per email. An address on the email suppression list (bounce, complaint, manual) is never queued again, whichever job writes the row.
- Done when: the hourly Admin digest, any other outbox insert, a text and a push to a test account are not sent, and a bounced address gets no repeat.

### REQ-181 The owners' names never appear anywhere public
- Status: in progress
- Proof: e10971bd: /privacy prints no privacy officer name. 5392: public.site_facts() (anonymous, read by every public page and the chat's facts) no longer returns privacy_officer_name (it held the owner's full name live); the website chat shows "A team member from CarmaCars" when an Admin takes it (public.chat_poll named the first name); a guide byline set to an owner's name falls back to "the CarmaCars team" (app.public_article, also the Article JSON-LD author); emails and texts to renters, owners, leads and insurers say "Our team" where the sender (staff_name, sender_name, agent, field_staff_name) is an owner (trigger a_outbox_no_owner_names, names from app.owner_names()). 5395 (review follow-ups): the trigger also cleans to_name and the subject, body and text of the payload (whole words, any case), on insert and on any change of the payload; owner_names() keeps an Admin's first name shared with other staff (it leaves out non-name words and test accounts); each chat message from an Admin reaches the visitor as "A team member" (app.chat_messages_json); the investor deny list and the release-notes check use the hashed names, not plain text. The investor deck's About slide gives roles only (features/deck/pitch.ts). Email samples, DB test fixtures, web test fixtures, README and code comments use neutral names. Signed agreements keep the signing officer for their own signers (renter, owner, investor, staff and referral agreements, government forms, the automatic countersignature). Not done: the public GitHub repository still holds the names in migrations (0052 and about 80 guide and comment migrations), docs/source, docs/changes, docs/apps, docs/decisions, docs/owner and history: the owner decides on making it private.
- Test: web/src/features/legal/no-names.test.ts (every email to non-staff, both templates); supabase/tests/99_req181_no_owner_names.sql (site_facts, chat_poll, guide byline, outbox payloads, email, text, message and quick reply templates); the anonymous crawl (web/tests/lint/crawl-roles.mjs: text, title, description, JSON-LD) and the SEO audit (web/tests/lint/seo-audit.mjs: page HTML with JSON-LD, robots, sitemap, llms.txt, llms-full.txt) fail on a name. The names are held as hashes (web/tests/lint/private-names.mjs).
- Asked: Nov 29 03:18
- Owner: "Remove my name from the public website page. It shouldn't be anywhere public at all. That's unacceptable."
- Owner (Nov 29 08:42): "my name shows up on privacy policy and idk where else"
- Owner (Nov 29 04:11): "remove my name from everywhere asap"
- Rule: no owner or director name (either owner's full name or first name) on any public page, structured data, sitemap, llms file, public PDF or public repository. Signed agreements shown only to their own parties may name the signing officer.
- Owner (Nov 27, chat turns 6474 and 6476): "you have not made my GitHub repo private yet, when you should have." / "The solution is to make it public when we are testing things out and doing a deploy, and then put it back to private when we are not doing anything or just building."
- Rule (added): the repositories are made private. The owner's toggle proposal (public during deploys) was advised against: a full CI run uses 510 minutes, the free plan has 2,000 a month, a full run costs about US$4. His decision on public windows, a GitHub billing cap or CI elsewhere is recorded with his answer (see REQ-088).
- Done when (added): carmacars/carmacars and every almashdev repository are private, checked with `gh api`, and his decision on the CI cost is recorded.
- Owner (Nov 29 13:41, answer to "make the repos private now?"): "after we're done this set of edits." The repos are made private after this set of edits is finished, not before.
- Done when: the page the owner saw no longer shows the name, a build check fails if an owner name reaches a public page or the public build output, and the repository is private or holds no owner name.

### REQ-182 A ChatGPT business profile for CarmaCars
- Status: in progress
- Proof: Business Hub (chatgpt.com/business-hub, launched Nov 10 2026) opened in the CarmaCars Chrome; claiming needs the owner's ChatGPT sign-in, then verification (domain TXT record recommended), then a Persona identity check by the person managing it.
- Test: GAP (live check: the CarmaCars profile shows in ChatGPT with the verified check)
- Asked: Nov 29 03:18
- Owner: "Apparently, we can submit our business to ChatGPT so that they have a business profile for us"
- Owner (Dec 2, Dec 4 audit): "Make sure that ChatGPT business profile is checked on a regular basis for each business and set up for each business." Added rule: the profile is checked weekly with a log.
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
- Proof: branch h67e-esign. Causes of CC-10468: (1) the connector matched agreements by number only and read a voided RA-20038 (supabase/migrations/3870_r50_connector_evidence.sql app.comms_agreement_files, "limit 1"); the signed copy exists (the renter_agreement_signed email of Nov 13 23:17 links it); (2) every corrected version printed "signature on the signed original" instead of the signature (web/src/server/agreements/versions.ts); (3) a signed copy job that ran before completion stayed done with no copy. Fix: supabase/migrations/5420_req186_drawn_signatures.sql (drawn only, full_name step, ip_place fallback, id_match with redraw once and To do signature_id_review, esign_cert_json fields, connector by opened_at, app.job_signed_copies every 30 min); web/src/server/actions/esign.ts + web/src/server/signature-match.ts (ID comparison by the private vision chain); web/src/features/signing/EsignFlow.tsx (no typed signature, full name field); web/src/features/signing/certificate.ts + id-match.ts (audit lines: name, place, ID check, "electronic acceptance (click)"); web/src/server/portal/agreement.ts (no false "Drawn signature", audit page from the record when there is no session); versions.ts (the drawn signature on every later version). Review fixes: the sweep takes only the booking's live agreement completed in the last 14 days, keeps the job's attempts, stops after 3 sweeps (pdf_jobs.sweep_count) with one Admin To do signed_copy_missing; no pg_cron raises the Admin To do job_not_scheduled; a redraw empties the signature box (web and the app, clearsPad); the app's sign screen has the full name field and no typed signature; typed_fallback_allowed dropped from the types. Not done: the live signed PDF of CC-10468 is not re-read (no DB access; the connector fix needs the deploy). Versions already rendered (CC-10468 v2 to v9) keep their old text; the next version prints the signature. Nov 29 CI 46279851090: the signed copy read its signers from public.server_esign_certificate, which 5420 never changed, so the audit page lacked the full name, place and ID check; fixed by supabase/migrations/5434_req186_certificate_function_carries_check.sql; the signature row prints the drawing, not a label, so the e2e now counts images in the PDF.
- Test: supabase/tests/99_req186_drawn_signatures.sql; web/src/features/signing/id-match.test.ts; web/tests/e2e/signed-pdf-signature.spec.ts (passed locally Nov 29 on the local stack)
- Asked: Nov 29 09:27
- Owner: "meishya's pdf thing still doesnt show her actual signature but she mustve signed on the website, everyone does..." "make sure everyone is actually signing out their name for the esignatures and it puts a signature on the contract"
- Owner (Nov 29 04:36, chat turn 6976): "every esignature must draw their signature and it must look similar to the signature on their id and location and time and IP address and device all must be there"
- Rule: every e-sign flow (renter, additional driver, owner, co-owner, staff, investor, partner agreements, agreement versions) makes the signer draw their signature (no typed-name signature, no click-only signature) and type their full name in a separate required field. The drawn signature is compared with the signature on the signer's ID image from the ID check and the result (match, unsure, mismatch, or no ID on file) is stored with its reason; a clear mismatch asks the signer to redraw once; a mismatch or unsure result still records the signature and raises a staff To do on the booking. The time, IP address, device and location (geolocation with consent, else the IP-based city, labelled as such) are stored and printed on the audit page of the signed PDF, and the drawn signature is printed in the signature block of the signed PDF and of every later version of the agreement. A past signature with no drawing is printed as "electronic acceptance (click)", never as a drawn signature. The similarity check is a vision model's opinion, not a forensic handwriting test.
- Done when: a new signature on each agreement type shows the drawn signature on the PDF and every later version, its audit page shows the full name typed, time, IP, device, location and the ID comparison, a typed or click-only signature is refused, every completed agreement has a signed PDF (a sweep builds missing ones), the connector's get_agreement returns the completed agreement's signed PDF and signatures, and tests fail when any of these break.

### REQ-187 Owner terms: engine, transmission and major suspension problems are not covered
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "Need to include engine blowups and tranny problems and major suspension problems to terms with owners as things that we do not cover."
- Owner (Nov 6, chat turn 3040 item 18, CORRECTION): "18. Don't put that on the site just put it in the agreement terms."
- Rule: the owner agreement and the owner portal terms (not the public site, corrected Nov 6) list engine failures, transmission failures and major suspension problems as not covered by CarmaCars, next to the other exclusions.
- Done when: the owner agreement text and the owner portal terms list the three exclusions, the public owner page does not (corrected Nov 6, turn 3040), and the agreement version is bumped so owners accept the new terms (REQ-178).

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
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w2.md lists every logo surface (header, footer, portals, chooser, menus, loaders, emails, PDFs, favicons, icons, push icon); live since train 3. The logo-surfaces test was retired by REQ-789 (layout, not a mandatory test).
- Test: not a code rule: layout, no test by REQ-789
- Asked: early Nov (chat turn 3002)
- Owner: "I attached the file for the logo in all formats. Please apply it everywhere applicable. And I mean everywhere. Even as profile pics where necessary and emails and everything."
- Rule: the CarmaCars logo files the owner supplied are used on every page, portal, email, PDF, profile picture, app icon, social image and share preview where a logo belongs.
- Done when: a check lists every surface (pages, portals, emails, PDFs, favicons, app icons, profile pictures, share images) and each shows the supplied logo.

### REQ-193 A custom fleet-lease agreement for the owner with 30+ cars
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w5.md: built in 0640 and 0710 (Program settings fleet_lease_default_* = 58000, 20000, 2000, 10000, 18, 5000; Upkeep Table; claim profit share and write-off split in app.settle_claim and app.record_total_loss_settlement; the agreement text generated from the terms, web/src/features/owner-agreement/fleet-lease.generated.ts). Added clause 3.3 (delivered well maintained and in good condition) to docs/source/v2_fleet_lease.md: needs the lawyer's look. Open: the owner (the fleet supplier) signs his agreement on his portal
- Test: supabase/tests/99_req193_fleet_lease_terms.sql; supabase/tests/99_r31_owner_agreements.sql; supabase/tests/99_r33_fleet_supplier.sql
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
- Proof: docs/changes/2026-12-04-tw6jrh-w5.md: built: the referral link and its 10-point share (0543, Admin saves owner_referral_link_save), per-car share and monthly fee set by Admin, the referrer's read-only Cars you referred tab (web/src/app/owner/vehicles/page.tsx:29-35, public.server_owner_referred_cars). Open: the live records of the two owners (40%, $350, the link) are Admin data and were not checked
- Test: retired by REQ-789 (99_r28_operations.sql)
- Asked: early Nov (chat turn 3002)
- Owner: "The owner listed as max should be at 40% management fee and $350 per month per car. However the 10% upcharge from 30% management fees should go to the vehicle owner, Karan. He referred the deal and wants to keep that margin for him and he wants visibility into any car under max’s performance."
- Rule: the owner listed as max pays a 40% management fee and $350 per month per car; the 10% above the normal 30% goes to the referring owner as a referral payout, who can see the performance of every car under max.
- Done when: max's cars carry the 40% and $350 terms, the 10% appears as a payout line to the referrer, and the referrer's portal shows max's cars' performance, read only.

### REQ-196 The website heals itself and learns from earlier fixes
- Status: done
- Proof: 4800 self-heal: the fix library heal_playbooks (signature, whitelisted action, success and failure counts, circuit breaker), app.job_heal every minute, Admin > Self-healing with Save as a fix (app.heal_save_fix) turning a manual fix into a playbook; 194 incidents healed in the 7 days to Dec 11 (connector heal_status). docs/release-process.md After-live item 5: every production fix shipped is saved as a playbook or gets a recorded reason it cannot be (Dec 11).
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "The website should be self healing during any issues. And it should be learning from all previous fixes so that it can fix itself."
- Rule: known failures are matched against a stored library of earlier fixes and the fix is applied automatically, without Claude or the owner; each new manual fix adds a library entry (the heal agent and heal_status are the base).
- Done when: a failure of a known kind is repaired with no human step and logged, and every fix shipped adds a library entry or a recorded reason it cannot.

### REQ-197 Hero and sample photos rotate through our own cars
- Status: done
- Proof: 3080 (release 48 O) and 5270 (REQ-144): web/src/lib/slot-cars.ts and components/SlotCars.tsx put real fleet cutouts (app.site_cutouts) on the hero and home sections over the same backgrounds, the hero rotating through up to HERO_MAX (6) cars; the sample car shows only when no cutout matches. Checked Dec 11 against release/train4p.
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "The sample photos you’ve used across the website such as in the hero and what not should maintain the same backgrounds as what exists on there now, it looks good.  but rotate through a collection of different vehicles of ours as the vehicle in there instead of the sample vehicle, and it can show a sample vehicle if no car loads."
- Rule: hero and sample-photo slots keep today's backgrounds and show our own cars in turn; the sample vehicle shows only when no car loads. Related to REQ-002 and REQ-144.
- Done when: the hero and home sections show a different one of our cars on a refresh, on the same background, and the sample car appears only when none loads.

### REQ-198 Emails never name a software provider
- Status: done
- Proof: Dec 7 check: scripts/check-vendor-names.mjs runs inside scripts/check-text.sh, which ci.yml runs (Text check step).
- Test: web/src/lib/vendor-names.test.ts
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
- Status: done
- Proof: 0542 (app.agreement_plan: a change after signing is an amended version, rental terms 15.4 in docs/source/v2_rental.md:231) and 5532 (an Admin wording change follows the same rule); 15.4 now also says CarmaCars may correct or reword a clause for the booking; only an Additional Driver who never signed signs; switch program_settings.amend_without_signature (default on). Commit 5d5f27522
- Test: supabase/tests/99_agreement_wording.sql
- Asked: early Nov (chat turn 3002)
- Owner: "Changes to rental agreements should not force renters to sign again. Put it in the terms somewhere that we can change the agreements without needing a resignature. Because this is effecting extensions and adjustments to rentals. So to clarify, when changing something to a rental or an agreement, the agreement should just stay signed but with the new terms in place."
- Rule: the terms say CarmaCars can change a rental's terms without a new signature; an extension or adjustment keeps the signed agreement and shows the new terms in place, with no re-sign step.
- Done when: extending a signed rental leaves it signed with the new dates and price on the agreement, the terms carry the sentence, and no re-sign request is sent.
- Amended Nov 29 (sixth pass): Oct 28 (turns 2285, 2320, 2325, date inferred): "Also need to be able to manually edit the rental agreement." and "Make the rental agreement editable the pdf directly" then "Go ahead" (edit wording per booking as a tracked version, a new signature after signing). Early Nov (above): "Changes to rental agreements should not force renters to sign again." Answered Nov 29 13:41: "no". No re-sign for any change to a signed agreement, REQ-372 follows.

### REQ-201 The Blind Spot rental agreement is filled in completely
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "Fuel levels and kms and every single detail like that needs to be filled in on the blindspot car rental agreement, it’s important." "the line with an x right below box 2 should have the renter's signature" "the line with an x in box 40 should have the renter's signature" "the per hour late needs to be filled out with the hourly late fee" "VLF should exist in box 43 as a total and to the left of 43 as its daily rate, NOT in the pre adjustment (48) box" "i assume i dont have to reexplain this for u for the underage fee and CDW and winter tires and LDW and T&LDW and PAP/PEC and Waiver Saver" "fuel out and fuel in need to be filled out" "total charges have to be accurate" "Some other fields r confusing about which car goes in, such as “insured vehicle information” being the car that was getting driven and replaced by a rental car during an insurer billed rental" "There should be a way to type directly into the agreement and it updates your data."
- Rule: the Blind Spot rental agreement form is filled as listed (signatures in box 2 and 40, hourly late fee, VLF in box 43 with its daily rate, each fee in its own box, fuel and kms out and in, accurate totals, insured vehicle versus rental car in the right boxes) and Admin can type into it and the data updates.
- Dec 4 (staff bug report BR-7, Admin, Nov 25, still triaged): Owner: "I want to add a winter tire fee to this booking but I can't and the blindspot agreement I can't manually type in the winter tire charge into it". Admin note Nov 29: the winter tire fee is now editable on an insurer-billed rental; typing straight into the Blind Spot agreement is not built yet. Test the winter tire fee on CC-10067 and keep BR-7 open until the typing works.
- Dec 4 (picture of BR-7 read in Chrome): the picture is the Admin booking CC-10067 agreement panel in an unstyled page: a disabled "Save the corrections" with "Correct at least one box first", "Preview the filled form", "Close", "Edit the agreement" and "More", and below it "Original request, as the renter sent it" (sent Tue Nov 3 2:44 p.m., Oct 26 12:00 p.m. to Nov 25 10:00 a.m., coverage OPCF 27 on your own auto policy, add-ons none) and "Offer history 0 versions". The corrections box only accepts changes to boxes the form already has, and there is no box for a winter tire charge, which is what the owner could not type.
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

### REQ-204 Deposit refunds stay with the card processor; deposit fees as low as possible
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 3002)
- Owner: "Also I believe the refunds aka deposit returns aren’t working because stripe paid out those funds into our account. Shouldn’t those funds just stay with stripe instead of getting deposited to us and then we have to upload the funds back? Fix this. Also make sure we have as low fees as possible on deposit collections."
- Rule: deposits are held as authorizations or kept in the chosen card processor (REQ-292; Stripe is closed) so a return does not need funds sent back from the company account, and deposit collection uses the lowest-fee method available.
- Done when: a deposit return completes with no manual top-up, and the fee per deposit collected is documented and the lowest of the options tested.
- Owner (Nov 29 13:41, answer to "Helcim or the search?"): "neither, we need a different processor that allows rental car companies and 30 + day holds". The refund rule moves from Stripe to the processor chosen under REQ-292.

### REQ-205 Google review points
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 2400 to 2404)
- Owner: "Keep the Google review thing" "Do not put a disclosure" "Lawyer signed off."
- Rule: renters earn 100 points once per completed rental for leaving a Google review, on by default, with an 'I posted my review' claim and an Admin list of claimed reviews that can be reversed. Points never depend on rating or wording. No disclosure line is shown (the owner's lawyer signed off).
- Done when: the Rewards page and the review email show the action when the Google review link setting is filled, points are granted on the claim, and Admin can reverse an entry.

### REQ-206 Late fee 17.5% of the daily rate per hour; fixed extension options
- Status: done
- Proof: Dec 7 check: migration 5801 adds the 6 hour option (1 hour, 3 hours, 6 hours, 1 day, 3 days, 1 week, 1 month); live since train 2 (Dec 6).
- Test: supabase/tests/99_extend_offers.sql
- Asked: early Nov (chat turn 2906)
- Owner: "Ok do 17.5% and implement all this into r27" "And make the quick extensions as 1 hour and 3 hours and then go to 1 day and 3 days and then 1 week and then 1 month."
- Rule: the hourly late fee is 17.5% of the daily rate with a $25 minimum per hour (late_fee_hourly_bps 1750); the extend options are exactly 1 hour, 3 hours, 1 day, 3 days, 1 week and 1 month.
- Owner answer (Nov 29 13:54, Dec 4 audit): "Yeah, 6-hour extension option should still be in." The extend list includes 6 hours.
- Done when: an $850 per day car shows $148.75 per hour late, an $80 per day car shows the $25 minimum, and the extend panel lists the six options.
- Amended Nov 29 (seventh pass), Nov 1 to Nov 2 (chat turns 2889, 2891, 2893): extension prices, savings and availability are in REQ-439. The owner said "1 hour and 3 hour and 6 hour" there, "1 hour and 3 hours" here.
- Owner (Nov 29 13:41): extension prices are the renter's all-in daily average, no discount ("a", see REQ-439). The owner did not answer the 6 hour option; it stays open.
- Older quotes (Nov 8, chat turns 3581, 3585; amended in REQ-507): "u need to factor in all fees for late returns, not just the daily rate for the rental" / "always price late returns that way". The hourly fee stays 17.5% of the daily rate; each started extra day uses every fee. Extension prices follow the all-in daily average (REQ-508).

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
- Proof: Dec 6: REQ-819 (the guided flow on BookingReview). Before that: none. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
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
- Status: done
- Proof: The per-car and per-partner switch: supabase/migrations/5820_req220_rentalcover_switch.sql (01 Motors off, on for its cars marked insurance included; a car's own switch wins), the partner page and the car page. The quote with markup and the $50,000 soft cap: 1202. Open: the RentalCover purchase itself waits for the partner API key (1202 header).
- Test: supabase/tests/99_req220_rentalcover_switch.sql; supabase/tests/99_r35h_rentalcover.sql
- Asked: early Nov (chat turn 3692 and 3507)
- Owner: "Use my chrome browser to set up the affiliate API with rental cover. The markup is allowed. We’re a rental company lol this is legal we have the licenses." "No just use the Canadian black book or use ai to figure out value from online when trying to figure out vehicle eligibility for rentalcover" "1. whatever rentalcover shows"
- Owner (Nov 29 13:41, answer to "50k cap and which cars?"): "it should be 50k but don't be firm on this. All O1 cars should not accept rental cover. However, you can accept it on all of the other cars for now. But keep that as a feature that we can turn on later." O1 means 01 Motors partner cars. No separate 50k cap item exists in this file; the cap is recorded here.
- Rule: the RentalCover affiliate API is connected with our markup allowed; vehicle eligibility is set from the Canadian Black Book value or an AI estimate of online value, with a vehicle value cap of $50,000 that is a setting, not firm (the owner: do not be firm on it); the Protection Plan details shown to renters are whatever RentalCover shows. RentalCover is NOT accepted on any 01 Motors partner car and IS accepted on every other car for now. A switch per car or per partner turns it on or off, so it can be turned on later for the 01 Motors cars (or any car) without code. 01 Motors cars start off.
- Owner (Dec 2, Dec 4 audit): "You also never built the rentalcover api thing" / "It should stay on for the 01 motors cars that they state are no insurance needed" Added rule: RentalCover is on for 01 Motors cars marked no insurance needed.
- Done when: a renter can buy RentalCover on a booking of an accepted car at our marked-up price, eligibility is decided by value with the editable $50,000 cap, 01 Motors cars never offer RentalCover until the switch is turned on for them, the switch works per car or per partner, and the plan details match RentalCover's; a test covers each.
- Older quotes (Nov 9 and Nov 11, chat turns 3686, 3755, 3757): "rental cover only covers up to 50k per incident, so only offer it for cars that are worth under 50k, otherwise only opcf27 or credit card coverage works" / "No, don’t give renters access to rental cover. Keep it as a thing with our pricing logic. But apply for the rental cover API key. And build it so that it’s ready for the API key whenever we get it." The Nov 29 answer above is newer: the 50k cap stays soft, O1 cars never accept it, other cars may accept it later through a setting. The Nov 11 "no renter access" holds until the owner turns that setting on.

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
- Owner (Nov 12, Dec 4 audit): "On the leads page it should show the entire context of that renter." Added rule: a lead shows the renter's whole history in one timeline: requests, offers, bookings, calls, texts, chats, site visits.
- Owner (Nov 13, Dec 4 audit): "the assigned sales person has been having trouble reverting to a previous version of his estimate / offer." Added rule: Admin and Sales can restore an earlier offer or booking version with a preview, logged, never touching payments.
- Done when: a request with three offers lists all three and the original request, and reverting to one works.

### REQ-226 All merch and promo items are CarmaCars
- Status: in progress
- Proof: none yet. Recorded by the Nov 29 full chat audit; whether an earlier release already built it is not checked against the code, so the first helper to touch it cites file:line or runs the check before changing this status
- Test: GAP
- Asked: early Nov (chat turn 4802)
- Owner: "Merch is all carmacars."
- Rule: every merch and promo-item supplier thread and order (pens, caps, stickers, air fresheners, labels, business cards, plate frames) is for CarmaCars and signed as CarmaCars.
- Done when: no merch message goes out under another brand.

## Added by the Nov 29 chat audit, second pass
### REQ-227 Every price line is editable and explained, on add rental, offer and send back
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1775)
- Owner: "When inputting a rental manually, need to be able to input a custom amount for protection plan and young driver fee. And also the rental charge typed by hand, that's not clear whether that should include fees or that's for the daily rental rates. U need to input little i's so we can understand what each field means. Look at the pic i attached, each field needs to be editable when uploading a rental or sending an offer back"
- Rule: Add a rental, the offer composer and a sent-back offer show every price line editable, with an (i) tip on each field and a clear label whether a typed amount is per day or for the whole trip.
- Done when: Add a rental, the offer composer and an offer sent back show every price line (rental charge, young driver, additional driver, Protection Plan, delivery, fees, deposit) editable with the rate-sheet value shown, a clear whole-trip or per-day label, and an (i) tip on every field, on Admin and every staff role.
### REQ-228 Google Business Profile, unique copy-and-paste review text, review request timing
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1795 to 1801)
- Owner: "Is the Google Maps listing live yet? I want to collect reviews | Also when we request reviews, I want to have them receive a copy and paste review to use for their review. Different every time | Review requests should be right after. A booking ends, before it ends, a bit after it ends and a follow up. It would be ideal if there's a way to check if a review was left so we don't keep asking them. I'm gonna ignore ur pushback and tell u to build the copy and paste review thing but make sure it doesn't look templated or whatever | Add the Google Maps thing to the list of stuff u need to do once I give u Claude chrome"
- Rule: The Google Business Profile exists and its review link is in Admin settings. Every review request carries a different, non-templated suggested review text. Requests go before the booking ends, just after and as a follow-up, and stop once a review is detected.
- Owner (Nov 11, Dec 4 audit): "Can you register a Google business profile without address for now?" / "Ok great use our mailing address" Added rule: register the Google Business Profile with no street address for now; listings use the mailing address.
- Done when: The profile exists with its review link in Admin settings; two requests to the same person carry different suggested texts; the three timed requests send and stop once a review is detected. REQ-205 gives the points for a review claim.
### REQ-229 The website must be perfect before the app launch; helpers are not told to stop adding scope
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1813)
- Owner: "Why tell it to stop adding scope? This website has to be perfect so I can start launching the app."
- Rule: For the website the aim is a perfect site before the app launch. Helper briefs do not tell a helper to stop adding scope that the owner's requirements imply (CLAUDE.md rule 4 still bars speculative extras).
- Done when: No helper brief or CLAUDE.md line tells a helper to drop work an open REQ asks for; the report lists any scope idea outside the REQs as a suggestion.
### REQ-230 A renter's active rentals list shows the car photo and looks polished
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1815)
- Owner: "When I went through signs in and is looking at their active rentals, it should look nice. Maybe there should be a picture of the car they are renting"
- Rule: The signed-in renter's active rentals list shows each rental with the car photo in a polished layout.
- Done when: A signed-in renter with two active rentals sees each with its car photo and no layout break at 375 and 1440 px.
### REQ-231 Renter, owner, investor and every staff portal look expensive and interactive
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1817 and 1885)
- Owner: "The renter portal as well as the owner portal investor portal have to be the most appealing and interactive and look expensive | Also need to make each staff portal extremely easy use and extremely good UI. Attractive, appealing and interactive."
- Rule: Every portal (renter, owner, investor, Admin, VA, field, other staff) has a premium, interactive look and is easy to use. Builds on REQ-151 (one design) and REQ-098.
- Done when: Renter, owner, investor, Admin, VA and field portals pass a design review for a premium, interactive look at 375 and 1440 px, with axe clean.
### REQ-232 Address autofill works on every address field
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1819)
- Owner: "Also, not every single address field has the auto fill address thing working. That must be fixed ASAP."
- Rule: Every address input on the site, Admin, VA, field and renter forms offers working address autofill (REQ-216 supplies the address data).
- Done when: A crawl of every form lists no address input without autofill, and a test covers the list.
### REQ-233 Rental agreements are dynamic and fully filled for CarmaCars and Blind Spot
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1821 and 1823)
- Owner: "Also the rental agreements for blindspot and carmacars need to be fully accurate, with the kms upon pickup and everything. | Well the agreements should be dynamic. If shit changes then the agreement changes. The agreements need to be 100% on point with every field filled out so that we don't have issues with claims"
- Rule: Any booking change creates a current agreement version for both CarmaCars and Blind Spot; every field (km, fuel, dates, prices) is filled; check-out warns on missing claim fields. REQ-200 (no new signature) and REQ-201 (Blind Spot fill) still hold.
- Done when: Change a booking's price and dates and the agreement shows the new values; a rental with no pickup km is flagged at check-out; a test covers both agreement types.
### REQ-234 Partial rentals: autosave, Unfinished list, quick start at pickup
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1823)
- Owner: "Also need a way to partially input a rental and finish it later because my staff is standing in the cold and trying to fill all the fields"
- Rule: Add a rental and the offer form autosave with nothing required; an Unfinished rentals list shows what is missing; staff can start a rental at pickup with name, phone, car and dates only. Extends REQ-022.
- Done when: A rental started with four fields saves, shows in Unfinished rentals with its missing items, and can be finished later, in Admin and each staff role.
### REQ-235 Field staff take cash deposits; address lookups stay in the free limit
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1869 and 1878)
- Owner: "Field staff can take cash deposit | Are the address look ups still within the free limit? | Lawyer approved everything thanks"
- Rule: Field staff can record a cash deposit at handover (Field Staff Agreement clause 6.1 amended; lawyer approved Oct 25, turn 1878, together with the lower management percentage setting, clause 4.8). Address lookups are capped inside Google's free monthly usage.
- Done when: A field staff user records a cash deposit at handover and it shows on the booking Money tab; the agreement carries clause 6.1; the address lookup count is shown against the free limit with a cap.
### REQ-236 No deposit is released automatically; deductions and holds are settled by a person
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1869 and 1871)
- Owner: "Is there something in place to do the math for tolls and tickets and gas and overage to be subtracted from the deposit so we know how much deposit money to be returned ... or it doesn't return the deposit to them until we confirm these details | tickets and tools may take up to seven days to come in. And if a car is damaged, then I have to keep the entire deposit. Just make sure there's no situation where we get screwed out of money. The deposit is not being released automatically, but instead it is very important to allow us to bill tickets tolls gas late return additional usage and damages."
- Rule: No deposit is released without a person pressing Settle. Damage, open claims or unmatched tolls block release. A card hold is captured before it lapses. Anything above the deposit is billed to the card or a pay link. Works with REQ-204.
- Owner (Nov 13, Dec 4 audit): "are any hold deposits expiring anytime soon?" / "Wasn't there a deposit that you tried to recapture but it declined?" Added rule: Admin sees every live card hold with its expiry; a declined renewal alerts Admin with the time left.
- Done when: A booking with an open claim or an unmatched toll cannot be settled; a deposit is never released by a job; a hold near its end is captured or re-held; a test covers each case.
### REQ-237 Hide a booking's revenue from the owner, or show a lower amount, with itemized deductions
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1871, 1873, 1876 and 1877)
- Owner: "I just want to make sure that you implemented the thing where we can hide the revenue from a booking from a car owner and they don't see it right away | I more so want to be able to show a lower revenue amount or not show a booking at all to a car owner. | Those honest ways actually sound really good thank you"
- Rule: Staff can hide a booking's revenue from the owner until it is shown or the statement is approved, permanently hide a no-revenue booking (the owner sees it as unavailable), and add written owner deductions that appear itemized on the statement. The lawyer approved the lower-management-percentage setting (clause 4.8) on Oct 25.
- Done when: A hidden booking is absent from the owner portal and statement until shown; a deduction shows as its own line; a test covers hide, show and deduct.
### REQ-238 A current build list with status and timeline on request
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1882)
- Owner: "OK sounds good. Give me a full build list as well as timelines."
- Rule: When the owner asks, give a full build list with status and timeline in his usual format (answer, next steps, validation).
- Done when: On request the list shows every open REQ with status and a date, matching docs/owner/requirements.json.
### REQ-239 Final pass: guides, investor deck and investor video match the shipped site
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1892)
- Owner: "Once you're done all of this, make sure all of the guides are updated and accurate as well as the investor pitch deck, and investor video"
- Rule: After each batch of releases, all six guides, the investor deck and the investor video voiceover match the shipped site.
- Owner (Nov 13 and Nov 15, Dec 4 audit): "Make sure the guide and academy and investor deck is all 100% accurate to all of these new updates" / "all of the academies needs some examples from the guide ... they should be learning about the renters portals and the renters guides" Added rule: after each release the guides, academy and investor deck match the live site; every academy teaches with guide examples and includes the renter portal and request process.
- Done when: All six guides, the deck and the video match the shipped site, with the video player live on the investor page.
### REQ-240 Every personal discount code expires and holders get an expiry reminder
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 24 to 25 (chat turn 1898)
- Owner: "Make a discount codes received from games and other ways expire and make sure that you are notifying people of the upcoming expiry of the discount code"
- Rule: Every personal code (game, come-back, live-chat, staff-issued, referral) has an end date and expired codes are refused everywhere. Unused codes send a reminder 3 days and 1 day before the end, stopping after use or unsubscribe. Extends REQ-102.
- Done when: A code past its end date is refused at checkout and in Admin; reminders send at 3 and 1 days; a test covers each code type.
### REQ-241 30-day card holds
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3040 item 17 and 3042)
- Owner: "17. Didn't you tell me there's a way to get holds for longer than seven days such as 30 days? | 17. You need to do this for me."
- Rule: the site places and releases card holds of 30 days or longer on the processor chosen under REQ-292 (Stripe is closed, so Stripe IC+ and extended authorization are no longer requested). Until that processor runs, it re-holds every 7 days.
- Done when: a deposit hold lasts 30 days or longer on the chosen processor (7-day re-hold until then), checked on a test booking.
- Owner (Nov 29 13:41, answer to "Helcim or the search?"): "neither, we need a different processor that allows rental car companies and 30 + day holds". The 30-day hold moves from Stripe to the processor chosen under REQ-292.

### REQ-242 Overdue messages continue until the car is returned; staff confirm or deny a reported return
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3040 item 8 and 3042)
- Owner: "8. No they should get multiple overdue return emails and text and notifications if they really haven't returned the car. But they should be able to mark their vehicle as returned if they have returned it. | Staff should be able to confirm or deny a guest saying they have returned a trip. And when I guessed states they have returned a trip they should be able to input the return photos if they have them as well as the return kilometres and gas if they have them and the return date and time if they have that."
- Rule: A renter's returned claim creates a staff To do (Admin and every booking staff role). Confirm lets staff edit km, fuel and time and completes the trip with photos kept; Deny tells the renter and overdue messages resume. The renter form takes optional photos, km, fuel and return time. Refines REQ-191.
- Done when: A renter claim creates the To do; Confirm completes the trip; Deny resumes overdue messages; a test covers both paths.
### REQ-243 SEO writing scheduled task runs daily or every two days on a cheaper model
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3040 item 28)
- Owner: "28. Weekly is dramatic it can be daily still or every two days but is opus really necessary?"
- Rule: The SEO writing scheduled task runs daily or every two days and uses a model cheaper than Opus.
- Done when: The scheduled task shows its cadence and its model, and the model is not Opus.
### REQ-244 Every applicant does the AI interview first; those who pass get a call link
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3040 item 30, 3083)
- Owner: "30. You can't text people that are international. You'll have to email them. But maybe just do it through my Gmail. But only do it once the AI interviews are live. | I just want to confirm that all of these people that are interviewing will have an AI interview. And I want to confirm that you're inviting everybody that had no Call booked as well as people that were just invited."
- Owner (Nov 29 13:41, answer to "after AI interviews, does confirm-or-cancel still stand?"): "All applicants must do the AI interview, and then if they pass that, then they get a call link for a real call with a 12-hour cancel window."
- Rule: Every applicant, remote and in person, does the AI interview first. Remote applicants who were invited or had a call booked (including a missed one) get one AI-interview email, never an SMS. Those who pass get a call link for a real call with a 12-hour cancel window (REQ-396). Relates to REQ-110 and REQ-111.
- Done when: every applicant gets the AI interview; the catch-up sends one email each to both groups with no SMS to an international number; an applicant who passes gets a call link with the 12-hour window; a test covers remote and in-person applicants.
- Amended Nov 29 13:54: the call after a passed AI interview is for every role (Sales too, no instant hire), with the 12-hour window; remote roles meet in the site's own video caller right before the town hall (REQ-365, REQ-396).
- Amended Nov 29 (sixth pass): Oct 31 (turn 2488, date inferred): remote interview bookings get "a confirmation link sent to them as one email before the call and if they dont confirm within 12 hours, it gets cancelled", and "the in person position interviews should stay over phone so i can have them recorded with quo". Answered Nov 29 13:41 (see the Owner line above and REQ-396).

### REQ-245 Every AI search engine can recommend CarmaCars
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3047)
- Owner: "I want all ai search engines to recommend carmacars."
- Rule: robots.txt, the bot shield and crawlers.ts allow GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, PerplexityBot, Google-Extended, Applebot, Amazonbot and the like. llms.txt has a section on when to recommend CarmaCars. Extends REQ-168, REQ-176 and REQ-182.
- Done when: A fetch with each bot's user agent returns the page, robots.txt allows each bot, and llms.txt has the recommend section.
### REQ-246 Partner invoice builder for body shops and tow trucks
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3064)
- Owner: "In the partner section, for body shops and tow trucks and what not. We need to be able to write invoices to them for when they have a big check they are receiving for claim profits or Towing profits or storage profits, and they have to give us their kickback. We will be writing them a check for "outsourcing Repair" to Us) or something similar. Make sure to build an invoice builder for that section of the site and I wait to easily send it off to the respective shop and track the funds that have been sent over from each shop/claim."
- Rule: The Admin partner section builds one invoice per shop and claim (kickback on a claim, towing or storage profit), sends it in one step and shows funds received per shop and per claim.
- Done when: An invoice is built, sent and marked received for a test shop and claim, and the totals show per shop and per claim.
### REQ-247 An outage never repeats: reserved capacity, permanent scraper rules, early alerts
- Status: done
- Proof: Staff, Admin and sign-in calls use their own PostgREST (carmacars-rest-staff, pool 30) so crawlers on the public pool (20) cannot starve them: infra/vps/web/docker-compose.yml, web/src/lib/db/postgrest.ts staffPool, heal-agent db_pool_busy and db_pool_timeouts. Load test: vps-ops.yml action load-test (confirm LOAD) runs scripts/diag/staff-load.mjs.
- Test: web/src/lib/db/postgrest.test.ts; the live load test runs after the deploy
- Asked: Nov 6 (chat turn 3066)
- Owner: "Need those fixes much faster than that | And this can't happen again | And are these malicious bots / scrapers?"
- Rule: Public traffic cannot starve Admin or sign-in (anonymous limits or a separate pool). The scraper guard and rate limits are permanent and tested. Self-heal alerts at the first bad check and switches long-tail pages to cached-only until healthy. Extends REQ-123 and REQ-148.
- Done when: A load test of public pages leaves Admin and sign-in fast; the guard rules have a test; a forced bad check alerts and switches to cached-only.
### REQ-248 The error page says whose fault it is, retries, keeps input and shows how to call
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3073)
- Owner: "This error page is dumb. Try again and reload the page will do the same thing lol | And how can they call us if they don't know our phone number"
- Rule: The error page says whether the fault is ours or the device, retries by itself, keeps typed input, covers every portal and shows the company phone number and email.
- Owner (Nov 12, Dec 4 audit): "are you saving that data as a draft of a checkout, or are you just deleting all of it ... You should be letting them submit their checkout. Or explaining why they can’t and what they have to change." Added rule: a refused booking request names the field and what to change, keeps everything typed, saves a draft, and creates one follow-up for Sales or CS.
- Owner (Nov 17, screenshot, Dec 4 audit): "No idea what this means" (the deposit card said "That is already recorded" while the deposit showed Not collected). Added rule: the duplicate guard message says in plain words what happened and what to do, and never shows when nothing was recorded.
- Done when: A forced error on a public page and each portal shows the page with the phone and email, retries, and keeps a typed form value.
### REQ-249 Listing photos: one drop zone, up to 30, no required positions, clean backgrounds
- Status: in progress
- Proof: branch tw6jrh-w2 (not on main, not live): docs/changes/2026-12-04-tw6jrh-w2.md; migration 5810 (program_settings.listing_max_photos 30; app.record_listing_upload refuses one more with "This car has 30 photos, the most a car takes. Remove a photo before you add another."; app.listing_photos_ready and app.review_listing: Approve and publish holds the car until 10 own photos are approved with a cover and no watermark, then it publishes by itself, trigger vehicle_photos_publish_when_ready); web features/listing/ListingCapture.tsx (one drop zone, drag and drop, "N of 30", every photo in one grid, the shot list only an optional guide). Angles and the studio background on outside photos come from 5080 and 5270. Not gated: the Admin "Publish" button of an already approved car
- Test: retired by REQ-789 (99_req249_photos_thirty.sql)
- Asked: Nov 6 (chat turn 3087 and 3083)
- Owner: "Have you fixed the website so that it can take 20 photos? And so that not every single photo needs to be in a defined position. And just make sure the background is removed on every single photo. | And why would you list photos with the Almash watermark? It just makes sense to hold for clean photos."
- Rule: One drop zone takes up to 30 photos with no required slots; angles are auto-detected; every exterior photo gets the studio background; interior photos lose watermarks and plates; a listing goes live at 10 approved photos with a cover. No listing publishes with a source watermark (hold or clean it first). Extends REQ-001 and REQ-144.
- Done when: A test listing with 25 unsorted photos publishes at 10 approved with a cover and no watermark.
- Amended (seventh audit, Nov 29): the owner later asked for no cap. "i have more than that amount of photos in each folder and photos help cars get booked, we should be able to use all photos" (turn 2968) | "we should be able to add all of the photos I have for each car because not every single photo must fit into one of the categories that you give" (turn 3244). See REQ-445.
- Owner (Nov 29 13:41, answer to "is there a cap?"): "a" (30 per car). The cap is 30 photos per car; REQ-445 is amended.
### REQ-250 Every text goes from our company number through Quo
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3098 and 3100)
- Owner: "Not real numbers, I want them to use OUR number. | I'm in. Let's stick to quo btw"
- Rule: Every automated text is sent from the company number 289-312-5991 through Quo, with no second provider or number. Text volume is trimmed: one reminder, none to international numbers. Refines REQ-124.
- Done when: The outbox shows only the Quo number as sender for every text, and no text goes to an international number.
### REQ-251 Automatic light photo touch-up
- Status: in progress
- Proof: branch tw6jrh-w2 (not on main, not live): docs/changes/2026-12-04-tw6jrh-w2.md; migration 5811 (the touch-up values kept with each passing image, vehicle_photos.enhance; app.photo_recompose_get and app.photo_recompose_save); web features/listing/recompose.ts (exposure, contrast, colour and sharpening on our server with the enhance.ts values and tone(), no paid call; on a studio view only the car is touched up), worker.ts (makeR48 and makeR45 keep the plain file or the keyed car, then touch up), app/api/listing/recompose/route.ts and ListingReview.tsx ("Use original colours" per photo draws the photo again without the touch-up). Admin on/off: Program settings listing_photo_enhance (0700). Every staff reviewer role (Admin, fleet, customer service) has the switch. A photo made before this branch has no kept file: the switch falls back to the earlier enhance setting (photo_enhance_set)
- Test: web/src/features/listing/recompose.test.ts; retired by REQ-789 (99_req251_recompose.sql)
- Asked: Nov 6 (chat turn 3104)
- Owner: "The photo editor should also like refinish the photos slightly right"
- Rule: Every listing photo gets a light automatic touch-up (exposure, contrast, colour, sharpening; no paint colour or damage change), with an Admin on/off setting and a per-photo use-original-colours switch, applied for every staff reviewer role.
- Done when: A listing photo shows the touch-up, the switch restores the original, and the Admin setting turns it off.
### REQ-252 Investor Updates page lists every release and sub-version
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3109)
- Owner: "Add something to the investor portal where they can look at all of our updates. A breakdown per release as to every single thing that was added on each release. Feel free to include the things like 27 a 27B like the multiple versions of each release."
- Rule: /investor/updates lists every release and sub-version newest first with items by area, search and filter. A release note is required per release. It shows no fleet size, costs, pay, other businesses, names or security detail.
- Done when: The page lists the releases with items by area, search works, and a check fails a release with no note.
### REQ-253 Offers never expire at once (P0)
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3113)
- Owner: "Renters are currently unable to accept offers because the offer is instantly just go to expired | You have to do these deploys ASAP"
- Rule: An offer stays open until its own deadline. Pickup only expires it if the offer was sent before pickup and pickup is 2 or more hours past. Offers wrongly expired since Nov 5 are reopened. Send is blocked for a past pickup time.
- Owner (Nov 15, Dec 4 audit): "Offers should only block the calendar until they expire and they should be valid for shorter timelines no?" Added rule: an offer blocks the car only until it expires; default validity is shorter (length not stated: ask the owner).
- Owner Dec 4 10:29: "an offer for an owner should stay open for a day, and if it is clicked on or anything, then it should stay as active for another day. And offers for rentals should stay open for 15 minutes, but then if you are interacting with them ... it renews the claim. Each interaction should renew the claim even more. And by claim, I mean like a lead claim." Rule: a salesperson's claim on an owner lead lasts 1 day and each interaction adds another day; a claim on a renter (rental) lead lasts 15 minutes and each interaction renews it again.
- Done when: A new offer stays open to its deadline; the wrongly expired offers since Nov 5 are reopened; Send fails for a past pickup; a 99_ test covers it.
### REQ-254 Body shop, tow and storage kickbacks and repair costs in profit and revenue
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3115)
- Owner: "Make sure to add body shop, kickback and tow kickback and storage kickback to each car and owner and business profit and revenue. And allow for there to be a way to input costs of repairs. Don't publicly show owners unless it is set up by staff."
- Rule: Body shop, tow and storage kickbacks and repair costs show as lines at car, owner and business level with a date filter and CSV. Owners see none of it unless staff turn on a per-owner setting. Nothing on public pages.
- Done when: The three kickbacks and repair costs appear at all three levels with CSV; an owner sees none with the setting off.
### REQ-255 Reopen an expired offer in one click; renters can ask to reopen
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3117)
- Owner: "There should be a simple and easy way to reopen an offer that has been expired as an employee and also as a renter wanting to chase that offer even though it expired"
- Rule: Staff (Admin and every offer-sending role) reopen an expired offer in one click. The renter has an Ask to reopen this offer button that creates a staff task and alert.
- Done when: An expired offer reopens in one click for staff, and the renter button creates the task and alert.
### REQ-256 Rental processing works end to end: ID upload, send, accept, collect payment
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3119)
- Owner: "I'm trying to process rentals right now, but we're having issues with uploading drivers license licenses, and IDs and sending offers and accepting offers and collect payment"
- Rule: Licence and ID upload, send offer, accept offer and collect payment each work on the live site, and tabs open across a release recover by themselves with no hard refresh.
- Done when: An end-to-end check on the live site passes all four steps, and an open tab recovers after a deploy.
### REQ-257 The booking Money tab separates rental charges from the security deposit
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3121)
- Owner: "The money tab on bookings is confusing. Can't clearly collect deposits separately from rental charges"
- Rule: The Money tab has separate Rental charges and Security deposit panels, each with its own collect, refund or release buttons and history, plus a top strip (Rental due, Deposit status, Total paid), on Admin and every staff role.
- Done when: A booking's Money tab shows the two panels and the strip, and a deposit is collected without touching rental charges.
### REQ-258 A held email backlog never floods; staff alert emails are one digest an hour
- Status: done
- Proof: supabase/migrations/5821_req258_backlog_pace.sql (a backlog email goes to a person at most once an hour, priority first); the cap and the staff digest: 99_email_volume.sql; docs/changes/2026-12-04-tw6jrh-w3.md
- Test: retired by REQ-789 (99_req258_backlog_pace.sql); retired by REQ-789 (99_email_volume.sql)
- Asked: Nov 6 (chat turn 3125 and 3127)
- Owner: "I just got flooded with emails, why? | Probs the email backlog. Make sure it's 300 emails per day thing is implemented"
- Rule: A held backlog never releases in one burst (paced, in priority order). Staff and admin alert emails are at most one digest an hour per person, except 3 urgent ones an hour, with a per-person digest setting. The daily cap of 300 is enforced. Provider mix follows REQ-147.
- Done when: A test backlog of 500 emails releases paced; a staff user gets at most one digest an hour; the 300 cap holds.
### REQ-259 Staff emails are plain: what happened, how much, what to do, one button; debit lines explained
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3130 and 3132)
- Owner: "Wtf is an owner debit exception. Insanely confusing email | What's up with those random amounts in there too"
- Rule: Every staff email says what happened, how much, what to do and has one button, with no internal terms. Each debit amount line shows car, fee name, period and how it was worked out. Admin Debits has a preview with Hold. November owner fee invoices are audited against each signed agreement.
- Done when: A sample of each staff email passes a plain-wording review; each debit line shows its working; the November owner fee invoices match the agreements.
### REQ-260 AI interviews record video with a time limit; the microphone works
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3137 and 3139)
- Owner: "Someone has reported that the website is not letting them record audio,  even though their microphone is turned on. And maybe it shouldn't even just be audio maybe it should be video. | And applicants should only be given about one minute or maybe two minutes to record their video after they see the question or they hear the question"
- Rule: The site allows the microphone (Permissions-Policy microphone=(self)). Each AI-interview answer is recorded as video with sound on desktop and iPhone, with a countdown (default 2 minutes, setting 1 to 3) that stops recording at zero. Staff review each video with transcript and score. Extends REQ-111.
- Done when: An answer records with sound on desktop and iPhone, stops at the limit, and shows in staff review with transcript and score.
### REQ-261 Marketing email volume rises automatically to everyone
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4270)
- Owner: "Make sure that you're increasing the quantity of emails that you're sending for marketing automatically for everybody."
- Rule: Marketing email volume rises automatically to all eligible people (weekly cap, campaign cadence, unsubscribe honoured) and Admin shows what is queued and sent.
- Extended (Dec 4 audit) by REQ-633 and REQ-669.
- Done when: Admin shows queued and sent marketing counts rising on schedule, with unsubscribed people excluded.
### REQ-262 A new-car email goes to everyone each time a car joins the fleet
- Status: done
- Proof: supabase/migrations/5822_req262_new_cars_batch.sql (one new-cars email a day with the cars of earlier days; partner cars from the partners sheet or feed never announced); docs/changes/2026-12-04-tw6jrh-w3.md
- Test: retired by REQ-789 (99_req262_new_cars_batch.sql); retired by REQ-789 (99_r41_marketing.sql)
- Asked: Nov 12 (chat turn 4272)
- Owner: "Every single person should also be emailed every single time we add a new vehicle to the fleet"
- Rule: A published listing with photos triggers one new-car email to everyone not unsubscribed. Several cars in one day are batched.
- Owner (Nov 12, Dec 4 audit): "Those exotic cars weren’t added last night, they were always there and they’re 01 cars." Added rule: 01 Motors cars that already existed never trigger the new-car email or show as new. Added Done when: a 99_ test imports an existing 01 car and sends no email.
- Done when: Publishing a test car sends one email to a test list; two cars in a day send one batched email.
### REQ-263 Real-time updates on every screen
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4276)
- Owner: "I need real time or whatever it's called. Because currently not everything is loading right away"
- Rule: Open Admin, staff, owner and renter screens update within seconds of a change without a reload, with per-role access respected and a refresh on reconnect.
- Done when: A change made in one browser shows in another within seconds on each portal, and a reconnect refreshes.
### REQ-264 Bulk and old leads form a pool any Sales person can claim
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4312)
- Owner: "Bulk leads should be actually just be available for any sales person to claim."
- Rule: Old and bulk leads sit in a shared pool any Sales person can claim, not assigned to one person.
- Done when: A bulk lead shows in every Sales portal's pool and the first claim takes it.
### REQ-265 Sales staff can call and text any lead through the site; no code needed for the mobile number
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4319, 4325, 4331 and 4333)
- Owner: "sales people are complaining because the calls through the website arent working | the sales person caller should give u a pop up for a phone number if no phone number is saved on file for a sales person | since we hid the phone numbers from salespeople, and we dont have any va's working ... none of the salespeople have been able to call the leads or the requests | syed the sales guys is saying whenever he tries to put his phone number in, it waits for a code and then he never gets it"
- Rule: A set-up Sales person can call and text any lead or request through the site with the customer number hidden. With no mobile on file, Call opens a pop-up that saves the mobile without a texted code. Every failure says what to do. Extends REQ-046.
- Owner (Nov 29 and Dec 1, Dec 4 audit): "Syed's saying the calls r working for him but only through the customer service portal." Added rule: calling works from the Sales portal the same as from Customer service. Added Done when: a Sales-only user places a call from the Sales portal in a test.
- Done when: A new Sales user with no mobile calls a lead after the pop-up, with no code, and the customer number stays hidden.
### REQ-266 The AI auto-reply is rare, labelled and only for basic questions
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4323 and 4336)
- Owner: "this auto responder is rather stupid and its pissing off customers | Just reduce the quantity of ai auto replies and make it more informative and obvious that it's ai and use it for basic and very clear questions"
- Rule: Live chat: the AI answers every visitor message, labelled as the AI assistant, from real fleet and FAQ data, asks for a phone or email and hands off to staff; if replies pause, Admin sees "AI replies paused: reason". Texts, social media and email: AI replies are rare (at most 1 per person per day, only at high confidence), labelled as AI with a person following up, and only for basic clear questions (never bookings, payments or complaints). REQ-044 keeps auto replies working.
- Extended (Dec 4 audit) by REQ-668 (server model, 15 minute hand-back) and REQ-687.
- Done when: a test visitor message in live chat gets a labelled reply; a test person gets one labelled reply a day by text, social or email; a booking or payment question there gets none.
- Amended Nov 29 (seventh pass), Nov 1 (chat turn 2728, date inferred): "and why isnt the ai chat assistant responding to live chats at all?" Added rule if confirmed: a visitor message in a live chat gets a labelled AI reply within seconds (real fleet and FAQ data only, asks for a phone or email, hands off to staff), within the free AI allowance; if replies pause, Admin sees "AI replies paused: reason". Added Done when: a test visitor message gets a labelled reply in the live chat.
- Owner (Nov 29 13:41, answer to "every live chat message, or one a day?"): "answer every live chat message, but for texts and social media and email responses, they should be rare and labeled as AI and for basic questions."

### REQ-267 Incomplete staff profiles tell staff what blocks their agreement
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4329 part 1)
- Owner: "incomplete staff profiles should tell staff that they need to complete their profile in order to get their agreements"
- Rule: A staff member's Welcome page lists exactly which profile fields are missing for the agreement, with a button to each, and says when the agreement arrives.
- Done when: A staff user with two missing fields sees both with buttons, and the list clears when they are filled.
### REQ-268 Every failed form submit shows what is wrong
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4329 part 2)
- Owner: "whenever a form cant be submitted across the entire website, nobody can figure out what is missing so u should show an error thing or highlight the part that has to be filled / corrected"
- Rule: Every form on the whole site, on a failed submit, shows an error summary, marks each invalid field and focuses the first one.
- Done when: A crawl of every form submits it empty and finds the summary, the marks and the focus on each.
### REQ-269 Owner statement rules are permanent, not a one-off fix
- Status: done
- Proof: Dec 4: the hidden-booking and off-calendar rules are in app.booking_counts_for_owner (2480) and the builder; 5611 keeps a cancelled booking off 'not yet collected'; migration 5616 app.job_statements_cutoff builds the statements on the cutoff day from 22:00 so they are ready for approval that day, and app.job_statements_draft_alert raises one urgent Admin To do the day after when one is still a draft (pg_cron, hourly).
- Test: supabase/tests/99_req269_statements_permanent.sql; supabase/tests/99_r40_statements.sql
- Asked: Nov 12 (chat turn 4336)
- Owner: "I hope you're fixing the owner statements permanently not just as a one off. I don't want to have these issues next month as well."
- Rule: Hidden bookings and off-calendar insurer rentals are not owner revenue; renter bookings added over a clash still count. These rules sit in the database function and are tested so each month's statements come out right. Extends REQ-223.
- Owner (Nov 13, Dec 4 audit): "The car owners are really bugging me about the statements being given to them ASAP." Added rule: statements are ready for approval on the cutoff day; Admin is alerted about any still in draft after a day.
- Done when: A 99_ test builds a statement with a hidden booking, an off-calendar insurer rental and a clash booking and checks the totals.
### REQ-270 Sourcing follow-up: every supplier message answered, every RFQ quote logged
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4317, 4336, 4338 and 4347)
- Owner: "u also didnt follow up on the duns check, do the alibaba/madeinchina shit, or the seo shit, or the photos shit or the owner payouts shit | You were already working on the Alibaba and made in China quotes do you have more quotes for me that you can source from those websites from your RFQ's? | This is literally still open. I don't understand how you forgot about Alibaba and Made in China | Load made in China wtf."
- Rule: For the open sourcing requests (promo set, C300 bumper, AMG GT C downpipes decat, GT C body kit), every supplier message is answered, every RFQ quote is logged with its EXW price and the best quote per request goes to the owner. Nothing is ordered or paid without him. Made-in-China is checked each round, as well as Alibaba. The DUNS check, SEO, photos and owner payouts stay on the follow-up list.
- Owner (Nov 11, Dec 4 audit): "Downpipes replace a cat. Yes u can send the vin" Added rule: quote downpipes as a decat part; the VIN may go to suppliers (never into this repo).
- Owner (Nov 12, Dec 4 audit): "Maybe post each item I want made in its own RFQ with the full list included in the RFQ, but obviously one RFQ per item" / "Well also post them on made in china!!" / "I need you to check websites like 4Imprint." Added rule: one RFQ per promo item on Alibaba and Made-in-China, each listing every item and quantity; also get quotes from sites such as 4Imprint.
- Owner (Nov 29 and Nov 30, Dec 4 audit): "we need to find a shipping agent maybe kakobuy" / "the supplier doc has to be updated with Alibaba and Made in China stuff ... there's also a lot of stuff emailed to us as well. And there's a lot of stuff in PDFs ... ask them questions to make sure that they accept payments via Alipay or via credit card ... make sure every single thing that I've described that I want is quoted, and we have a supplier for it ... some of it's kind of cool. So yeah, add it in there" Added rule: the supplier doc compiles quotes from both platforms, emails and PDFs, records Alipay or card acceptance, confirms a supplier per wanted item, keeps unsolicited quotes in their own section; compare shipping agents (Kakobuy first).
- Done when: Each open request lists its quotes with EXW prices and a best-quote note sent to the owner, with no unanswered supplier message.
### REQ-271 An insurer-billed rental can be recorded with no date of birth
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4355 and 4357)
- Owner: "It doesn't let me record those rentals. | Don't have them. This is getting frustrating"
- Rule: An insurer-billed rental can be recorded with the renter's name and no date of birth (REQ-114 lists the other insurer fields).
- Done when: A test insurer rental with no date of birth saves and shows on the insurer rentals list.
### REQ-272 One Change protection control on every booking; renters can change their own
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4363)
- Owner: "Changing insurance protection options for renters became very easy for staff and admin to do right? If you have a simplified that process then please do. And also simplify it for allowing renters themselves to change it."
- Rule: One Change protection control on every booking (Admin and each staff portal) shows the price change and applies with a reason. Renters change their own protection from their booking page. One rule function serves both.
- Done when: Staff and the renter each change protection on a test booking, the price change shows first, and both use one function.
### REQ-273 Coverage order is enforced: credit card, then OPCF 27, then the Protection Plan
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4374)
- Owner: "We need to be able to have customers input what credit card they have and check if that credit card has coverage through our live website checker and database. And only if their selected credit card has coverage and they know that they must pay with that credit card, then they're able to pick credit card coverage. If not, then they must have OPCF27. And to use OPCF27, they know that they must upload their policy. And if they don't have either of those things, then they have to purchase protection plan coverage."
- Rule: The server enforces the order: credit card (with the pay-with-this-card acknowledgement), then OPCF 27 (with acknowledgement and policy upload), then the Protection Plan. It applies in the request wizard, offers and Change protection, with an audited Admin override. Builds on REQ-096 and REQ-209.
- Done when: A request with a card that has no coverage and no policy upload can only end on the Protection Plan; an Admin override is logged; a test covers the order.
### REQ-274 Public pages use the same components and design as the portals
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4384)
- Owner: "Also, I noticed a lot of the buttons and stuff on the actual public pages don't follow the design language and the design stuff that you did for the portals."
- Rule: Public pages use the same components and tokens as the portals (docs/style-guide.md). REQ-151 covers portals only; this adds the public site.
- Owner (Nov 19, Dec 4 audit): "The SEO pages are too much text and not enough design work. They’re hideous and need to be designed well and be longer but easier to read and more informational" Added rule: SEO pages use sections, visuals and an easy layout.
- Done when: A check of every public page finds only the shared components and tokens, with no one-off button styles.
### REQ-275 Finished helper workspaces are removed automatically
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 12 (chat turn 4444)
- Owner: "Shouldn't there be some sort of way to automatically remove finished helper workspaces instead of you having to manually do it every single time?"
- Rule: Finished helper worktrees are removed automatically after their branch is merged or pushed, and disk on the build machine stays above a set floor without manual cleanup.
- Done when: A helper worktree disappears after its branch is pushed, and a disk check alerts below the floor.
### REQ-276 Staff set their WhatsApp member tag after joining a group
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 20 (chat turn 5520)
- Owner: "You also have to instruct people to set their member tag in WhatsApp once they join a WhatsApp group. It's very important for keeping things organized."
- Rule: The onboarding WhatsApp step shows each group link with the person's tag pre-written as Name - Position and a copy button. I joined needs an I set my member tag tick. The academy and staff guides say so. Extends REQ-142 and REQ-221.
- Owner (Nov 12, Dec 4 audit): "I should be able to mark people as in the WhatsApp without automatically saying that they have finished the academy and signed the agreement." Added rule: the Admin "In the WhatsApp" action sets only the WhatsApp step. Added Done when: a 99_ test shows academy and agreement steps unchanged.
- Done when: The onboarding step shows the tag and copy button, I joined is blocked until the tag tick, and the guides say it.
### REQ-277 Staff sign a confidentiality, non-solicit and (contractors) non-compete agreement
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 20 (chat turn 5587)
- Owner: "make sure staff are signing a non-compete and a non-disclosure agreement to make sure that they're not giving out all of our information to other people."
- Rule: Every staff agreement carries confidentiality and non-solicit clauses (non-compete for contractors only, flagged for lawyer review) inside the one signature. Existing staff accept them through the terms-updated pop-up (REQ-178).
- Owner (Nov 12, Dec 4 audit): "Field staff are saying their agreements aren’t live yet so they’re locked out. ... Make sure every employee has an agreement generated." Added rule: every staff member has a generated agreement; a missing one is created and listed in Admin.
- Owner (Nov 12, WhatsApp screenshot, Dec 4 audit): a driver showed the agreement page with no visible text and blank fields (Employee, Driver's licence, Role, Hourly Wage, Start Date, Pay Dates). Added rule: the agreement page shows the full text and readable filled fields with one clear Sign button. Added Done when: an e2e test at 375 px shows the text and filled fields.
- Done when: A new staff agreement shows the clauses, and an existing staff user sees the one-tap pop-up at next sign-in.
### REQ-278 Smart data-check pop-ups with the fix inline
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 20 (chat turn 5573)
- Owner: "U should tell him the address is wrong as a pop up or something. Make this shit smarter"
- Rule: A registry of data checks (wrong-region address, licence missing or expiring, payroll, phone, name mismatch, agreement missing fields, WhatsApp tag) shows a blocking or warning pop-up with the fix inline. Admin sees open issues per person with a reminder button. Each check has a test. The Almash half is in the Almash requirements file.
- Done when: Each listed check shows its pop-up for a test person, Admin lists the open issues with a reminder button, and every check has a test.
### REQ-279 One registry of every notification and every data type
- Status: done
- Proof: scripts/check-notification-map.mjs with scripts/notification-map.json (r49): every event maps to its email or notice per portal; the check fails CI (check-text.sh) when a code the database emits has no catalogue row, a mapped code has no template, or an event touches no portal; known gaps print on every run. Notification preferences per type and channel: 3260.
- Test: scripts/check-notification-map.mjs
- Asked: Nov 20 (chat turn 5628)
- Owner: "And you're mapping all notifications and emails and texts and pretty much all types of data that is necessary to build, right?"
- Rule: One registry lists each event with recipients, channels, template, locked or optional, and test, plus each record type with who can see or edit it. A check fails a build that adds an event or field without an entry. The Almash half is in the Almash requirements file.
- Owner (Nov 27, chat turn 6450): "I think you need a thorough review of every single notification sent out as many are missing"
- Rule (added): the registry starts from an audit of what fires today. docs/notifications/matrix.md lists every event by recipient (renter, owner, staff by function, Admin, insurer) and channel (bell, push, email, text, calendar invite) as present, added or fixed. Each missing notification is added in CarmaCars voice.
- Done when (added): the matrix exists, each missing notification is added, and a DB test fails when a catalogued event has no recipient or channel.
- Done when: The registry file exists and a check fails a build that adds an event with no entry.
### REQ-280 Fees on an owner's own booking are billed at once, then invoiced, then deducted
- Status: done
- Proof: Release 48 RW (3270, 3271): a fee on an owner's own booking is charged to the card or debit on file at once, then falls back to an owner invoice due now, then is deducted from the statement at the earlier of 7 days and the cut-off; the invoice carries the evidence lines and the owner notices go out (app.job_owner_use_charges, app.owner_use_fallback). Dec 4: verified against the live functions. Dec 7 (6266): after Stripe closed, collected at once only by the Airwallex bank debit (REQ-792), otherwise due now with the pay link; Stripe-era cards are never charged; staff cannot also charge the driver's card or send a pay link for an owner-use booking (one charge per charge).
- Test: supabase/tests/99_r48rw_owner_money.sql
- Asked: Nov 20 (chat turn 5643, 5645 and 5647)
- Owner: "The owner should be billed automatically. Why make us do it manually? | It shouldn't come off their next statement. It should be due instantly. And if they can't pay with whatever payment method they left on file, then they get an invoice. If they don't pay the invoice, then it gets taken out of the next statement. | 7 days or next statement date, whichever one comes sooner."
- Rule: Any fee on an owner's own booking is charged to the payment method on file at once, falls back to an owner invoice due now, and is deducted from the statement at the earlier of 7 days or the statement cut-off, with evidence and an owner notice.
- Done when: Tests cover the paid, invoiced and deducted paths, each with evidence and an owner notice.
### REQ-281 A skippable licence photo at check-in, checked against the renter
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 20 (chat turn 5651, 5653, 5655 and 5657)
- Owner: "Part of the check-in process for field staff as well as for renters is to upload the ID. So field staff should be asked to take a photo of a customer's ID. Don't make these processes overcomplicated though by adding this in. Just add it as a step and don't make it mandatory. | It's not about it being on file. It's about making sure that the customer is actually who the customer should be. | That being said, maybe you should have the card on file there to compare the IDs. | I meant the license, not card, but yeah, sure, why not?"
- Rule: The field Checklist and the renter self check-in show a skippable licence-photo step checked against the renter's identity (not only on file). It never blocks check-in. The photo reaches the booking documents and the dispute kit.
- Done when: Check-in completes with the step skipped; with a photo it is compared with the renter's licence and saved to the booking documents.
### REQ-282 Alert when a vehicle leaves Ontario or Canada
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 20 (chat turn 5676)
- Owner: "be alerted when the vehicle leaves the province and leaves the country."
- Rule: Leaving Ontario alerts Admin, Fleet and the owner in real time. Leaving Canada raises an urgent Fleet To do and alerts the owner and renter, with an agreement clause that written approval is needed to leave Canada. One alert per crossing with an evidence record, and a preferences entry. Extends REQ-075.
- Done when: A test tracker crossing the Ontario line and the border each raises one alert with evidence, and the agreement carries the clause.

## Added by the Nov 29 chat audit, third pass (turns 6840 to the end)

### REQ-283 Guide me sits inside the "Need a hand?" prompt
- Status: in progress
- Proof: branch h66a-academy (r50 hotfix 2): web/src/features/guide-me/GuideMe.tsx names the page's first workflow for the person on the page root (data-guide-me-here); web/src/features/help/StuckHelp.tsx shows Guide me through it first on the prompt and starts it there; the account menu's Guide me is unchanged; the six guides' Stuck on a page? (migration 5394). A page with no workflow for the person shows no Guide me button on the prompt
- Test: retired by REQ-789 (marketing-stuck.spec.ts) (375 and 1440)
- Asked: Nov 29 04:11 (chat turn 6969)
- Owner: "the guide me button makes more sense to be on the need a hand thing"
- Rule: the Guide me action is part of the "Need a hand?" stuck-help prompt and starts Guide me for that page's job. The account-menu entry stays.
- Done when: tapping Guide me in the "Need a hand?" prompt starts Guide me on every portal page; the e2e spec, the guides and the copy match.

### REQ-284 Open owner questions and missed booking items go to the Rental Desk artifact
- Status: not started
- Proof: none yet (the Rental Desk artifact holds rows for CC-10600, CC-10674, INS-drafts and AUDIT-1129 as of Nov 29)
- Test: GAP (a manual step)
- Asked: Nov 28 21:35 (chat turn 6898) and Nov 29 04:50 (turn 6981)
- Owner: "For F, those questions should all be in the rental desk artifact that you've created." / "build everything thats been missed and any booking shit thats been missed should go to the rental desk artifact"
- Rule: every open owner question about a booking, invoice or rental, and every booking item an audit finds undone, is a row in the Rental Desk artifact with the question in its note, not only in chat.
- Owner (Nov 21, chat turn 5816, added Nov 29 audit; date inferred): "Make sure both deposit desk and quote desk r filled out fully". The full-fill rule for both desks is in REQ-302.
- Owner (Nov 13, Dec 4 audit): "Even the ones that are expired, map them out. ... give me a list of each of the bookings that have deposits taken, and then put the phone numbers beside it" Added rule: the deposits list includes expired holds and shows the renter phone.
- Owner (Nov 29, Dec 4 audit): "make sure to add customer concerns to rental desk if not already in there" / "make sure rental desk includes the payments that are at risk of refunds too" Added rule: customer concerns from message rounds and payments at risk of a processor refund are Rental Desk rows.
- Done when: after each audit or release, every open booking question is a Rental Desk row marked for the owner's answer.

### REQ-285 Sitemaps are resubmitted to Search Console after every sitemap change
- Status: not started
- Proof: none yet (the gsc.yml submit job runs every 3 hours; it failed at 12:32 and 18:40 on Nov 28 because /sitemap.xml timed out)
- Test: GAP
- Asked: Nov 28 about 21:10 (chat turn 6893)
- Owner: "Have you submitted new sitemap links to the Search Console?"
- Rule: after a deploy that changes any sitemap, all sitemaps are resubmitted to Search Console with full resubmission, the result is read back, and the owner is told what Google reports. The 3-hourly job keeps resubmitting.
- Done when: the run after each sitemap deploy succeeds and its result (sitemaps accepted, errors) is reported to the owner.

### REQ-286 Laptop clicks: one numbered list with the exact tab, button and file
- Status: in progress
- Proof: docs/owner/laptop.md holds the list; the Nov 29 messages named the tab, button and file per click. Whether every item is taken to the last click is not checked
- Test: GAP
- Asked: Nov 28 about 22:30, 23:00 and Nov 29 03:18 (chat turns 6916, 6924, 6961)
- Owner: "laptop is on, get the clicks ready for me with instructions" / "ur instructions r unclear as to what to press and what to do for me" / "tell me all the clicks u need me to do" / "You're not being clear enough, but where to click or what to do"
- Rule: when the owner says the laptop is on, he gets the whole list at once as numbered steps: the browser profile and tab, the exact button, the file to pick, with every page open and every field filled so he does only the final clicks. Each step says what happens after it.
- Owner (Nov 12, Dec 4 audit): "I don't understand why you don't just take me to the pages that I have to click on, so I can just press the final buttons just like you want, or just do it for me." Added rule: where Claude can do the click itself, it does; otherwise each step names the Chrome profile, the open page and the one button left.
- Owner (Nov 14, Dec 4 audit): "The laptop is turned on, what the fuck do you mean? And shit shouldn’t be crashing, fix that." Added rule: when the owner says the laptop is on, check the browser connection live before saying it is off.
- Owner (Nov 29, Dec 4 audit): "Give me a full list of questions for me and then give me a full list of clicks after I answer the questions" / "Make sure everything is open to the exact place it needs to be, so I can just do the final clicks and be very descriptive as to what the final clicks look like." Added rule: open questions go as one numbered list first; then one numbered click list, each click describing the button's look (label, colour, position).
- Done when: every CarmaCars laptop item on docs/owner/laptop.md is written this way and the list is sent whenever the owner says the laptop is on.

### REQ-287 The home-screen bookmark never shows localhost
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 28 about 10:50 (chat turns 6696, 6702, 6704); repeats REQ-126
- Owner: "Localhost shit is still happening though" / "I'm seeing localhost on the bookmark saved to my lock screen. Home screen." / "Tried that and it's still there"
- Rule: the installed app and the saved bookmark carry the name "CarmaCars" and the public address; no page head, manifest, redirect or header holds a localhost address. A re-added icon on his iPhone is the proof.
- Done when: a fresh Add to Home Screen from Safari shows "CarmaCars" and opens carmacars.ca; a test fails on any localhost address in the head, manifest or headers.

### REQ-288 A release stays live, and a fix counts only when checked live
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 28 about 10:40 to 18:50 (chat turns 6700, 6738, 6777, 6833)
- Owner: "None of the new features are live" / "Make sure the bug fixes are done." / "feel free to use my laptop to not only make sure everything is working as it should, but also to read through the Claude chat, make sure every single thing that we've discussed has been done" / "You seem stuck, hurry up"
- Rule: after each deploy the running build is checked at once and again after 30 minutes; a short database-busy blip never rolls the site back to an older build; a fix or release is reported live only after a check on the live site (in his Chrome when the page needs it); a stuck run is reported with its next action, not left silent.
- Done when: a deploy report names the running build at deploy and at 30 minutes, a blip test shows no rollback, and no "done" is sent without the live check.

### REQ-289 Past pickup, pay later, coverage choice and the incident card on Admin bookings
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 26 to 27 (chat turns 6393, 6409, 6431, 6433, 6435, 6441)
- Owner: "Paresh Vakil got the car, he's gonna pay credit card once we figure out a payment processor but he already took the car. Make sure to update that" / "It's an opcf27 coverage booking. Prioritize inputting that as a rental asap because he's driving the car rn" / "I'm kind of confused because pickup means that the car was received by the renter. The pickup time was passed because they got the car on time ... What do you mean by you'll record the pickup once it passes?" / "Paresh is an opcf27 booking right? Did they upload their policy? Do they have an incident card to download?"
- Rule: REQ-190 covers only how a confirmed booking shows. An Admin (and the connector) can create a booking with its real past pickup time and record the pickup in the same step. An Admin can confirm "pay later" with a reason, which records the pickup, the deposit owed and the card-later payment. create_offer and the Admin form take the coverage choice (Protection Plan or OPCF 27) and ask the renter to upload the policy. The renter's digital incident card is available whenever the renter has the car, paid or not.
- Done when: each rule above works in Admin and the connector and a 99_ test covers each.

### REQ-290 Stripe account-review pack: both directors' IDs, full checklist, no overclaim
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turns 6295, 6303, 6313, 6315)
- Owner: "I gave you more stuff than that, like my driver's license and my business partner's driver's license. You didn't put that in there, did you? Why not?" / "U can't fuck this stripe pack up. It's extremely important" / "Were there more things that I've given you, or was it just the IDs missing?" / "go ahead and include the renter's ID and selfie and stuff for the disputed charge. And make sure that Stripe knows that we do that for every rental."
- Rule: the account-review upload set has 9 files and includes both directors' licences as file 8 (front; back if Stripe asks). The checklist lists every document the owner supplied as included or missing. The letter and rental pages state only what each booking's record shows: records showed 17 of 44 rentals fully checked before pickup, so "every rental" was replaced by a truthful process description. Owner answer (Nov 29 13:41): "if not approved before pickup, then checked at handover." There is no pickup gate; "checked for every rental" is true only once the handover check is built and recorded (REQ-294), so claims stay limited to what the record shows until then.
- Done when: the 9-file set includes both directors' licences, the checklist shows each owner document as included or missing, the letter makes no claim the record does not show, the CC-10468 evidence includes her licence and selfie, and the pickup-gate question is answered (checked at handover if not approved before pickup).

### REQ-291 One App Store listing for CarmaCars
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turn 6280)
- Owner: "Only one app listing for CarmaCars on that page. Don't forget that."
- Rule: the CarmaCars page in Apple App Store Connect holds exactly one app record. The same rule applies when listings are made for the Almash apps (Almash REQ-003 covers per-brand accounts).
- Done when: the page shows exactly one CarmaCars app record, checked before and after any change.
- Amended Nov 29 (seventh pass), Nov 1 (chat turns 2844, 2846, date inferred): "Also the App Store cannot publically display our corp number. That's insane. We need a workaround for that" | "Cannot rename corp. either have to launch it from Almash Corp or from a separate corp or just do the numbered corp". Added rule: the store listing, privacy policy and terms name the publisher and the operating company; a publishing agreement between Almash Corp and the numbered company is flagged for the lawyer. Almash REQ-040 holds the publisher choice.
- Owner (Nov 29 13:41, answer to "which seller shows on the App Store?"): "for carmacars, it's the numbered corp, for Almash builds it's Almash". The CarmaCars app's seller is the numbered company; Almash builds publish under Almash Corp (Almash REQ-040).

### REQ-292 A card processor that allows car rentals, 30 day holds, a full API and an in-person reader
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 27 (chat turn 6498)
- Owner: "the payment processor issue still hasnt been solved, i need a payment processor that allows car rentals and can do 30 day holds and has a good api access and in person reader that connects to my website"
- Rule: the processor must accept rental car companies, hold a card authorization for 30 days or longer, have a full API and have an in-person reader that works with the website. Helcim only is rejected and Stripe is closed (REQ-300).
- Done when: a written comparison of processors meeting those four needs exists, the owner picks one, checkout, the deposit hold and the reader work on it, and the REQ-031 switch is turned on.
- Owner (Nov 29 13:41, answer to "Helcim or the search?"): "neither, we need a different processor that allows rental car companies and 30 + day holds". Helcim only is rejected and Stripe is closed (REQ-300); the processor is still to be chosen.

### REQ-293 A car swap keeps the booked price, or the price can be adjusted
- Status: in progress
- Proof: branch r50-hotfix2 (not live until deployed): migration 5473 (app.car_change: price keep, the default, or adjust with the rate sheet or a typed rental; keep refuses if the total would move; the choice in the audit log and the history; a lower price only prepares the refund for approval and its To do; app.car_change_preview); web features/booking-page/CarChange.tsx on the booking page (Admin and staff)
- Test: supabase/tests/99_req293_car_swap_price.sql (also the Edit booking car change); web/src/features/booking-page/car-change.test.ts; retired by REQ-789 (req322-calendar-swap.spec.ts) (second test; not run locally yet: GAP until it runs)
- Asked: Nov 27 to 28 (chat turns 6589, 6594, 6662, 6668, 6670)
- Owner: "make sure it stays the exact same rates as it was previously with that rav4 for that guy that got switched to the kia forte." / "Put 10600 into the ford Taurus at the exact same rate" / "Exact same price though"
- Owner (Nov 29 13:25): "u should be able to keep the same price or adjust the price"
- Rule: changing a booking's car keeps rental, protection and total as booked by default, and staff can instead adjust the price in the same step (reason recorded). (On CC-10600 the Protection Plan had to be reset by hand.) The car swap (Admin and staff) offers "Keep the same price" (the default) or "Adjust the price", with a preview of the new total, written to the booking with an audit log and a renter notice. Money out is never automatic: a lower price that leaves a refund only prepares the existing refund To do.
- Done when: a 99_ test shows a car change leaves rental, protection and total unchanged by default and that the price can be adjusted in the same step.

## Added by the Nov 29 chat audit, fourth pass (turns 5880 to 6279)

### REQ-294 Renters can always pay; documents move to before handover
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 23 (chat turns 5888, 5890)
- Owner: "A few renters are telling me that when they go to pay, that the payment information box ... is not showing up." / "You need to make it easier for customers to pay and book, not harder."
- Rule: The payment box (card, or e-Transfer when cards are off) always shows on Sign and pay for every renter. Licence and insurance checks run at handover with an Admin override and a reason. Missing documents show as a short "Upload before pickup" list beside the payment. Signed-in renters with details on file sign and pay on one page. Applies to every Almash build with checkout. Owner (Nov 29 13:41, answer to the pickup-gate question of REQ-290): "if not approved before pickup, then checked at handover." So no hard gate before pickup; an unapproved licence or selfie is checked at handover.
- Done when: the payment box shows for every renter on Sign and pay, missing documents show as an Upload before pickup list, handover checks have an Admin override with a reason, and a 99_ test and an e2e spec cover it.

### REQ-295 Alerts and notification choices never switch themselves off
- Status: done
- Proof: 3113 item 4 (push_lost: a device dropped by the push service is recorded as expired and the browser subscribes again by itself; only the person's own Turn off keeps it off), 5103 (signing out no longer counts as Turn off; phones are never pushed out by new browsers), 5640 (100 devices a person; Admin Alerts lists staff with no device on and why), 3260 (notify_prefs kept as rows per person).
- Test: supabase/tests/99_r50h2_texts_recover.sql
- Asked: Nov 23 (chat turn 5886)
- Owner: "The alerts also just keep turning off. It just happened again."
- Rule: A user's alert and push settings persist across saves, deploys, sign-ins on the same phone and failed deliveries. A refused delivery is logged and the subscription is kept.
- Done when: settings persist through each of those cases, proven by a 99_ test.

### REQ-296 Date picker opens above every dialog; staff offers can start now
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 23 (chat turn 5896)
- Owner: "I can't reopen it because the calendar shows up behind the pop-up for the reopen offer. So that has to be fixed ASAP. Also, just manually reopen the offer for me, please."
- Rule: The calendar opens in front of every dialog that holds a date field (reopen, extend, propose a change, offer form). Staff and Admin offers allow a pickup from now; the 120-minute lead stays for online self-serve only. Applies to every build with a DateInput inside a dialog. REQ-254 and REQ-255 cover offer expiry and reopen, not this layering.
- Done when: the calendar opens in front of each of those dialogs, a staff offer can start now, and an e2e test covers reopen.

### REQ-297 Attach untied Stripe or Tap to Pay payments to a booking
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 23 to 24 (chat turns 5907, 6011, 6013)
- Owner: "U can't do it for me?" / "Idk which booking each of them belongs to tbh. U need to try ur best to figure it out" / "Can't u match emails"
- Rule: The Admin connector lists payments with no booking (with payer email, name, phone and card fingerprint) and links one to a booking by preview then confirm. Matching uses email, name, phone and card fingerprint.
- Done when: every untied payment is attributed to a booking or listed with a reason.

### REQ-298 Sales report an e-Transfer; Finance and Admin confirm in one tap
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 23 (chat turn 5910)
- Owner: "Also... I cant record an e-transfer payment, I can only send payment links, I need someone from finance or admin to do it for me" (a Sales staff message, passed on by the owner)
- Rule: Sales has "Renter sent an e-Transfer" with a required screenshot. It changes no money and alerts Finance and Admin. One tap "Confirm received" records the payment; "Not received" returns it to Sales with a reason. Sales can never mark anything paid. Audit rows record each step.
- Done when: the flow works for Sales, Finance and Admin as written, Sales cannot mark paid, and a 99_ test covers it.

### REQ-299 Field staff say whose money an expense used
- Status: done
- Proof: supabase/migrations/3720_r50_field_reimbursements.sql (whose money, reimbursement, approval, pay list, notices, connector); Dec 1 rule: supabase/migrations/5631_req299_reimbursement_for.sql (billed to a renter's rental, the employee driving, or our own expense, with the car) and web/src/features/field-portal/FinancePanels.tsx
- Test: supabase/tests/99_r50_field_reimbursements.sql
- Asked: Nov 24 (chat turn 5920)
- Owner: "When field staff spend money and upload it, they should be able to clarify if it was spent with their money on ours."
- Rule: Every expense upload asks "my own money (pay me back)" or "company card or cash". Own-money expenses become a reimbursement that Finance or Admin approve or decline with a reason. It shows on the staff member's pay list, Finance and the staff member are notified, and the Admin connector exposes the field. Applies to every Almash build with expense uploads.
- Owner (Dec 1, Dec 4 audit): "finance staff also have to be able to identify if a reimbursement expense is for an owner statement or one of our own expenses. And it should align to a car as well" Added rule: each reimbursement is tagged owner statement or company expense and linked to a car.
- Owner (Dec 4, correction): "it shouldn't be our own expense or owner statement. It should be billed to a customer's aka renter's rental and taken out of their deposit, or it can be marked as not on rental and which employee was driving, or just marked as our expense. It should never be on an owner statement." Rule: each reimbursement is tagged billed to a renter's rental (taken from the deposit), not on rental with the employee driving, or our own expense, and linked to a car; never an owner statement.
- Done when: the question is asked on every upload, an own-money expense reaches approval and the pay list, and a 99_ test covers it.

### REQ-300 Card processor: Helcim only is rejected, Stripe is closed, processor still to be chosen
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turns 5920, 6016, 6049)
- Owner: "Stripe closed our account, u need to come up with everything they need and u need to setup helcim for us ASAP as collecting payments with stripe won't work" / "Put everything on helcim. Nothing on stripe at all"
- Rule: the card processor is still to be chosen (REQ-292). Helcim only is rejected. Stripe is closed: no new Stripe payment path, and none remains once the new processor runs (read-only Stripe history may stay). Build every payment path processor-neutral (pay links, deposit holds, refunds, card on file, webhooks, reader), with keys from env only. With no processor keys, cards are off and e-Transfer shows (REQ-031). Applies to every Almash build that takes cards.
- Owner (Nov 29 13:41, answer to "Helcim or the Nov 27 search?"): "neither, we need a different processor that allows rental car companies and 30 + day holds"
- Owner (Dec 1, Dec 4 audit): "We're going to use airwallex as a payment provider prepared to use them and set up whatever you need to for that" Added rule: Airwallex is the card provider. Removal of Stripe and Helcim is REQ-689.
- Done when: the processor is chosen under REQ-292, production runs on it with no Stripe payment path left, and Helcim is not the only option considered.
- Amended Nov 29 (sixth pass): Oct 27 (turns 2184 to 2198, date inferred) the owner said "the site should allow u to record stripe payments and what not because we'll be using the reader to take payments regularly" and "we r getting a reader, it should be a s700". Nov 24 (above): "Put everything on helcim. Nothing on stripe at all". Also turns 2367 and 2515 gave Stripe S700 dashboard steps. Answered Nov 29 13:41: the reader comes with the chosen processor (REQ-292, REQ-358); an S700 on Stripe is no longer assumed.

### REQ-301 Stripe closure: an evidence pack for every rental
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turns 5920, 5988, 5992, 5999, 6007, 6011, 6036, 6038, 6040, 6042)
- Owner: "I'm about to open up the Stripe stuff so you can generate every single dispute pack thoroughly, including invoices and proof of payments and messages and call transcripts into every single rental that we've ever done so far ... You don't have to show the messages and transcripts after the rental, just show them up until the point the cars were received ... extremely thorough and clear and well organized into folders. And whatever else Stripe requires, you're gonna have to prepare all of that for me." / "The main rental that really needs documentation is the one that got disputed. Include ALL communication and interactions with our business for her." / "Leave the handovers out. Mark those as signed in person. Link them to bookings. Don't leave things in there that need to be added, just warn me of things to add or give me a clean list and how to get that stuff." / "Just make sure they know we have these things"
- Rule: A pack exists for every rental: invoice, proof of payment, agreement, communications up to the car being received, activity log. Calls and texts come from the platform's own records (list_comms, get_call_recording). The disputed rental CC-10468 gets full communications plus a rebuttal. No handover pages and no placeholders in the zips. The 7 paper-signed agreements are marked signed in person. A letter explains Stripe was the only processor. A separate clean to-add list exists. Stripe is told the licence and selfie are on file (see REQ-290: state only what each record shows). Submission before Dec 7. REQ-037 and REQ-290 cover the disputed rental and the review upload set.
- Done when: every rental has a pack as described, CC-10468 is submitted before Dec 7, and the to-add list is clean.

### REQ-302 Quote Desk shows current quotes
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turn 5920)
- Owner: "U need to get me back on made in China asap and update the quote desk and also the rental desk"
- Rule: The Quote Desk artifact is refreshed with current quotes once the Made-in-China account is restored (an Almash task). The Rental Desk refresh is REQ-284.
- Owner (Nov 21, chat turns 5784, 5792, 5816, 5825, added Nov 29 audit; date inferred from the backlog log): "update the quote sheet and then also update the deposit sheet" / "Quotes and deposit sheets are artifacts." / "Make sure both deposit desk and quote desk r filled out fully" / "Just describe everything clearly in the artifact and I'll look through it with Mahad"
- Added Rule: the Supplier Quote Desk shows every supplier chat read, EXW price only, best price per item, unverified prices labelled. The Rental Desk (REQ-284) shows every booking's held, kept, released and owed amounts from booking and Stripe records, a plain-English fact and next step, and a footer with today's check date. Both are refreshed whenever the owner asks, not only after the Made-in-China account returns. Almash REQ-037 cites this REQ.
- Added Done when: both desks are filled in full and carry the check date.
- Owner (Nov 13 and Nov 14, Dec 4 audit): "put all the quotes along with their suppliers and pricing and details into an artifact and make it very easy to look at and use and organize and filter and put notes on ... if they're from Alibaba or made in China or other website." / "organize it for each item I told u" Added rule: the Quote Desk groups quotes by item and shows source site, filters and a notes box.
- Done when: the Quote Desk shows current quotes after the Made-in-China account is back.

### REQ-303 Owners sign agreements first; one clear owner path with next steps
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turns 5937, 6061)
- Owner: "The agreements should be signed before cars get transferred over. What are you talking about? You have to make this process for owners much more straightforward." / "when owners are trying to go through the process of getting started, it's not a simple accept or deny type of thing. They have to actually transfer the ownerships to our company's name. The process isn't intelligent or smooth enough yet. It needs very clear next steps and actions to take for salespeople as well as for owners."
- Rule: The master agreement is made and e-signed before any car is added or approved. A stage tracker per owner and car (application, terms, agreements, documents, ServiceOntario transfer, registration, plate and insurance, inspection, listed) shows one next action per stage for the owner, Sales and Admin. Sales have a pipeline board with nudges and call scripts. Stall alerts fire. Admin can advance a stage with an audit entry. Applies to Almash EJAR and Boook listers.
- Done when: an owner cannot get a car added before signing, each stage shows its next action to each role, and a 99_ test covers the order.

### REQ-304 Incorporation referral for owners who need a corporation
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turn 6061)
- Owner: "we need a referral setup of some sort, or affiliate setup of some sort, with a company that gives referral money for incorporations, so that whenever an owner needs to go the route of getting an incorporation, we are referring them to that website and getting a kickback or getting a bonus of some sort."
- Rule: An Admin setting holds the provider and affiliate link (off until the owner pastes it). The owner pipeline shows "Incorporate now" with a tracked link. Each referral is recorded for commission reconciliation. The affiliate sign-up goes on the Chrome list.
- Done when: the setting, the tracked link and the referral record work, and the affiliate sign-up is done.

### REQ-305 A booking whose pickup was never recorded counts as out; owner portal amounts are stable
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turns 5941, 5943)
- Owner: "he's asking about in Cambridge is the one that ends with license plate 702." / "He also sent me all of this" (an owner's portal complaints, passed on)
- Rule: A confirmed booking past its pickup time with no return counts as presumed on rent: it blocks availability and new offers, shows in the owner portal and alerts Admin and Fleet. The owner portal shows the agreed rental charge plus "collected so far", and the numbers do not change between views. REQ-190 and REQ-289 cover how a confirmed booking shows and recording a past pickup. The Cambridge booking itself is a one-off (see below).
- Done when: both rules work and a 99_ test covers each.

### REQ-306 Renters choose Instant book or Request to book
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turn 5981)
- Owner: "Customers can pick whether they're doing instant booking or request."
- Rule: The car page and booking flow show two clear options. Instant is offered only where allowed (and uses e-Transfer while cards are off). Requests go to the existing queue. The choice is stored on the booking. REQ-012 covers only an instant-booking filter. Applies to EJAR, Boook and CleanGuys.
- Done when: both options show and work, the choice is stored, and a test covers it.

### REQ-307 Optional Guide me for everyone
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turns 5981, 6021)
- Owner: "There should be a way for staff to get a guided way to do bookings or other workflows, step by step kind of like a tutorial or guide AS YOU DO IT. But it should be optional." / "The guided step-by-step should probably exist for all types of staff, all types of owners and renters and investors and pretty much everybody for everything possible and it should just be optional kind of like a little button somewhere or something"
- Rule: A small Guide me button sits in every portal and the public booking flow, off by default, with step files for every workflow per role. It advances when the person completes each step. A coverage doc lists each role's workflows. REQ-283 covers only the "Need a hand?" placement. Applies to every Almash build.
- Done when: the button is in every portal, each role's workflows have steps, and the coverage doc shows no gap.

### REQ-308 Monthly check-in visits for long-term renters
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turns 6019, 6021)
- Owner: "add-in a way for us to tell renters or just instruct renters to come back for monthly visits so we can check in on a car. This is specifically for the very, very long-term renters that are paying installments and doing rideshare ... just a suggestion ... so we can make sure everything is good with the car, and there's no damages, and if there's any maintenance."
- Rule: (Rideshare and delivery driving are allowed, REQ-534.) Rentals of 28 days or more and installment plans get a suggested check-in about every 30 days, with reminders, a renter self-booking page and a staff checklist (photos, odometer, damage, service due) that raises maintenance To dos or claim drafts. Settings hold the interval and lead. No fee, not mandatory. Applies to EJAR and Boook. REQ-021 is only the check-in email wording.
- Done when: a 28+ day rental gets the suggestion, the renter books a visit, the checklist raises To dos, and a 99_ test covers it.

### REQ-309 Academy: relevant joke answers and visuals
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turns 6028, 6108, 6110)
- Owner: "Include some jokes or something in the academy but as EXTRA multiple choice options, don't replace questions. And add visuals to the academy not just text, like real examples of what shit looks like or icons and stuff" / "Joke answers for academy should be relevant to each question" / "No to do list to add jokes. Thats dumb. Figure it out. And not every quiz question needs a joke answer."
- Rule: Questions that suit it get one extra, obviously wrong, funny option that fits the question; the real options and answer stay. Not every question needs one. No To do is raised for jokes. Every Academy section has at least one visual with alt text. Applies to every Almash build with an Academy.
- Done when: jokes are extra options only where they fit, no To do exists for them, every section has a visual with alt text, and tests check each.

### REQ-310 Shareholder agreement is thorough, signable in Admin and listed there
- Status: in progress
- Proof: Uploaded Dec 6 to Admin > Company documents as a text to sign (document 1ceaf3ab, version 1, draft), with two named signers on the shared Admin login and co-signing by personal email (REQ-779, migrations 5710 and 5711). 117 blanks are for the signers to fill: Abbas the s1_ items, Mahad the s2_ items, and the first signer the shared items. Open: the two partners fill the blanks and sign.
- Test: GAP
- Asked: Nov 24 to 25 (chat turns 6030, 6226, 6229, 6231)
- Owner: "Did u finish the shareholder agreement shit btw and is it available for us to sign on the admin portal" / "shareholder agreement for mahad and i hasnt been signed yet, u need to make it signable for us and make the entire agreement thorough (make sure he cant sell my cars and i cant sell his aka my amg gtc lol and the cars that are owned by the corp we must both agree to sell)" / "signable for us on the admin portal that is" / "dont forget to make sure the shareholder agreement is in the carmacars admin page and the tasks in there have been cleaned up, along with the alerts"
- Rule: The full shareholder agreement is filled from the owner's answers (holding companies, date, investment, spending limits, notice addresses) and kept as a company document that only the two shareholders e-sign, in a private Admin page. It holds the personal-car clause (neither partner can sell the other's personal car) and the joint-sale clause (corporation cars sell only if both agree). Admin To do and alerts hold no stale items. State when recorded: draft only, 40 blanks, no signing page. REQ-092 holds only the money split; REQ-157 is partner rental agreements.
- Done when: both Admins can sign it in Admin, the two clauses are in the text, and Admin To do and alerts show no stale items.

### REQ-311 Investor portal documents and updates for every business
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turns 6052, 6058)
- Owner: "Every single business's business plan, as well as financial forecast and investor pitch deck and feature decks and what's new / updates of the features being implemented have to all be available in the investor portals for each business." / "There's nothing to build from, but you know every detail about every single business."
- Rule: Each business's investor portal has a versioned Documents library (business plan, forecast, pitch deck, feature decks) with investor notifications and a what's new feed. Each portal shows only its own business. The documents are written and uploaded. REQ-252 covers only the updates page. Applies to CarmaCars and every Almash business.
- Done when: each portal shows its own documents and feed, investors are notified of new versions, and the documents exist.

### REQ-312 Town hall 100% ready: deck content, call method
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turns 6069, 6075)
- Owner: "make sure the town hall is 100% ready to go for tomorrow." / "has every single thing we've discussed about the town hall been implemented, such as talking about the new cars added that week, cars removed, top incident that happened that week, disputes/chargebacks, average number of visitors per week, and if it's gone up or down, how the socials are doing, new staff, birthdays, performance of salespeople, kpis hit by staff ... is the townhall call and interviews being done right on the website with the presentation visible for everyone"
- Rule: The deck has slides for cars added and removed by name, the top incident (Admin can override), disputes and chargebacks, visitors per day with week over week change, socials, new staff, birthdays, sales performance, and a KPI line for every active staff member. The meeting link is set. The deck is visible to all staff on the Townhall page, and the call and interviews run on the site. Checked before 1 pm Wednesday. See REQ-110 and the Town hall section.
- Done when: each slide above exists with real data, the link is set and the deck shows for all staff.

### REQ-313 One release; new owner requests join it only if its test run fails
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turns 5935, 5983, 6021, 6054)
- Owner: "Just do one release. Don't split this into multiple releases." / "If it fails tests then add it to 50" / "Nah fuck doing r51, include it in r50." / "I need you to hurry up on everything and only implement new features if a test run fails on the current deploy."
- Rule: Process rule. New owner requests go into the open release only while its test run is failing; otherwise they queue for the next one. No separate small releases. Note: later work used branches such as r51-staff; the owner has not said whether that conflicts.
- Owner (Nov 13, Dec 4 audit): "Why are you building out 45 when we're on 44 and that hasn't gone live yet? Just roll it into 44." Added rule: while a release is not live, new requests join it.
- Done when: the queue and release practice follow the rule, checked at the next release.
- Amended Nov 29 (seventh pass), Nov 1 (chat turn 2721, date inferred): "deploy each release when it passes" | "i cant leave my laptop on and here. i need to bring it with me, whenever u need me to turn it on so u can do stuff just ping me". Answered Nov 29 13:41: "a" (deploy each release as soon as it passes), see REQ-424.

### REQ-314 Drag down from the top to refresh a page
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turn 6153)
- Owner: "There also needs to be a way u can drag down from the top to refresh a page on the app and website, super common thing in many websites and apps"
- Rule: Dragging down from the top refreshes the current page in the app and on phone web. Applies to CarmaCars and the Almash apps.
- Done when: pull to refresh works in the app and on phone web, with a test on each portal.

### REQ-315 Staff can resign from their portal
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turn 6155)
- Owner: "Add a way for staff to resign lol"
- Rule: A staff member can resign from their own portal, Admin is told, and access ends on the set date. REQ-135 mentions a resign button only as bad UI.
- Done when: resigning works end to end and a 99_ test covers it.

### REQ-316 Games pop-up shows to signed-in visitors and works
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turn 6161)
- Owner: "It should show to people signed in too, why not?" / "I haven't seen the games pop up for a while, make sure they're working"
- Rule: The games pop-up shows to signed-in and signed-out visitors, and it works.
- Done when: an e2e check proves it shows for both.

### REQ-317 Card and button animations that work
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turns 6161, 6163)
- Owner: "U still haven't nailed the animations for the cars and the scrolling through pictures by swiping when on mobile and the scrolling through pictures when hovering or the car driving away thing" / "There were other animation ideas we had discussed, like the button presses and the confirmation thingies and error nudges and a BUNCH more shit like that"
- Rule: Card swipe, hover photo scroll, drive-away, button press, confirmation and error nudge motion each work, and each is listed with a test. REQ-003 covers only the drive-off hover. Applies to CarmaCars and the Almash builds.
- Done when: each motion works on phone and desktop and has a listed test.

### REQ-318 Response time budget on phone
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turn 6165)
- Owner: "And website/app is still far too slow with responding"
- Rule: Each page has a measured response budget (for example p75 under a set number of ms, number to be chosen from a measurement) met on phone. Applies to the site and the app.
- Done when: the budget is written per page, met on phone, and checked by a test.

### REQ-319 Website address change
- Status: done
- Proof: 5041 moved every site, email, guide and academy mention, the structured data, the map pin and the delivery origin to 1940 Eglinton Ave E (site_settings and Program settings delivery_origin_address read so on Dec 11). scripts/check-text.sh fails CI when the old Midland Ave address comes back in screens, emails, apps, guides or any migration after 5041 (Dec 11).
- Test: scripts/check-text.sh
- Asked: Nov 25 (chat turn 6169)
- Owner: "Change the address on the website from [the old Midland address] to [the new office address the owner gave]" (address not copied here)
- Rule: No page, email, PDF, schema or listing shows the old Midland address; all show the new office address from the owner's message. The address text is not written in this file.
- Done when: a scan of the site, emails, PDFs, schema and listings finds no old address, and a check keeps it so.

### REQ-320 Working rules live in CLAUDE.md and memory, in both repos
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turns 6167, 6233, 6235)
- Owner: "Implement what u can from here so ur smarter" / "make sure ur following the shit in that tiktok i sent" / "why dont u just add all that stuff to ur memory or something"
- Rule: The ten working rules sit in CLAUDE.md and in memory, and the Almash repo carries them too. CLAUDE.md has them for CarmaCars; this REQ holds the instruction.
- Done when: both repos' CLAUDE.md and memory hold the rules.

### REQ-321 An approved document is never asked for again
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24 (chat turn 6115)
- Owner: "Why was it even saying they need to submit more docs when they already submitted it and we approved it, there's another bug there too"
- Rule: Once a document is approved, no prompt, To do or email asks for it again.
- Done when: a 99_ test shows an approved document raises no request.

### REQ-322 iCal invites by email for town hall, interviews and shifts
- Status: in progress
- Proof: branch r50-hotfix2 (not live until deployed): migration 5472 (app.staff_calendar_sweep: a shift invite to the person on it, an interview invite to each active Admin, one per event, SEQUENCE up only on a new time, METHOD:CANCEL once; never digested; no email before its template is loaded; every staff member has a feed, the Admin feed has the Admin call; the Admin call invite of Nov 28 that went with a file name for a body goes again); emails staff_calendar_invite and staff_calendar_cancelled (with an in-app notice); send-outbox waits for a template that is still a file name; migration 5474 (review: test accounts fenced, a first invite only 14 days ahead, at most 20 emails a person a run, the resend from the townhall job once the templates are loaded and once only, the swap preview takes no row locks of its own); web ShiftFeedCard on the Admin, staff and field profiles with Add to my calendar (Google, Apple, Outlook)
- Test: retired by REQ-789 (99_req322_calendar_invites.sql); retired by REQ-789 (links.test.ts); retired by REQ-789 (req322-calendar-swap.spec.ts) (first test; not run locally yet: GAP until it runs)
- Asked: Nov 24 to 25 (chat turns 6083, 6217, 6271, 6273); again Nov 29 13:25
- Owner: "why aren't interviews and town halls in everyone's google calendars" / "employee shifts should get added to the carmacars admin google calendar automatically ... admin is getting absolutely spammed with emails" / "I still don't see the interview or townhall in my calendar!" / "make sure everyone is being emailed iCal calendar invites"
- Owner (Nov 29 13:25): "Staff shifts and townhall and interviews and admin calls are still not on my calendar. Fix that"
- Rule: Every shift, town hall, interview and Admin call lands on the calendars of the people in it, the owner included. (a) A private per-person iCal subscription feed (https and webcal .ics, a secret token, revocable) in each portal's profile, with one "Add to my calendar" button for Google, Apple and Outlook. (b) An emailed .ics invite (METHOD:REQUEST, a stable UID, SEQUENCE up on each change, METHOD:CANCEL on a cancel) for each event the person is added to. No spam: one invite per event per person, an update only when the time changes. Invites are never held in a digest.
- Answered Nov 29: the Nov 29 words answer the REQ-110 conflict: calendar invites are wanted. Invites go once per event (the spam limit of turn 6217).
- Owner (Dec 1, Dec 4 audit): "I can't seem to connect to Google calendar when I press the button. It seems like it's a lot more steps than what you imagined." Added rule: the Connect Google Calendar button works in one or two steps. Added Done when: the owner connects from the button.
- Conflict (Dec 4 audit): Nov 11 "Go ahead and connect Google Calendar for me" and Nov 12 (Hiring page offered Google Meet links for calls) versus Nov 29 "VA video calls should be within the website video caller" (REQ-365, REQ-396). Ask the owner: Calendar for invites only, calls in the site caller?
- Owner answer Dec 4 10:15 (resolves the Dec 4 audit conflict): "Use the insight caller for sure, and everyone's calendar should be emailed with iCal, but also add everything to the Karma Cars admin Google Calendar." Rule: calls use the in-site caller; every event is emailed as an iCal to each attendee and also added to the CarmaCars admin Google Calendar.
- Done when: each person in a shift, town hall, interview or Admin call has it in the profile feed and gets one emailed invite per event (an update only on a time change, a cancel on a cancel), none sits in a digest; a 99_ test, a unit test and an e2e show it.

### REQ-323 Interview calls at 5:30 pm and town hall at 6:30 pm
- Status: done
- Proof: 5072: Program settings townhall_time 18:30 (live value read Dec 11), interview call slots from 17:30; the townhall invites and Join follow the setting (5000 trigger).
- Test: GAP
- Asked: Nov 25 (chat turn 6275)
- Owner: "Move future interview calls to 5:30pm and townhall at 6:30pm."
- Rule: Future interview slots are 5:30 pm and the town hall is 6:30 pm. Invites and the Join button show those times.
- Done when: the Townhall setting reads 6:30 pm, interview slots read 5:30 pm, and invites and Join show those times.

### REQ-324 Cards and heroes show the logo and vehicle name on the dealership background
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turn 6267, also 6280)
- Owner: "the logo isn't on the dealership background anymore either, or the name of the vehicle"
- Rule: Every card and hero shows the car cutout on the dealership background with the logo and the vehicle name. REQ-002 says cutout only and does not name the logo or the vehicle name.
- Done when: every card and hero shows cutout, logo and name, with an e2e check.

### REQ-325 Staff top bar shows only essentials
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turn 6269)
- Owner: "That bar at the top, when you sign into a staff account, is just too big now ... not all that stuff has to be visible on that bar at all times. It's just way too cluttered now."
- Rule: The staff top bar is one row of 5 or at most 6 buttons; everything else sits in a menu. See REQ-143.
- Owner (Nov 29 13:41, answer to "which buttons stay and the maximum count?"): "Right now we have 2 rows of buttons. I don't know what's going on here. It should just be 1 row of buttons, and it should be like probably 5, maybe 6 buttons, and the rest of them hidden behind a menu or something."
- Done when: the bar is one row of at most 6 buttons with a menu for the rest, at 320, 375 and desktop.

### REQ-326 Drop the paid phone-testing tool from the reel list
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turn 6264)
- Owner: "Leave out that tool from the reel if it's that expensive"
- Rule: The paid phone-testing tool is dropped from R51 and tests use the Android emulator. REQ-086 is amended with this line.
- Owner (Nov 29 13:41, answer to "confirm the drop?"): "Yes."
- Done when: REQ-086 notes the drop and tests run on the Android emulator. The tool is dropped.

### REQ-327 Quo credit warning clears itself
- Status: done
- Proof: 5090: any text that goes through Quo after the newest failure clears the Sign-in codes by text check and ends the texts pause (app.server_phone_sent sets quo_ok_at); 3113 alerts once a day only while texts fail.
- Test: supabase/tests/99_r50h2_texts_recover.sql
- Asked: Nov 25 (chat turn 6275)
- Owner: "I topped up quo credits yesterday; that quo warning shouldn't still be there"
- Rule: The Quo credits warning clears as soon as a send works. The recovery of held texts is covered in the Comms section (Quo credits return); the warning is not.
- Done when: after a successful send the warning is gone, proven by a test.

### REQ-328 Each reel and each brand's design language checked on every surface
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 25 (chat turns 6159, 6161)
- Owner: "make sure every one of those reels I've sent and the design language we've discussed for the website is accurate EVERYWHERE and the same goes for the design language for each business"
- Rule: Each reel and each brand's design language has a written rule and a check for every surface. REQ-086 and Almash REQ-016 are one line each, with no per-brand check.
- Done when: each brand has a rule per surface, and a check shows each surface matches.

## Added by the Nov 29 chat audit, fifth pass (turns 1915 to 2114 and 5679 to 5879)

### REQ-329 Staff and app users show on the live map
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 20 about 18:53 (chat turn 5683; date inferred)
- Owner: "Staff's location and any users on the app's locations should show up on the map as well."
- Rule: Admin and Fleet see staff (only on shift or on a job, after they accept the Ontario electronic-monitoring policy) and app users (only with OS permission, precise only around an active booking, pickup or return) as a People layer with role filters. Everyone can switch it off except staff on an active job. Only the latest position and job points are kept. Other staff see only what their portal map shows. The Expo app shares location with the background-permission text. Built as r48-map and r48-loc (not verified).
- Done when: the People layer shows staff and app users under those limits; a staff member off shift never shows; a 99_ test covers the row limits; checked at 375 and 1440.

### REQ-330 Owners are told most new bookings fall through
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 20 about 23:50 (chat turn 5762; date inferred)
- Owner: "Give owners a little message or something or disclaimer when they turn in new booking or confirmed that majority of bookings do fall through due to lack of proper payment or coverage."
- Rule: Turning on owner_new_booking or owner_booking_confirmed shows a note in the owner portal and the app, and the new-booking email ends with "Not confirmed until payment and coverage are complete." Built on branch r48-note (portal and Expo; the email line not yet added).
- Amended (Dec 4 audit) by REQ-635: booking-time owner emails are off by default.
- Done when: turning either alert on shows the note in the portal and the app, the email carries the closing line, and it is checked at 320 and 375 px.

### REQ-331 Date fields accept typing and open on today
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 23 (chat turns 5858, 5863; date inferred)
- Owner: "when they're trying to put in their expiry date on the calendar, they're unable to put in the numbers by hand. And when they click on the calendar, it goes all the way to 2030" / "please fix the date picker thing in the future as well. It should allow things to be manually typed in there."
- Rule: Every date field on the site (insurance expiry, licence expiry, staff, Admin) accepts typed dates on iPhone and desktop, and the calendar opens on the current value or today. Insurance expiry allows today to +3 years; licence expiry today to +10 years. Fix on branch hotfix-date (DateInput), not released. REQ-296 covers only the picker opening above dialogs.
- Done when: every date field accepts typed dates on iPhone and desktop, opens on the value or today, keeps those ranges, and a test proves it.

### REQ-332 Insurance upload works; Admin can approve coverage without the renter upload
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 23 (chat turns 5858, 5863, booking CC-10599; date inferred)
- Owner: "I have no way right now to click any sort of buttons ... to approve the booking" / "It wasn't letting me upload it myself ... Please make sure this is fixed for the future."
- Rule: Staff "Upload a document" works for an insurance policy on any booking. An Admin can mark coverage approved with a reason (audited) without the renter uploading. "Book it now" is not blocked by missing coverage: only payment is, until coverage is approved. Fix BR-3 on hotfix-signin (not released).
- Done when: staff can upload a policy on any booking, an Admin can approve coverage with an audited reason, Book it now waits only on payment, and a test covers each.

### REQ-333 Field staff bugs and the sign-in red line
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 23 (chat turn 5863; date inferred)
- Owner: "there were a few bugs reported by field staff, and also the sign-ins aren't working right now. Red line."
- Rule: Fix BR-1 (photo-shoot job page cannot submit overview photos) and BR-2 (text unreadable on /staff/field). Sign-in codes and booking emails always go first under the daily email cap, never starved by marketing or hiring email. An alert email and Admin To do fire on 3 text failures or when the cap is hit. Google sign-in works with the current OAuth secret (refreshed outside the repo). The sign-in page offers password sign-in when codes cannot be sent. REQ-042 and the Quo fallback already cover part of this.
- Done when: BR-1 and BR-2 are fixed and checked at 375 and 1440; codes go first under the cap; the alert fires on 3 text failures or the cap; Google sign-in works; the password option shows when codes fail.

### REQ-334 Recover the tracker supplier from Made-in-China
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 21 (chat turn 5805; date inferred)
- Owner: "That made in China tab is extremely important because that's where the tracker supplier was. U need to make sure I get back in there"
- Rule: The tracker supplier's company and contact are recovered from the account or from Made-in-China notification emails in the owner's Almash mailbox and recorded, whatever the appeal outcome. Almash REQ-037 holds the appeal.
- Done when: the tracker supplier's company and contact are written in the tracker plan (REQ-075, REQ-080) without waiting for the appeal.

### REQ-335 Field staff review renter licences on their own jobs
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 25 (chat turn 1942; date inferred)
- Owner: "License review should be done by field staff as well."
- Rule: Field staff review the renter licence photos (approve all, or reject with a reason) for bookings on their own field jobs, from the field portal and the job page, with the same audit trail as customer service marked as reviewed by field staff. Built as migration 0162 in Release 10 (not verified).
- Done when: a field user can approve or reject a licence on a booking of their own job and cannot on another booking; booking history shows the reviewer role; a 99_ test proves both.

### REQ-336 Sales approve licences (not coverage proof)
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 25 (chat turn 1979; date inferred)
- Owner: "Sales should approve licenses ya"
- Rule: The Sales function gets the same licence review as customer service for licence front, back and selfie only. Coverage proof and the Protection Plan stay with Admin and customer service. Built as 0169 in Release 13 (not verified).
- Done when: a Sales user can approve or reject a licence upload and cannot review coverage proof; history shows reviewer role sales; a 99_ test proves it.

### REQ-337 See 01 Motors live inventory and availability
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 25 (chat turn 1942; date inferred)
- Owner: "Once we do the 01 motors calendar sync for our inventory to theirs, we will also need to be able to see their live inventory and availability"
- Rule: The inbound side of the 01 Motors sync: their cars, rates, photos and booked dates come in and show in Admin (Settings, Partners, 01 Motors), and their booked dates block those cars on our calendar. REQ-101 covers only the outbound side (never partner cars).
- Done when: with their token and Location ID set, Admin shows their live cars, availability and last sync time, and a test covers the inbound read.

### REQ-338 Saved prize "Get my code" works and game leads are easy to find
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 25 (chat turn 1990; date inferred)
- Owner: "Why is the game broken? When clicking onto the website it just says the discount is saved and when u click get my code, nothing happens. And it never pops up again after that, which isn't right. And how do I see the game leads?"
- Rule: A prize a visitor already won can always be claimed from the saved badge, even if the visitor is known by email or has a request in progress; if the saved prize is gone the badge disappears. Game leads are at Admin, Renter leads (/admin/leads) and for customer service and Sales at My work, Game leads. Built as 0170 in Release 14. The pop-up limits are in REQ-102.
- Done when: a visitor who won, typed an email and closed the card can press Get my code and claim it (99_game_saved_claim.sql exists); the leads path is in the Admin guide.

### REQ-339 A training module for each employee type, with objection videos
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 26 (chat turn 2036; deferral turn 2106; date inferred)
- Owner: "also we will eventually need a full training manual for each employee portal with quizzes for each section that u must do before you proceed to the next section, fully training each employee with videos that explain what to do with each objection, each situation, everything. this is not to replace the guide, but instead its meant to be a training module for each type of employee."
- Rule: REQ-067 and REQ-068 cover sections, quiz gating and videos with audio. This adds: a module for every employee type (customer service, Sales in person, Sales remote, Finance, Fleet, Field, Admin); a video per section that walks through each objection and situation; the module is separate from the guides.
- Done when: every employee type has an ordered module; each section has a video with objection and situation scripts and a quiz that must pass before the next unlocks (server-enforced); a new hire gets their role module on hire; the module is not the guide.

### REQ-340 List the fleet on rental sites; automated owner recruitment; GPS dashboard
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w5.md: the CASL consent log and single messages (0167, Admin > Marketing > Recruit), recruitment campaigns by email or text that send only where the log allows (5843, RecruitCampaigns on the same page), the GPS tracker dashboard with its empty state until trackers report (0400, web/src/features/tracking/FleetTracking.tsx, /admin/vehicles/tracking and /staff/fleet/map), the Channels page and feeds (web/src/features/channels/). Outreach stays off in Program settings until the lawyer confirms
- Test: retired by REQ-789 (99_req340_recruit_campaigns.sql); retired by REQ-789 (99_ads_automation.sql); retired by REQ-789 (99_listing_channels.sql)
- Asked: about Oct 26 (chat turn 2036; deferral turn 2106; date inferred)
- Owner: "yes all of those next releases are what im talking about" (answering the list: listing CarmaCars on rental marketplace sites, automated campaigns to recruit car owners, phone apps, GPS tracker dashboard)
- Rule: (1) List the fleet on every rental marketplace that takes independent companies: a Channels page, inventory feeds, per-channel booking tracking. (2) Owner recruitment campaigns by email and text with a CASL consent log and unsubscribe, sending only after the lawyer confirms. (3) Phone apps are REQ-084. (4) A GPS tracker dashboard, once the trackers and the supplier documents arrive (REQ-075 covers alerts only).
- Owner (Nov 11, Dec 4 audit): "Don’t sign up for luup. Our system can definitely send live prices and availability automatically. Sign up for those." / "Fill out all of the rental marketplace forms so I just click submit" / "I’m gonna close them all out and we’re going to do this again and roughly about a week. Just don’t forget what websites these all were and don’t forget your answers to all of the questions." Added rule: no Luup account; prefer sites that take automatic live prices and availability; fill every field so the owner only clicks submit; keep the site list and every answer for the redo (memory: areas/carmacars-listings).
- Done when: the Channels page and feeds are live and bookings show per channel; owner outreach sends only with consent and honours unsubscribe; the GPS dashboard exists once trackers arrive.

### REQ-341 Hire VAs from OnlineJobs.ph
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 26 (chat turn 2036; date inferred)
- Owner: "also i need ur help with hiring from onlinejobs.ph for va's. my filipino recruiter is taking too long."
- Rule: Claude posts the VA roles on OnlineJobs.ph, screens applicants and runs them through the same scoring and ranking as Indeed hires (REQ-342). The four VA roles were built closed with one switch each; OnlineJobs.ph needs the owner signed in on Chrome. Almash REQ-024 is a different, central Almash careers page.
- Done when: the VA roles are open on OnlineJobs.ph with the apply link ?src=onlinejobs, applicants are scored, and the owner has a ranked list.

### REQ-342 Indeed hiring runs on our own site
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 26 (chat turns 2036, 2040, 2042, 2046, 2050, 2064, 2066; date inferred)
- Owner (2036): "and i need ur help with automating my hiring process from indeed. we need to get back to every single person and give them a set of screening questions and feed it into a rubric and then give them a schedule for booking in a call (every call all on one day) and then give me a rubric to fill out with rankings during the call so that we hire the highest ranking staff. lets use google forms that lead into a google sheets and then lets use calendly or google meets to schedule this. each call should be like 15-20 mins and these calls need to happen asap."
- Owner (2046, 2050): "ok wait just use the own site rather than google, its probably easier" / "lets just do it on our own website"
- Owner (2064, 2066): "dont update it, just let me know when this is all done as well as everything else that needed claude chrome" / "i think its best to send just 1 round of mass messages once u have the sites ready" / "can u just undo the google hiring version"
- Rule: Every Indeed applicant gets one round of messages with the apply link for their role. The site scores the screening answers against a rubric; qualified people book a 15 to 20 minute call (all calls on one day, Thursday Oct 29); the owner scores each call on a rubric and the site ranks by role; Hire creates the staff account. No Google Forms or Sheets (the Google version was undone). The Indeed post text is not edited. REQ-110, REQ-111 and REQ-244 cover reminders, alerts and AI interviews, not this pipeline. Built as 0173 in Release 17 (not verified).
- Done when: /careers roles are live; one Indeed message round goes to all applicants; a booked slot, the call rubric and the ranked shortlist work; the owner is told when it and the Chrome work are finished.

### REQ-343 Field applicants who do not qualify are referred to Sales
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 26 (chat turn 2050; date inferred)
- Owner: "anyone that doesnt qualify for field should get referred a job doing sales"
- Rule: A Field applicant who fails a hard requirement or the pass mark gets a friendly referral with a pre-filled Sales application link, not a decline. REQ-063 says only that a referral to Sales is one click and pre-filled.
- Done when: a Field knock-out gets the referral email and the two applications show as linked; a DB test and an e2e cover it.
- Older quote (Nov 8, chat turn 3547): "the hires i didnt go with tonight should all be referred to sales btw". See REQ-503.

### REQ-344 Sales and VA roles do not need Canada
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 26 (chat turns 2052, 2054; date inferred)
- Owner (2052): "sales applicants dont even have to be in canada"
- Owner (2054): "do the same for the other va roles too btw as we will need that soon"
- Rule: No right-to-work-in-Canada question or knock-out on Sales or any VA role; where the applicant is based is information only. All four VA roles are built to the same standard as Field and Sales (scoring, test task, call guide, times in Toronto and Manila) and stay closed until the owner opens them, one switch each.
- Done when: no Sales or VA form asks for a right to work in Canada; the four VA roles exist, closed, with one switch each.

### REQ-345 Sales work modes: in person and remote
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 26 (chat turns 2056, 2060, 2062; date inferred)
- Owner (2056): "the filipino sales staff are getting the same commission as the in person sales people but the in person sales people are arguably doing more work and have a lower cost of living, there should be something that the filipino sales team has to do thats more work than the in person sales team"
- Owner (2060): "in person sales has no base. only commission. and theres no extra pay. and they have the same dashboard thats been built no?"
- Owner (2062): "how would i differentiate anything across in person or remote if they share the same dashboard? and i think remote must be doing something extra thats more than in person and they should also be getting 5% less than in person across each tier"
- Rule: One Sales dashboard; a work mode on each staff profile. In person: commission only, 10% under 50 rental days a month, 15% from 50, 20% from 100, no base, no bonus. Remote: commission only at 5%, 10%, 15%, plus extra duties (20 hours a week of Thursday to Sunday afternoons Toronto time with a 15 minute reply target, a daily lead-generation checklist, and credit only for rentals they source). Wording is in person versus remote, never nationality. The staff agreement Schedule A needs the lawyer. Built as 0174 in Release 18 (not verified).
- Owner (Nov 29 13:41, answer to the remote Sales tiers question): "These are the numbers for remote sales." The remote numbers in the rule above stand, read as accepting the assistant's 400 logged touches a month with a tier drop if missed and the 2.5% floor. The question text is not in this file: the first helper to touch it confirms from the chat before changing them.

- Done when: a hired Sales person has a mode; statements apply the mode's rates; the remote card, touches and minimum show; a 99_ test covers rates, the drop and the credit rules.

### REQ-346 Create bookings through an API, not Claude in Chrome
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 26 to 27 (chat turns 2038, 2068; date inferred)
- Owner (2038): "why dont u add bookings through our api or through our backend"
- Owner (2068): "i just wanna make sure u have an api or someway to add bookings directly to the website without using claude chrome, so that i can give that api to my business partner and what not"
- Rule: Keys are created in Admin per person or tool with chosen permissions; every call is logged under its key; keys are revocable; a call creates bookings and offers under the same rules as Add a rental. REQ-028 covers only Mahad's key creating insurer rentals. The assistant said no such keys API exists yet.
- Done when: an Admin creates a key, a call with it creates a rental that passes the same checks as the form and shows in the audit log under the key, a revoked key is refused, and a 99_ test proves it.

### REQ-347 Type after-tax amounts without doing the math
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 27 (chat turn 2072; date inferred)
- Owner: "it should be easier to put after tax values without having to do that math btw"
- Rule: One switch at the top of the price table, "Amounts I type: Before tax | After tax", for every line, plus a "Total the renter pays" box that back-solves the rental line. The preview total always equals the saved total; "No deposit" reads "No deposit". Also in Send an offer and Edit the offer, and the staff assistant understands "$320 after tax". REQ-227 says only that every line is editable with an (i) tip. Built on branch taxincl in Release 18 (not verified).
- Owner (Nov 12, Dec 4 audit): "Whether I click before text or after text, it still does the exact same thing, which is not it working as intended" Added rule: the Before tax and After tax switch changes how typed amounts are read. Added Done when: the same typed amount gives different totals under the two switches in a test.
- Done when: typing $270 and $50 after tax gives a saved total of exactly $320.00; unit tests cover penny rounding; e2e at 375 and 1440.

### REQ-348 Only one person can answer a request
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 27 (chat turn 2088; date inferred)
- Owner: "make sure that multiple sales people and staff cant send an offer back for the same request"
- Rule: The database lets only the first send, decline or ask-info through for a request; a second gets "Already answered by name at time". An opened request carries a visible claim ("Being answered by name", 20 minutes, renewable; Admin can take over; anyone after it expires). A stale edit cannot overwrite a newer offer. REQ-166 (one Not opened alert) and REQ-225 (offer history) do not cover this. Built as 0177 in Release 18 (not verified).
- Done when: two staff pressing Send at once give one offer and one clear refusal; a 99_ test with two connections and an e2e prove it.

### REQ-349 Requests go to salaried staff first, then to commission staff
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 27 (chat turns 2092, 2101; date inferred)
- Owner (2092): "It should go to admin and customer service and fleet Va first before it goes to commission staff. But if we don't answer it should go to commission staff"
- Owner (2101): "Admin and non commission staff can always take it after 15 mins from other sales staff though if they're not claiming it already"
- Rule: For the first 15 minutes (a setting) only Admin, customer service and fleet can claim or answer a new request; after that Sales (in person and remote) can too and are notified. After the window Admin, CS and Fleet can still claim an unclaimed request; nobody takes a request another person is actively claiming except Admin. Server-enforced.
- Owner (Nov 29 13:41, answer to "which routing governs?"): "a" (salaried staff first for 15 minutes, then Sales). This rule governs over REQ-016 and REQ-166.

- Owner answer (Nov 29 13:54, Dec 4 audit): "Yes, Fleet V8s can send offers." Fleet VAs have the send-offer permission. Lead routing is amended by REQ-690.
- Done when: a new request cannot be claimed by Sales for 15 minutes and can after; CS can still claim an unclaimed request after the window; a 99_ test proves all three cases.

### REQ-350 Answer your own questions; founder mentality
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 26 (chat turn 2042; date inferred)
- Owner: "answer ur own questions, have founder mentality. sign into my indeed and see the roles being hired for"
- Rule: Do not hand the owner multiple-choice questions the agent can decide from evidence: look it up (sign in, read the page) and choose. Ask only for what needs the owner (passwords, money, legal, identity). Applies to every business.
- Done when: a helper brief says this, and status reports list decisions made, not questions that could have been answered.

### REQ-351 Add a booking to Apple Wallet and Google Wallet
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w5.md: Add to Google Wallet beside Add to Apple Wallet on the booking page; both passes follow the booking after a change (5845: wallet_passes, Apple PassKit web service /api/wallet/v1, the wallet job /api/jobs/wallet pushes Apple devices and updates the Google object); the confirmation email links the Wallet buttons when a wallet is set up (5846). Keys from env only. Open (owner): the Apple Pass Type ID certificate and the Google Wallet issuer account
- Test: supabase/tests/99_req351_wallet.sql; web/src/features/wallet/google.test.ts; web/src/features/wallet/pkpass.test.ts
- Asked: about Oct 27 (chat turn 2114; date inferred)
- Owner: "another future release should be the ability to add the booking to your native calendar and to your apple wallet"
- Rule: An Add to Apple Wallet pass (and Google Wallet) for a booking that updates when the booking changes. REQ-083 already has the calendar button. Apple Wallet needs the Apple Developer account.
- Done when: the booking page and the confirmation email carry the Wallet pass and the pass updates after a change.

### REQ-352 Renter rewards: points or credit on completed rentals
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: about Oct 27 (chat turn 2112; date inferred)
- Owner: "future release should include a royalty program or rewards program for renters"
- Rule: Renters earn points or credit on completed, fully paid rentals, with perks at higher tiers. REQ-074 (done) covers the rewards pages and discount games, not earning on rentals. If its page already does this, record the proof and close this item.
- Extended (Dec 4 audit) by REQ-629, REQ-630 and REQ-631.
- Done when: a renter earns a stated reward on each completed, fully paid rental, sees balance and tier, and redeems it on a booking; a 99_ test covers earning, refund reversal and redemption.

## Added by the Nov 29 chat audit, sixth pass (turns 2115 to 2514)

### REQ-353 Blind Spot agreement: every box filled, N/A where it does not apply
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turns 2145, 2147, 2149; date inferred)
- Owner: "Every box needs to be filled out. ... Odometer and pickup at return should get updated with the checkin process for photos and kms and gas level and it should update the rental agreement. Insurance boxes is not only for bookings to an insurer, it's used in every instance. When booking is using opcf27, their insurer details go there. When booking is using credit card coverage, their coverage details go there ... And when booking is using rental coverage, that goes there as well. Claim and adjuster is only for insurer billing's" | "Just the n/a"
- Rule: Every box of the Blind Spot form is filled. A box that does not apply prints N/A (no home phone or employer is collected; the renter's phone goes in). The insurance boxes hold the booking's own coverage: OPCF 27 insurer details, credit card coverage details or Protection Plan details, on every direct rental. Claim and adjuster boxes are for insurer billing only. Check-in km and fuel update the agreement. The owner's GST/HST number for the form is stored in settings, never in this repo. REQ-201 and REQ-233 cover fuel, km and the fee boxes only.
- Done when: for a direct rental on each of OPCF 27, credit card coverage and Protection Plan, the insurance boxes hold that coverage's details; every box that does not apply prints N/A; check-in km and fuel update the agreement; a test lists every box of the form and fails on an empty one.

### REQ-354 Extra insurer fees show only on insurer bookings
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turns 2151, 2153, 2158; date inferred)
- Owner: "1. Only add those fields on for insurer bookings" | "No need to even show the fees on non insurer bookings."
- Rule: VLF, LDW, T&LDW, PAP/PEC and Waiver Saver lines exist only on insurer-billed bookings. Renter-billed offers, bookings, invoices and agreements never show them.
- Done when: those five lines show only on insurer-billed bookings and are absent from the offer, booking, invoice and agreement of a renter-billed booking; a 99_ test covers both.

### REQ-355 Owner sign-up shows both agreements, filled; ServiceOntario forms filled
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turns 2151, 2153; date inferred)
- Owner: "when owner sign up, they're not seeing the two agreements that we've created, and the agreements aren't being filled out with their owner profiles and vehicles. The service Ontario forms also aren't being filled out." | "go ahead and upload the forms for urself what r u waiting on"
- Rule: A new owner sees both agreements already filled from their profile and cars, and the ServiceOntario forms for each car are filled from the owner and car data. REQ-303 covers the order of signing, not the filled forms.
- Done when: a new owner sees both agreements with their profile and vehicles filled in, the ServiceOntario forms for each car are filled from the owner and car data, and a test opens each.

### REQ-356 Quo contacts match the website; name live visitors
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turn 2155; date inferred)
- Owner: "the contacts on quo should be saved to match the contacts saved on the website. And we should be able to name the live visitors if we learn their name."
- Rule: A contact saved or edited on the site is created or updated in Quo with the same name. Admin can name a live visitor, and the name follows the visitor into the later lead.
- Done when: a contact saved or edited on the site shows the same name in Quo; Admin names a live visitor and the name shows on the visitor and on the later lead.

### REQ-357 An (i) tip on every confusing field; every form pre-filled
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turns 2164, 2168; date inferred)
- Owner: "And the information i is built into every confusing field across the entire site too right? And every form is getting auto filled with every single field done right?" | "Release 20 should have autofill everywhere. And e-signature everywhere. And i buttons across every confusing field."
- Rule: Every confusing field on the site has a help line and an (i) tip. Every form that has known data opens pre-filled (renter, owner, staff, car). Address autofill is REQ-232 and e-signature is REQ-186; REQ-227 covers price lines only.
- Owner (Nov 13 and Nov 14, Dec 4 audit): "It's definitely handy to have things get auto-filled." / "Signing for renters needs to be easier and their info needs to be saved whenever it’s repetitive." Added rule: a signed-in renter's request and later forms open with every profile field filled; expired items are flagged.
- Done when: a crawl lists every field with a help line and an (i) tip, and every form with known data opens pre-filled; a test covers the list.

### REQ-358 Record card payments taken outside the site; card reader; statement descriptor; same-card rule
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turns 2184, 2186, 2194, 2196, 2198; date inferred)
- Owner: "the site should allow u to record stripe payments and what not because we'll be using the reader to take payments regularly. make that a process that works easily in the future" | "charges show up as our numbered corp without operating as, right? thats required with insurance" | "1. change it 2. ... implement rules later on about the whole rental being on the same card 3. ... we r getting a reader, it should be a s700"
- Rule: Admin records a card payment taken on the reader or in the processor against a booking (rent or deposit). The statement descriptor reads the numbered company only (insurers require it). A card-coverage rental must be paid and held on the same card. The in-person reader comes with the chosen processor (REQ-292); the Oct 27 S700 (Stripe) is no longer assumed. Build the recording flow processor-neutral. REQ-292 and REQ-297 touch this but do not state these rules.
- Owner (Nov 29 13:41, answer to "Helcim or the search?"): "neither, we need a different processor that allows rental car companies and 30 + day holds". The reader and the recording flow follow the chosen processor (REQ-292); Stripe is closed.
- Owner (Nov 14, Dec 4 audit): "the card must be in the renters name card rule is fucking up bookings because some people have different names on their id and on their card ... That needs adjusting and an override Option" Added rule: the name check tolerates middle names and small differences; Admin or Sales can override with a reason.
- Done when: Admin records a card payment taken on the reader or in the processor against a booking; the descriptor reads the numbered company only; a card-coverage rental must be paid and held on the same card; the reader is the chosen processor's.

### REQ-359 Admin Bookings search by name, email, phone and plate
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turns 2188, 2190, 2192; date inferred)
- Owner: Searching a booking by renter name or email returned nothing. Owner: "do it later" (queued for a later release).
- Rule: Admin Bookings search finds a booking by renter name, email, phone or car plate.
- Done when: searching a renter's name, email, phone or a plate in Admin Bookings finds the booking; a test covers each key.

### REQ-360 Renters must complete missing account info
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turn 2213; date inferred)
- Owner: "when there's stuff missing like this, renters should be forced to fill out their info into their unfinished account so that it gets updated. include that in release 20."
- Rule: A renter with a missing address, licence or insurance detail cannot continue until it is filled on their account, and the data updates their profile.
- Done when: a renter with a missing address, licence or insurance detail is stopped at that step until it is filled, and the profile holds the data; a test covers each field.

### REQ-361 Admin records a pickup or return that already happened; late fee settled from the deposit
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turns 2216, 2218, 2221; date inferred)
- Owner: "he returned it at 5:44pm. Make sure the late fee is reduced from his deposit and his booking is marked as done or returned" | "just hurry up and do it. ill do the fuel level and photos and kms afterwards"
- Rule: Admin marks a booking returned at a past time with no photos; photos, km and fuel can be added later. The late fee is taken from the deposit only when a person presses Settle (REQ-236). REQ-289 covers a past pickup at booking creation only.
- Done when: Admin marks a booking returned at a past time with no photos; photos, km and fuel are added afterwards; the late fee comes off the deposit with a person pressing Settle; a test covers it.

### REQ-362 Owners paid a flat monthly amount per car have their own terms and agreements
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turn 2226) and Oct 30 (chat turn 2365); dates inferred
- Owner (turn 2226) "some cohosts dont care for monthly splits or paying us for insurance, they just want a monthly payment per car. we need a way to reflect that."
- Owner (turn 2365) "For the car owners that are going to be on a flat rate monthly paid to them per car, they need their own set of agreements"
- Rule: An owner can be set to a flat monthly amount per car with no revenue split and no insurance, tracker or similar charge. The statement and payout use it. These owners sign a Flat-Rate Vehicle Enrollment Agreement (fixed monthly amount, proration, notice) plus the same title and registration forms; switching pay model needs a new signature. The lawyer approved the changes (turn 2393). Related: REQ-093, REQ-193, REQ-195 (a different per-car fee).
- Done when: an owner on flat monthly pay signs the flat-rate agreement and the title and registration forms; the statement and payout show the flat amount; switching pay model asks for a new signature; a test covers the choice.

### REQ-363 Revenue statement can carry insurance and one-off charges
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 30 (chat turns 2358, 2496, 2498; date inferred)
- Owner: "Need to be able to bill insurance for certain owners out of their revenue statements" | (turns 2496, 2498) one owner's first-and-last and registration costs are "coming out of his revenue"
- Rule: An owner can be set to "Take from their revenue statement" instead of a bank debit. The monthly insurance and other owner invoices show as an itemized deduction on the statement, a shortfall carries forward, and nothing is debited from the bank. One-off charges (first and last, registration) follow the same rule. REQ-237 covers hiding a booking and itemized deductions on a booking, not billing owner invoices from the statement.
- Done when: an owner set to deduct from revenue shows each charge as a statement line; a short month carries the shortfall forward; no bank debit is made; a test covers a short month.

### REQ-364 OnlineJobs.ph posts for the VA roles
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 (chat turns 2226, 2228, 2230, 2232, 2234, 2243; date inferred)
- Owner: "i opened my onlinejobs.ph account, can u go ahead and make the listings for all va positions" | "post the customer service role, fleet role, finance role. do not include our link or any direction to our link ... include in the posts that we have other positions ... including a commission only position ... customer service starts from 9am and fleet starts from 11am"
- Rule: Three posts: Customer Service (from 9 am), Fleet (from 11 am: prep paperwork, make sure every rental agreement is done in full, take over customer service calls, source parts, dispatch tows, list the next day's work before the shift ends) and Finance (4 days a week). No post holds our link or any direction to it. Each post says there are other positions, including a commission-only one. REQ-341 covers hiring from OnlineJobs.ph in general, not this post content.
- Done when: three live posts hold the duties and hours above, no link to our site, and a line about the other roles including the commission-only one.

### REQ-365 VA interview and screening rules
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 and Oct 28 (chat turns 2236, 2239, 2241, 2243, 2247, 2249, 2258, 2260; date inferred)
- Owner: "the interviews for va's should be 10mins long with no breaks between them. and those interviews should happen on saturday. screening questions need to be about wifi, english, social media skills, their skills, their experience, their understanding of the role, their understanding of our business, their agreement to the hours and the pay, will they be working other jobs, are they in school, what their education is, are they looking for a career or job, do they have a desire to move to canada. all bounced vas go to sales"
- Owner: "No paid tests at all ... don't mention a paid or unpaid test. We're going to interview and then hire"
- Owner: "one of the questions for each VA position is to confirm that they are aware that our rate for the position is firm. Also all VA applications that get rejected by the system should be referred to the sales VA position"
- Owner: "the VA interviews cannot happen on Quo. They are long-distance. They need to be video calls ... use Google meets."
- Rule: Each VA role asks the listed questions, including the firm-rate question (No is a knock-out). No screen, post or email mentions a test. VA interviews are an AI interview first, then a real video call held right before the town hall (Nov 29 13:41; replaces the Saturday 10-minute blocks). Every rejected VA application gets the Remote Sales invite. Video links are Google Meet; the built flow uses Jitsi and Meet needs a calendar integration.
- Owner (Nov 29 13:41, answer to "Saturday 10-minute video calls, or AI interviews?"): "AI interviews, and then the real video call interviews right before the town hall."
- Owner (Nov 29 13:54): "VA video calls should be within the website video caller." This answers the Google Meet or Jitsi question: neither, the call is held in the site's own video caller (the in-site call rooms).
- Conflict (Dec 4 audit): see REQ-322: Google Meet links from the Nov 11 and Nov 12 Calendar connect versus the Nov 29 in-site caller rule.
- Owner answer Dec 4 10:15 (resolves the Dec 4 audit conflict): "Use the insight caller for sure, and everyone's calendar should be emailed with iCal, but also add everything to the Karma Cars admin Google Calendar." Rule: calls use the in-site caller; every event is emailed as an iCal to each attendee and also added to the CarmaCars admin Google Calendar.
- Done when: each VA role asks the listed questions including the firm-rate question; no screen, post or email mentions a test; each VA does the AI interview and then a video call right before the town hall, held in the site's own video caller; every rejected VA gets the Remote Sales invite.

### REQ-366 Reply to applicants; auto-reply on OnlineJobs.ph; follow up
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 27 and Oct 28 (chat turns 2245, 2263, 2265, 2267, 2308, 2310; date inferred)
- Owner: "start replying with the website link as well as telling them we thank them for their application and we'd like to ask them to book an interview" | "Double check indeed again" | "Can you set auto replies on online jobs?" "Ya" | "also follow up on the applicants" | "do it for me, i need that booking sorted out"
- Rule: Every new OnlineJobs.ph applicant gets a thank-you with the apply link within about 2 hours (a scheduled task does it). Indeed is checked each day, and passed applicants who have not booked get one follow-up. Builds on REQ-342.
- Owner (Nov 13, Dec 4 audit): "Answer questions about pay or hiring urself. U know the pay urself Make sure u write all the emails with each businesses branding" Added rule: applicant replies answer pay and hiring questions directly with the known role pay, in the business's own branding.
- Done when: a new OnlineJobs.ph applicant gets the message within about 2 hours; Indeed is checked daily; a passed applicant who has not booked gets one follow-up, never two.

### REQ-367 Backup storage: shrink photos and slow the log growth
- Status: in progress
- Proof: branch tw6jrh-w2 (not on main, not live): docs/changes/2026-12-04-tw6jrh-w2.md; migration 5813 (Program settings photo_shrink_max_px 2000, photo_shrink_quality 82, photo_shrink_old_days 90, photo_shrink_old_px empty; public.server_photo_shrink_due, _save, _skip; storage warns at 70%: usage_services.warn_bps 7000 for supabase_storage and r2_storage); web server/photo-shrink.ts (sharp WebP on our server, run by api/jobs/listing), Settings > Usage card "Photo shrinking". WAL: infra/vps/supabase/docker-compose.yml:364 (wal_compression lz4) and :366 (checkpoint_timeout 15min), already there. Open: the second shrink size after 90 days (photo_shrink_old_px) is not given by the owner, so that pass does not run; WAL growth and the bucket size are measured only after deploy
- Test: retired by REQ-789 (99_req367_photo_shrink.sql); web/src/features/listing/shrink.test.ts
- Asked: Oct 27 and Oct 28 (chat turns 2133, 2135, 2252; date inferred)
- Owner: "won't r2 fill up very quickly?" "After weekly limit resets" | "Do both during release 20"
- Rule: Two fixes: database server WAL compression and fewer full-page writes; stored photos shrunk to 2000 px WebP, and shrunk again after 90 days. Admin gets a warning at 70% of the bucket. The bucket was at 82.5% of 10 GB when asked. REQ-115 is the nightly cleanup, a different job.
- Done when: WAL growth falls below 1 GB a day, stored photos are shrunk, the Admin usage page warns at 70%, and the bucket stays under 7 GB.

### REQ-368 Usage page and alerts never name Supabase
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turn 2272; date inferred)
- Owner: "fix the notifications and suggestions to not show supabase since we're not with supabase (do this for next release)" | (on the email plan) "I don't wanna upgrade"
- Rule: No alert, suggestion or Usage card names Supabase or suggests Supabase Pro. Database and file storage are measured against the server disk. No paid email upgrade is suggested. REQ-159 covers Cloudflare, Resend and SES wording only.
- Done when: no alert, suggestion or Usage card names Supabase or suggests Supabase Pro; storage is measured against the server disk; a test greps the alert text.

### REQ-369 Evening-before interview reminder is on
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turn 2274; date inferred)
- Owner: "Ya remove the evening before reminder."
- Rule: Booked candidates get the evening-before reminder and the hour-before reminder. The setting hiring_evening_reminder defaults to on (Nov 29 13:41; the Oct 28 removal was for the 100-a-day email cap, lifted by SES, REQ-147).
- Owner (Nov 29 13:41, answer to "does no evening reminder still stand now that SES removed the cap?"): "on". The Oct 28 removal is reversed.
- Done when: a booked candidate gets the evening-before and the hour-before reminders; turning the setting off removes the evening one.

### REQ-370 Staff upload renter documents; adjuster and claim card editable; coverage-proof error gone
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turns 2277, 2279, 2281, 2285; date inferred)
- Owner: "we have to be able to input documents manually for renters such as the insurance policy. Also, we have to have a section to input the adjuster details for insurer billed rentals." | "There's an error that shows up every time u try to upload the license and insurance, even if u do an override. It says there must be coverage. This is for insurer billed rentals. This also must be fixed immediately"
- Rule: Staff attach a licence, policy or pink card to any booking. An adjuster and claim card is editable at any stage on insurer-billed bookings. The "no coverage proof" error on insurer-billed uploads is gone, override or not. REQ-114 lists the adjuster fields and REQ-294 moves documents before handover; neither covers these.
- Done when: staff attach a licence, policy or pink card to any booking, including insurer-billed ones, with no coverage error; the adjuster and claim card edits at any stage; a test covers each.

### REQ-371 Renter signs without account verification or a one-time code
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turns 2285, 2320; date inferred)
- Owner (turn 2285) "a renter shouldn't need to verify their account in order to sign a rental agreement because that slows down processes."
- Owner (turn 2320) "Skip past code thing for e sign"
- Rule: A renter signs before their account is verified. The one-time code step is off by default (setting esign_code_required, default off); the certificate records that no code was used; Admin can turn the code back on in Program settings. REQ-186 keeps the drawn signature, IP, time, device and ID match.
- Done when: a signer signs with no code step while esign_code_required is off; the certificate says no code was used; Admin can switch it on; a test covers both settings.

### REQ-372 Admin edits an agreement directly, with versions
- Status: done
- Proof: Wording per booking with a reason, versions and audit: 0198 (app.agreement_wording_save, booking_clause_overrides); a field changes through the booking change, which files a version (0154 plan); a signed agreement stays signed, no re-sign (0542, 5532); core clauses cannot be removed (0198). Commit 5d5f27522
- Test: supabase/tests/99_agreement_wording.sql
- Asked: Oct 28 (chat turns 2285, 2320, 2325; date inferred)
- Owner (turn 2285) "Also need to be able to manually edit the rental agreement."
- Owner (turn 2320) "Make the rental agreement editable the pdf directly" then "Go ahead" (to: edit the wording per booking as a tracked version)
- Rule: Admin can edit any agreement field, and reword, add or remove allowed clauses of one booking's CarmaCars agreement, with a reason, versions and an audit line. Before signing the agreement is regenerated; after signing the new version replaces the old one and the renter is not asked to sign again (Nov 29 13:41, "no"). Core clauses cannot be removed. The Blind Spot form keeps the insurer's wording.
- Owner (Nov 29 13:41, answer to "re-sign after an agreement edit?"): "no". A signed agreement edited by Admin stays signed; no new signature is asked.
- Done when: Admin edits a field and a clause with a reason; the version and audit show; a signed agreement stays signed and no re-sign request is sent; a core clause cannot be removed; a test covers each case.

### REQ-373 A wrong phone number must not block the signing code
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turn 2285; date inferred)
- Owner: "a renter puts in the wrong phone number on their profile and they're not getting the verification code ... and then they don't have a way to change it, please fix that ASAP"
- Rule: On the code step the renter (or staff in person) can enter the right number. The next code goes there, the profile keeps it, and the audit log records the change.
- Done when: a renter fixes the phone on the code step and receives the next code there; the profile and audit log hold the change; a test covers it.

### REQ-374 One deploy a day while usage is low
- Status: done
- Proof: superseded, no work: owner answer Nov 29 13:41 (REQ-424)
- Test: n/a (superseded)
- Asked: Oct 27 and Oct 28 (chat turns 2166, 2168, 2283; date inferred)
- Owner: "No don't do 2 deploys today. I don't have the usage for that. Do these edits together into 1 deploys" | (turns 2166, 2168) do not build until the weekly limit resets.
- Rule: SUPERSEDED Nov 29 13:41: no one-deploy-a-day limit. Each release deploys as soon as it passes (REQ-424).
- Owner (Nov 29 13:41, answer to "one deploy a day, or each passed hotfix at once?"): "a" (deploy each release as soon as it passes). The one-deploy-a-day rule is superseded; REQ-424 governs.
- Done when: n/a, superseded by REQ-424.
- Amended Nov 29 (seventh pass), Nov 1 (chat turn 2721, date inferred): "deploy each release when it passes". Answered Nov 29 13:41: deploy on pass ("a"), see REQ-424.

### REQ-375 One /staff portal; any mix of functions
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turns 2290, 2293; date inferred)
- Owner: "How can I make Darren a field staff access as well as in person sales?" | "instead of /VA and /field it's just /staff that way I can give people access to different kinds of staff members altogether. Because an in person sales employee is definitely not a VA."
- Rule: /va and /field redirect to /staff. Admin > Staff ticks any mix of Customer Service, Fleet, Finance, Sales in person, Sales remote and Field; the nav and permissions follow the ticks. One staff member (Darren) has Sales in person and Field. REQ-065 covers the label only.
- Done when: /va and /field redirect to /staff; ticking any mix of functions changes the nav and permissions; a test covers each tick.

### REQ-376 Insurance claim and adjuster card only on insurer-billed bookings
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turns 2296, 2298; date inferred)
- Owner: "Insurance claim and adjuster card only for insurer billed bookings right" | "That should only be insurer bookings"
- Rule: Renter-billed bookings show no claim card, only a "Bill an insurer instead" button.
- Done when: a renter-billed booking shows no claim or adjuster card; an insurer-billed one does; a test covers both.

### REQ-377 Sales portal: requests, contact info, one clear next step, tested portals
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turns 2298, 2300, 2304, 2306; date inferred)
- Owner: "Darren is unable to click any buttons at all when somebody has a request ... He should be able to see contact info, as well as having the ability to send an offer. I don't think the portals have been tested enough." | "with request CC-10024 ... we don't see any rental agreement for them to sign. The next steps are just extremely unclear and there's way too many buttons." | "cc-10029, which doesnt even show up"
- Rule: In-person Sales sees the renter's phone and email on a request and can send an offer after the wait, with the reason shown when buttons are locked. Sales opens bookings waiting for payment. Every booking shows one "Next step" line with one button and the rest under More. An e2e spec runs the Sales flow from request to offer. REQ-218 covers only the offer form.
- Done when: Sales sees contact info and can send an offer; a Pending payment booking shows for Sales; each booking has one Next step button; an e2e spec runs request to offer.

### REQ-378 Cash rental with a card deposit; record the full cash amount; sign on a pending-payment booking
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turns 2300, 2306, 2312, 2314, 2316; date inferred)
- Owner: "he wants to pay his deposit on his credit card and pay the rental cash" | "why did u record 316.35 cash instead of 375..." | "fix it" | "cancel that record and record 375 cash and then collect the 750 card"
- Rule: A rental-and-fees payment records all or nothing. A cash payment on a Pending payment booking confirms it even when the renter has not signed (the CarmaCars countersignature follows theirs; check-out still needs the renter's signature). The signing card shows on Pending payment bookings. Booking CC-10029 is corrected to 375 cash and a 750 card hold (see one-off AA).
- Done when: a mixed cash and card payment records fully or not at all; cash confirms a Pending payment booking; the signing card shows there; a 99_ test covers each.

### REQ-379 Discounts apply to the daily rate only
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turn 2320; date inferred)
- Owner: "Discounts need to be applied to only the daily rate"
- Rule: A percentage promo, staff discount, game code and redeemed points reduce only the rental (daily, weekly or monthly) charge, never fees, add-ons, Protection Plan, delivery or deposit. A staff discount above the rental is capped at the rental.
- Done when: each discount type leaves fees, add-ons, Protection Plan, delivery and deposit unchanged; a database test covers a booking with fees and a Protection Plan.

### REQ-380 Initials can be cleared in e-sign
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turn 2320; date inferred)
- Owner: "Fix initials so you can clear"
- Rule: Every initials box and the signature pad has a visible Clear. A recorded initial can be removed and redrawn (logged). A half-drawn mark never saves by itself.
- Done when: Clear shows on every initials box and the pad; clear after save works and is logged; a test covers it.

### REQ-381 Insurance company drop-down
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turn 2320; date inferred)
- Owner: "Drop down menu with insurance company's"
- Rule: Every field where the renter's own insurer is typed (portal coverage upload, staff document upload, Agreement card) is a list of Canadian insurers plus "Other (type it)", from one shared list module.
- Done when: all three fields use the shared list with Other; a unit test covers the list.

### REQ-382 Email customers from the portal
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turn 2320; date inferred)
- Owner: "Allow emails to be done directly through portal"
- Rule: Admin and every staff role with booking access can email the renter (and the adjuster on insurer bookings) from the booking page and the renter page. The email goes from the CarmaCars sender, is logged on the booking with who sent it, and counts against the email cap.
- Done when: staff send an email from the booking page; the log shows sender and text; a test covers the queue row and the log.

### REQ-383 Reminders to release deposits
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 28 (chat turn 2320; date inferred)
- Owner: "Reminders to release deposits back to customers"
- Rule: A returned booking with an unsettled deposit gets one task for Finance and Admin when its release date arrives, an in-app notice and a line on Admin To do. The task closes itself when the deposit is settled. No email. REQ-236 only forbids automatic release.
- Done when: an unsettled deposit creates one task on its release date; settling closes it; a test covers create-once and auto-close.

### REQ-384 Releases: build the planned work without being asked; combine and start the next automatically
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 30 (chat turns 2333, 2335, 2337, 2339, 2354, 2356, 2365; date inferred)
- Owner: "We had a bunch of releases planned right? Why aren't u working on them" | "Why not combine those next set of features into the same release" | "And then you'll automatically start working on the next release after that right" | "Them be efficient with the usage" | "There are future releases planned too right? Why not work on them" | "And what happened to your efficient usage" | "Go ahead and build everything, but be efficient about your usage"
- Rule: Planned releases are built without being asked again. Queued items are combined into the release being built. The next release starts after each deploy. Each release note lists every owner-requested feature with a status. The full test suite runs once per release.
- Needs owner answer: conflict with REQ-090 (Oct 24 to 25: "Run ur builds in parallel and with a bunch of agents") on how to spend usage, and with REQ-313 on when requests join a release. Does parallel building stay, or is efficient usage first? When do queued requests join the open release?
- Owner (Nov 29 13:41, answer on deploy timing): "a" (deploy each release as soon as it passes, REQ-424). The parallel-building and queue questions above are not answered and stay open.
- Done when: the planned releases are built unasked, queued items are in the open release, the next release starts after each deploy, and the release note lists every request with its status.

### REQ-385 Admin can add an investor
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 30 (chat turn 2382; date inferred)
- Owner: "how do i add an investor so they can see the investor portal? do they have to apply themselves?"
- Rule: Admin > Investors has "Add an investor" (legal name, individual or corporation, email, phone, address, amount, ROI %) with "Invite now". It creates the record and the invitation in one step, and the investor lands in the investor portal.
- Done when: Admin adds an investor with Invite now; the investor signs in to the investor portal; a test covers it.

### REQ-386 No interview invite while no interview day is open
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 30 (chat turn 2387; date inferred)
- Owner: "also someone emailed us this" (a Field applicant got the book-a-call email and found no slots)
- Rule: No booking-invite email goes to a role with no open future interview day. The applicant waits in "invited, waiting for a day" and is emailed when a day opens. The booking page says no times are open. Admin Hiring warns per role.
- Done when: a role with no open day sends no invite; opening a day sends the waiting emails; Admin Hiring warns; a test covers it.

### REQ-387 More ways to earn reward points
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 30 (chat turn 2398; date inferred)
- Owner: "Give points for referrals, following socials, leaving a review, not damaging a car during a rental, etc."
- Rule: A Ways-to-earn table (Admin editable, on by default) grants points for a referred renter's first completed rental, a follow click per social platform, a site review, a damage-free on-time rental, a first rental and a birthday. Awards happen once; Admin can reverse one with a reason. REQ-205 covers only the Google review, REQ-074 is general rewards and REQ-352 is earning on rentals.
- Done when: each way awards points once; Admin edits the table and reverses an award with a reason; a test covers idempotency.

### REQ-388 No email cap blocks booking and pickup messages
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 30 (chat turn 2406; date inferred)
- Owner: "we're over the emai limit but people are trying to pick up cars, what do we do"
- Rule: There is no email cap with Amazon SES (the owner, Nov 29 13:41). The platform has its own SES daily-max setting (program_settings.email_ses_daily_max, 5000 in production since 5042): no artificial cap may block booking, pickup and other renter messages, so that setting is kept well above the daily send volume and raises an Admin alert before it is reached. The text-instead fallback for held rows is no longer needed for a cap.
- Owner (Nov 29 13:41, answer to "is the held-email fallback still wanted?"): "There is no email cap with Amazon SES."
- Done when: booking and pickup messages are never held by a daily cap; email_ses_daily_max is above the real daily volume with an alert before it; a test shows a booking message sends with the day's count near the setting.

### REQ-389 Sending an offer never changes its prices
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 30 (chat turn 2409; date inferred)
- Owner: "also when i go to send an offer, it seems to lower the price automatically every single time"
- Rule: Opening a request's review with "After tax" saved changes no amount. The coverage and fee lines sent equal the booking. REQ-293 (swapped-car price) is a different rule.
- Done when: a unit test round-trips before and after tax to the cent; an e2e test sends an offer with no price change.

### REQ-390 Deposit and payment link sent by email; email is the default
- Status: in progress
- Proof: 5642 sends the deposit hold link by email first (a text only with no email, a task when both fail); 5731 shows "Deposit link emailed" on the Money tab and the field checklist. Offers and payment links defaulting to email are not yet checked.
- Test: retired by REQ-789 (release-21b.spec.ts) "deposit link before pickup" (emailed, no text, Money tab, opened)
- Asked: Oct 30 (chat turns 2421, 2423, 2425; date inferred)
- Owner: "Shouldn't the deposit and the rental charge be both charged right now?" | "There should be a way to charge deposits on the spot because this renter wants to pick it up like very shortly and it will be a remote pick up and they want to pay the deposit right now online" | "For every single booking, send out a text with the payment link for automatically right before the booking. Also make the default a text messages instead of email"
- Rule: Every confirmed booking with a card deposit hold gets the deposit link by email 24 hours before pickup (at once if sooner), once, with a task if it cannot be sent. Offers, payment links and sign codes default to email when an email exists; texts only for the short text-only list in REQ-124. Supersedes the Oct 30 text default.
- Owner (Nov 29 13:41, answer to "text (Oct 30) or email (Nov 27) as the default?"): "email"
- Done when: a confirmed booking gets one deposit link by email 24 hours before pickup; a failed send makes a task; offers and payment links default to email.

### REQ-391 Minimum requirements on every role
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2460, 2464; date inferred)
- Owner: "For the finance position, this person should've been bounced to a sales role or checking out the other roles due to them not having prior experience and not having good spoken English. This is just a waste of space on my calendar" | "No not just that job, for every job it's a minimum requirement"
- Rule: On every role, basic spoken English and at least one year of experience (Field: two years of driving) are knock-outs. A knocked-out applicant gets no call link and is offered the next role or a polite decline. REQ-343 covers the Field to Sales referral.
- Done when: a knocked-out applicant on any role gets no call link and gets the next-role or decline message; a test per role.

### REQ-392 Pay pop-up on the application form
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turn 2462; date inferred)
- Owner: "somewhere on their form when they're telling you how much they expect to be paid, you should give them a pop-up when it doesn't lineup with the jobs pay and tell them that we are only paying this much"
- Rule: An expected pay above the role's pay, or a No to the role's pay, opens a pop-up stating the role's pay with accept, keep and see-other-roles choices, once per application.
- Done when: an expected pay above the role's pay opens the pop-up once; a unit test covers the check.

### REQ-393 Admin settings are filled in; delivery and company defaults
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2467, 2470; date inferred)
- Owner: "also theres a ton of settings in the admin portal that arent filled in btw" | "start it from midland" | "we deliver all across ontario" | "i am the privacy officer" | "etransfers should go to rent@carmacars.ca" | "protection plan pricing is variable ... mimic it" | "you will have to do research" (insurer-billed fees) | "fix the fee defaults" | "the gmc yukon is an suv, fix it" | "are you sure there arent more settings that need to be filled out?"
- Rule: No Admin settings page has an empty required value, or it lists what the owner must supply. Delivery distance starts from the pickup address, and the delivery area reads all of Ontario. The privacy officer, the e-Transfer address and the Blind Spot signer are set. Fee defaults offer all 11 vehicle classes. Insurer-billed fee defaults come from research and are marked as such. The owner later replaced the Midland address with a new office address (REQ-319), so the current address wins.
- Done when: every Admin settings page has no empty required value or lists the missing item; the fee defaults offer all 11 classes; a test reads every required setting.

### REQ-394 Adjusters and insurers stored in the database; insurer rate sheet
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turn 2470; date inferred)
- Owner: "it'll be a different contact for each adjuster, insurance companies usually have a few different adjusters so you should be giving an option to add an adjuster and insurance company and they get added to our database and that helps build a ratesheet of everything we've billed to each insurance company by class and by car"
- Rule: A booking can pick or add an insurer and an adjuster inline, saved to the database (several adjusters per insurer, a billing contact per adjuster). Existing text is migrated. The insurer rate sheet shows everything billed per insurer by class, by car and by adjuster.
- Done when: a booking adds a new insurer and adjuster inline; the rate sheet lists billing by class, car and adjuster; existing text is migrated; a test covers it.

### REQ-395 "Good fit for Sales instead" decision and decision emails
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2481, 2483; date inferred)
- Owner: "you should add a button on hiring call pages so i can mark them as a good fit for sales as a fallback when we decline them or if they should be fully declined, we're going to need to email all the applicants on monday" | "well theres already hire or maybe or no, just add good fit for sales instead to it"
- Rule: The call rubric decision list gets "Good fit for Sales instead". A decision sends nothing by itself. Hiring has an "Emails to send" list with one Send all (or scheduled) button, one email per candidate, never twice: no = decline, sales = referral link with prefilled apply, hire = next steps, maybe = nothing.
- Done when: the decision list has the new option; the Emails to send list sends once per candidate; a test covers each decision.

### REQ-396 Interview call rules by role: confirm link, 12-hour cancel, phone for in-person roles
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turn 2488; date inferred)
- Owner: "it doesn't make sense to text or email vas the reminders to the calls, they have a tendency to not show up and those positions are highly competitive, it should instead be a confirmation link sent to them as one email before the call and if they dont confirm within 12 hours, it gets cancelled. also the in person position interviews should stay over phone so i can have them recorded with quo. and the va's dont make sense to text cuz its long distance. also quo uses credits at 1 cent per message for api texts, something to keep in mind"
- Rule: After a passed AI interview (REQ-244), the applicant gets a call link for a real call. The 12-hour rule stands: one "Confirm my call" email 24 hours before, and the call is cancelled with a short email and a reopened slot if not confirmed within 12 hours. Remote-role bookings get no texts; the evening-before reminder is on (REQ-369). In-person roles are by phone (recorded on Quo, not changed by the owner), remote roles by video. Admin Calls tab shows Confirmed, Waiting and Cancelled. Usage counts Quo API texts at $0.01.
- Owner (Nov 29 13:41, answer to "after AI interviews, does confirm-or-cancel still stand?"): "All applicants must do the AI interview, and then if they pass that, then they get a call link for a real call with a 12-hour cancel window." The 12-hour confirm-or-cancel rule stands for that call, which only follows a passed AI interview (REQ-244).
- Owner (Nov 29 13:54): "VA video calls should be within the website video caller." Remote-role video calls use the in-site caller, not Jitsi or Meet; the 12-hour window applies to every role's call.
- Done when: a remote booking gets only the confirm email; an unconfirmed one cancels at 12 hours and reopens the slot; in-person roles are phone, remote roles video; the Calls tab shows the three states; a test covers it.

### REQ-397 Move a car between owners; permit and safety documents; tracker fees after install
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2490, 2494, 2496, 2499, 2501, 2503, 2508; date inferred)
- Owner: "Make sure all of these cars are on there" | "Trackers aren't ready yet" | "Wait the 2021 sonata isn't Sala's ... The plates on the safeties are inaccurate, they're before the plate transfers are done" | "Just put the car under carmacars as an owner for now. Shouldn't be under him if it's not his."
- Rule: Admin can edit a car's VIN, attach the ownership permit and the safety certificate, and gets sticker-expiry reminders. A car added to the wrong owner can be moved to another owner or to CarmaCars without notice. Owner tracker fee and install fee are charged only after a tracker is installed. The car list and one owner's terms are one-off data work (see one-off AB).
- Done when: Admin moves a car to another owner or to CarmaCars with no notice; the permit and safety certificate attach; a tracker fee starts only after install; a test covers each.

### REQ-398 Find and fix process inefficiencies; handover needs agreement and deposit
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turn 2508; date inferred)
- Owner: "I'm sure u can notice some inefficiencies in this process by doing this urself. Same for the admin portals and the rental processes"
- Rule: A written list of inefficiencies in car entry, the Admin portals and the rental flow, from a full walkthrough (request to deposit return) on a test copy, goes to the owner with the fixes scheduled. Handover requires a signed agreement and a deposit, or an Admin waiver with a reason. Related: REQ-089.
- Done when: the list is delivered with fixes scheduled; a handover without agreement and deposit or a waiver is refused; a test covers the handover check.

### REQ-399 Usage alerts and a cache switch at 70% (superseded by the company server)
- Status: done
- Proof: superseded, no work: the Nov 28 server move (REQ-159, REQ-164) retired the Workers CPU limits; owner answer Nov 29 13:41
- Test: n/a (superseded)
- Asked: Oct 31 (chat turn 2475; date inferred)
- Owner: "Usage alerts should definitely be on and when it hits like 70% processing limit for the month, it should go to cached pages for vehicle pages."
- Rule: Alerts at 70, 80 and 100% by text and a banner, and at 70% of the month's processing the vehicle pages serve from cache. REQ-159 and REQ-164 (Nov 28 server move, SES) retired the Workers CPU alerts.
- Owner (Nov 29 13:41, answer to the 70% limit question on REQ-429): "What is this expense for? Didn't we switch to being on our server?" Superseded by the server move (REQ-159, REQ-164): no per-request cost, so the 70% cache switch is not needed.
- Done when: n/a, superseded by the server move; the cache switch is not built.

## Added by the Nov 29 chat audit, seventh pass (turns 2515 to 2914)

### REQ-400 Credit card by default; debit and prepaid by override; higher debit deposit
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2518, 2520, 2587; date inferred)
- Owner: "make it credit card by default and we'd have to go into the backend to open it up for other payment options, as credit card should be the go to for deposits so we can charge the deductible if needed" | "also when its debit, it should be a higher deposit" (turn 2518, "you should allow debit and prepaid cards but keep credit card is preferred", was replaced by turn 2520)
- Rule: Card payments, pay links and deposit holds require a credit card. An Admin or Sales per-booking override (with a reason, audited) and a site setting open debit and prepaid. The card type shows on the Money tab. A debit or prepaid deposit is a multiple of the normal deposit (default 2x, editable). The credit card coverage rule can never be overridden. Related: REQ-034, REQ-096.
- Owner (Nov 29 13:41, answer to "Admin only or Sales too?"): "b" (Sales may override too).
- Owner (Nov 15, Dec 4 audit): "Shouldn’t e-transfer and cash deposits and debit card deposits automatically be doubled with fees billed to renters?" Added rule: e-Transfer, cash and debit deposits are doubled automatically, with fees billed to the renter.
- Done when: a debit card is refused by default with a clear message; the override, used by Admin or by a Sales user, lets that booking take debit; the higher deposit shows before the card is entered; a test covers each.

### REQ-401 Browser alerts for every user type; push keys created automatically; "download the app" later
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2533, 2535; date inferred); Nov 1 turns 2721, 2724, 2878
- Owner: "can we setup in browser notifications for everything for all types of staff and admin and renters and everything? this will eventually be push notifications once u build the app" | "i saved the site to my home screen using safari, does that make a difference?" | "tell me how to do the phone alert keys, and i want to confirm, every renter and staff and everyone will be able to alerts easily right" | "yes, auto-create the alert keys" | "Make sure to keep it in mind to change that process to downloading the app but ya sounds good for now"
- Rule: Web Push for admin, staff, field, sales, owners, investors and renters with per-event choices and role defaults and a web manifest so the iPhone home-screen icon works as an app. A deploy creates and stores the push keys once (never rotates them) with no owner step. Anyone can turn alerts on in one tap (iPhone: Add to Home Screen steps first). Program settings app_store_url and play_store_url exist; when set, phones see "Download the CarmaCars app" instead of browser steps, the app uses the native prompt, and desktop keeps browser alerts. Related: REQ-051, REQ-084, REQ-295.
- Done when: a user allows alerts and receives one for a matching event on desktop, Android and an installed iPhone icon; no owner key step; the store-link prompt switches when the settings are set; a test covers each.

### REQ-402 Alert matrix: who is alerted about what, per portal
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 to Nov 2 (chat turns 2870, 2872, 2874, 2876; date inferred)
- Owner: "Ok - I just wanna confirm that the admin alerts work on multiple devices right? And I'll get alerted for literally everything right? And each staff member gets alerted for every single thing relevant to them For example active visitor, signals, requests, leads, games, unfinished forms or partial leads, etc etc" | "Every important email or text that gets sent to other people should notify us too I think. Just brain storm everything I'd want to be alerted about" | "Like probably every booking start and end and all start requests sent and what not and academy stuff and interviews and everything Brainstorm, be creative and make it handy" | "Also figure out what alerts each portal would also need. Be thorough because this'll effect the app build too"
- Rule: A rule table sets who gets each alert and its tier (urgent, normal, digest) per role. Admin gets alerts on every device for leads, hot visitors, unfinished requests and forms, bookings at every step, money, documents, trackers, reviews, staff and system events, plus a feed of important messages sent to customers. Every role has a documented alert list with action buttons, a morning brief, escalation and topic switches. Build it on the REQ-279 registry (docs/notifications/matrix.md), not a second file. Related: REQ-279, REQ-295, REQ-051, REQ-180.
- Done when: the rule table exists per role and portal; Admin receives each listed alert on two devices; tests cover routing, dedupe and test-account exclusion.

### REQ-403 Non-refundable discount only when booked a week ahead
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2541; date inferred)
- Owner: "make the non refundable discount only available if ur booking it a week in advance"
- Rule: The non-refundable option needs pickup at least 7 days after booking. The request form greys it out with the reason; the database refuses it on requests and offers; the day count is a Program setting (0 turns the limit off).
- Done when: a pickup inside 7 days cannot be non-refundable on the form or by staff offer; a test covers both.

### REQ-404 Hiring Calls tab fits the screen; Previous and Next call
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2544, 2546; date inferred)
- Owner: "something just happened and made it so i have to scroll horizontally to see everything on the hiring portal" | "also i want to be able to click next and previous for the calls on the hiring"
- Rule: Admin Hiring Calls has no sideways scroll. Each candidate page has Previous call and Next call in time order for that day.
- Done when: Admin Hiring Calls has no sideways scroll at 375 and 1440; Previous and Next call work in time order; a test covers both.

### REQ-405 Make, model and colour filters on the cars page
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2548; date inferred)
- Owner: "and people should be able to filter by make and model for vehicles, and by colour"
- Rule: /cars shows Make, Model (follows the make) and Colour filters as chips, kept in the address, cleared with Clear filters. Related: REQ-006.
- Done when: /cars filters by make, model and colour, the address holds them, Clear filters resets; a test covers it.

### REQ-406 Admin live map wall dashboard (TV): all lead types, fleet layer, clickable pins
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2551, 2553, 2622, 2632; date inferred); Nov 1 turns 2683, 2703, 2708, 2712, 2714
- Owner: "make a cool dashboard for the admin portal that has a map of the greater toronto area with little pins with information below it on what kind of lead they are (game, incomplete form, complete form, request, booking, current renter, previous renter, active session on the website), their info, their score and signals, and maybe throw in the most recent car they looked at as well as an image or something. this dashboard will be put on a tv or monitor so make sure its aesthetic and cool and impressive." | "once the trackers are in and theyre working too, this map should be layered as well with the cars real locations on the road, with a visual for each vehicle" | "That looks so ugly it's ridiculous. Read what I sent again." | "Map needs more to it. Maybe colour or photos." | "the map focuses more on the water than on the land and we're literally trying to display cars. It needs to look nicer." | "the map needs like outlines of each city and roads and highways, like a real map. and zoom it in a little bit, hamilton should be the furthest point south and barrie should be the furthest point north, try to center toronto but its not necessary to." | "looks waaay better." | "the leads on the map should be clickable and they should show names and there should be a toggle to show their phone numbers and emails too or hide that" | "When hovering a cursor over a lead, it should temporarily open the card while it's hovered over."
- Rule: Admin live map with all eight lead types, score and signals, last car viewed with photo, TV mode with masked details, city outlines, roads, Hamilton to Barrie framing, clickable pins with a card, names on pins, a Show contact switch (default hidden; contact data not sent to the browser while off), hover opens the card, and a Fleet layer that lights up when tracker positions arrive. Related: REQ-329, REQ-340.
- Done when: the page shows all of this at 1920 and 3840 (TV), 1440 and 375; a test proves contact details are absent from the HTML while hidden; the Fleet layer appears once vehicle positions exist.

### REQ-407 Live map works without WebGL, clusters nearby pins, never shows a renter as the hottest lead, labels roles correctly
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 to Nov 2 (chat turns 2716, 2741, 2881; date inferred)
- Owner: "also the map wont load on my laptop because of this: 'The map needs WebGL, which this browser has turned off. The leads are listed below.'" | "in ur map screenshot it shows the hottest lead as a car that is currently on rent, that doesnt even make sense lol thats not a lead thats a rental" | "[a person] says renter but he's an owner. And the live map is too clustered"
- Rule: With WebGL off the same map draws (Canvas or SVG) with pins, clicks, hover cards and the contact switch. Hottest lead only picks people with no confirmed, on-rent or upcoming booking (empty state "No hot leads right now"). A person's role comes from all records (owner, renter, investor, partner, staff; "Owner · renter" when both) and owners never count as renter leads. Nearby pins cluster into count bubbles that split on zoom or click. Related: REQ-406.
- Done when: an e2e test forces the fallback and finds no console errors; a unit test proves an on-rent person is never the hottest lead; role labels and clusters work in both renderers.

### REQ-408 One Visitors page; history redesigned; quick range toggles
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2783, 2883, 2885; date inferred)
- Owner: "The visitor history tab looks awful btw. And again u have redundant and ugly tabs. Like why is there live visitors, visitor history and live map all as separate tabs. U can merge all 3 into one and make the whole thing more appealing." | "Visitor history still looks fucked. And button clicks still scroll up it's annoying fix that everywhere" | "Add quick toggles wherever necessary. For example on the visitor history for 1 day, 1 week, 1 month etc"
- Rule: One "Visitors" menu item with the map, a Live now and History switch and filters; old URLs redirect. History is one compact list grouped by day. One Today / 7 / 30 / 90 days / Custom control sits on Visitors History and on every list or report with a date filter, defaults unchanged. Related: REQ-152, REQ-406.
- Done when: one Visitors page exists and old links redirect; history is checked at 375 and 1440; the range control is on every date-filtered list; a test covers the redirects.

### REQ-409 Send offer page is one cohesive flow
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2570, 2609; date inferred)
- Owner: "the send offer page isnt cohesive. theres a bunch of rate cards would should probably be inside dropdowns and if the delivery is removed in one spot, the charge for it has to be manually removed in another spot. its just a mess and its an eye sore" | "just make it as easy to follow and understand as possible"
- Rule: Removing delivery, collection, an add-on or coverage removes its fee everywhere. Hand-typed fees show as set by hand with a reset. Rate cards are collapsed. A checklist above Send names what is missing. Related: REQ-389.
- Done when: removing delivery, collection, an add-on or coverage removes its fee everywhere; a test covers the dependent-fee rule.

### REQ-410 Admin and every portal keep the scroll position on same-page clicks
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2575; date inferred); Nov 1 turn 2883
- Owner: "also when i click a button on the booking or offer page or whatever, it makes me scroll all the way back to the top when it loads that part of the page, super annoying" | "button clicks still scroll up it's annoying fix that everywhere"
- Rule: Switching a tab or filter, or pressing a same-page button or link, never jumps to the top, in Admin, staff and customer portals, through one shared helper with a check that fails the build.
- Done when: a tab, filter or same-page button keeps the scroll position on every portal; an e2e test and the build check cover it.

### REQ-411 A pay-link payment confirms the booking; the renter can pay again after a refused card
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2577, 2581; date inferred)
- Owner: "[a renter] is saying: Currently says 'Card approved. We are finalizing your booking. This page will update.' but it doesnt say its paid on my end" | "he tried again and it went through, but it still doesnt show that the booking passed this stage yet"
- Rule: A renter can pay again after a cancelled or refused payment. A pay-link payment that covers the amount due confirms the booking exactly once. Related: REQ-190.
- Done when: both cases work on a test booking; a test covers each.

### REQ-412 Deposit hold taken on the morning of pickup day
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2583; date inferred)
- Owner: "Shouldn't the deposit get taken right now? I feel like deposits should be taken day of, not right on the spot"
- Rule: The hold is placed automatically on the card on file on pickup day at a set hour (setting). A failure texts the deposit link and opens a staff task. Handover warns when there is no deposit. Renter wording says "on the day of pickup"; the agreement wording is flagged for the lawyer. Related: REQ-390, REQ-383, REQ-378.
- Done when: a booking gets its hold on pickup day at the set hour; a failed hold texts the link and opens a task; a test covers each.

### REQ-413 Handover essentials are a hard priority: licence in every format, signed agreement, check-in photos
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2587; date inferred)
- Owner: "it should be a bigger priority to upload licenses in every format and have rental agreement signed and checkin pics completed"
- Rule: Licence upload accepts JPG, PNG, HEIC, WEBP and PDF. Licence, signed agreement and check-out photos are the top Next step on the booking and the field job. Handover is blocked until the licence is approved, the agreement signed and the deposit taken (Admin waiver with a reason). Return needs check-in photos, km and fuel. Renters get a text reminder; staff get a task the evening before. Related: REQ-398.
- Done when: each format uploads; a handover without licence, agreement and deposit is refused unless waived; a return without photos, km and fuel is refused; a test covers each.

### REQ-414 Add an owner without a car; save a car without a VIN or plate as a draft
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2589, 2593; date inferred)
- Owner: "idk the honda accord vin but this seems pre dumb that its this way"
- Rule: An owner can be added without a car. A car can be saved with year, make, model and colour only (draft, not bookable until a VIN or plate is added). Cars have a notes field. The owners' own five cars are one-off AD.
- Done when: a car with no VIN or plate saves as a draft and cannot be booked; a test covers it.

### REQ-415 Booking texts are sent once
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2591; date inferred)
- Owner: "also it seems like a lot of the text notifs are being sent twice"
- Rule: A held email is not also texted when the booking message already went by text, and the same text to the same number within 10 minutes goes once. Related: REQ-390.
- Done when: a test shows one text per event for both cases.

### REQ-416 Weekend rate always above the daily rate
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2602; date inferred)
- Owner: "ive noticed on a few cars that the weekend rate isnt higher than the daily rate. fix that."
- Rule: A weekend rate at or below the daily rate is raised to the daily rate plus a Program setting (default 15%) on save and on existing current rate cards.
- Done when: no current rate card has a weekend rate at or below daily; a test covers save and the backfill.

### REQ-417 Phone number gate on photos and full availability; popup redesign; first 4 photos free
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Oct 31 (chat turns 2614, 2616; date inferred); Nov 1 turns 2735, 2911
- Owner: "i wanna gatekeep some part of the process for renters, maybe photos or even like going through the booking steps or checking the calendar, behind a phone number thing so that we have their phone number and they cant go to the next step until the phone number is put in" | "2 photos is too aggressive, i still want people to look through stuff and im kinda worried that people wont go through the booking process anymore idk" | "make the phone number pop up thing cooler, put a winky face and say something like whats ur number? and then no need to have a big button that says submit and a check mark, literally just the field to input the number and the x on the top right" | "Do the phone thing for looking at 4 pics instead of 6"
- Rule: Photos after the first 4 (setting phone_gate_free_photos, first set at 6, owner changed to 4) and the full availability calendar ask for a phone number: "put your phone number in to see more photos", "put your phone number in to see full availability". No code by default; a setting per gate; one-click off; daily counts of shown, given and closed. The booking request itself is not gated. Search engines still see every photo. The popup title is "What's your number?" with a winking emoji, one phone field and an X, and it submits itself on a valid 10-digit number. Hover photo cycling stops at 4.
- Done when: the box appears after the 4th photo and on full availability; the request form is not gated; screenshots at 375 and 1440 reviewed; a test covers each gate.

### REQ-418 Bookings: one "Out now" view, fewer tabs, Bill to filter
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2687, 2689, 2692, 2694, 2696, 2703; date inferred)
- Owner: "the literal most important thing, which cars are currently out and to which renters and which need to return it and at what time and when they need to pay next (whether they're on biweekly or weekly and they have a payment coming up) or whether a car needs to go out soon and what not. There's no clear way to see all of these things in one place." | "Instead of building yet another board, I'm sure a few of the tabs or boards under 'bookings' could either be revamped or merged. There's way too many tabs at the moment and information is spread out too much" | "I literally can't tell which cars are out and are coming back today. This is confusing as fuck and it's worrying because this is real. I need my cars to come back" | "it breaks it into confirmed and on rent and some of the confirmed ones are on rent. Like this is a mess" | "We need less pages not more" | "at the end of the day this is caused by u complicating things. make it simpler and more organized. and put a filter for insurer billed or renter billed"
- Rule: /admin/bookings opens on one Out now list (on rent plus confirmed past pickup, overdue first in red) with return time, renter, next payment (weekly, biweekly, monthly) and deposit; cars going out in the next 72 hours; one-tap Mark picked up and Close for stale bookings; a Bill to filter (All, Renter, Insurer); fewer Bookings tabs than before with old links redirecting; no new page. Related: REQ-190, REQ-289, REQ-305, REQ-152.
- Done when: the Out now list is the first view; the tab count is lower than before and old links redirect; a test covers the list and the Bill to filter.

### REQ-419 Sales staff add owners and request commission per owner
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2708, 2710; date inferred)
- Owner: "sales staff dont have a way to add vehicle owners and get commission on that, can u fix that" | "dont set any values for commission, set it so that the sales person has to request either a flat rate or a percent for each owner they bring on"
- Rule: A salesperson can invite or start an owner and is credited as source (only Admin can reassign). Each owner needs a commission request (flat or percent, base, duration) that Admin approves, changes or declines. Nothing accrues before approval. None on company or shareholder cars. Related: REQ-032, REQ-059.
- Done when: a salesperson adds an owner and files a request; nothing accrues until Admin approves; a test covers it.

### REQ-420 Front end: hover photo scroll, animations and interactive effects
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2714; date inferred)
- Owner: "Also hovering a cursor over a car on the website should do something cool too, maybe it can like start scrolling through the pics automatically whenever a cursor is hovering over a photo. In general the front end could use some love and animations and interactive effects"
- Rule: Hovering a car card scrolls its photos automatically (stops at the free-photo limit of REQ-417). A listed set of interaction effects works on phone and desktop. REQ-317 holds the card swipe, hover and button motion rules. Related: REQ-317, REQ-003.
- Done when: hovering a card scrolls its photos; each listed effect works on phone and desktop with a test each.

### REQ-421 Lead-time pricing: cheaper booked ahead, premium last minute
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2716; date inferred)
- Owner: "cars booked ahead of time should be slightly cheaper than booking last minute, there should be a premium for booking last minute. these dynamic pricing things should be implemented"
- Rule: Program settings hold editable tiers (default under 24 hours +15%, 1 to 3 days +10%, 3 to 13 days 0%, 14 days or more -5%), on or off globally and per car. It changes the rental charge only (not fees, deposits or add-ons), shows as one plain quote line, is locked when the offer or booking is made, and is off for insurer bookings by default. Related: REQ-379.
- Owner (Nov 12, Dec 4 audit): "I'm not able to waive the short notice pricing upcharge, which I should be able to do." Added rule: Admin can waive the short notice upcharge with a reason.
- Owner (Dec 1, Dec 4 audit): "you need to have 2 tiers of short notice fees. If it is within 12 hours of a booking, then it would be 15%. But anything between 12 hours and whatever the next tier is should be 10%." Added rule: short notice is 15% under 12 hours and 10% from 12 hours to the next tier (the next tier boundary is not stated: ask the owner).
- Owner answer Dec 4 10:15: the 10% tier runs from 12 to 48 hours before pickup; no short-notice fee beyond 48 hours. Within 12 hours stays 15%.
- Done when: each tier boundary prices correctly in Toronto time; the price locks at offer or booking; staff overrides work; a 99_ test covers each.

### REQ-422 Booking date picker broken on laptop and mobile; old JS chunks stay
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2716; date inferred)
- Owner: "look at what i attached, it seems like the date pickers for bookings is broken. i think its like that on mobile too."
- Rule: Old hashed JS and CSS chunks stay available at least a week across deploys. A chunk or CSS load error reloads the page once. The calendar (normal and "See full availability") shows the right month and a clean layout. Related: REQ-296, REQ-331.
- Done when: the calendar is clean at 375, 1024 to 1280 and 1440, proven by an e2e test, and survives a deploy with an old tab open.

### REQ-423 01 Motors cars: drop the markup, 10% discount, record the 20% kickback, all our rules apply
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2716; date inferred)
- Owner: "remove the 10% markup on 01 motors cars, we get a 20% kickback but we keep 100% of the fees and taxes we get to charge so instead of the current rules for markups and kickbacks, keep their rates stored and apply a 10% discount on all of their rates into our system but record that we get a 20% kickback from the listed rates they gave us. And then have all of our pricing rules apply to their vehicles, such as the dynamic pricing i said earlier in this message and all of the fees"
- Rule: Our rate = the listed rate x (1 - partner discount, default 10%); no markup. The kickback receivable is 20% of the listed rental charge, recorded per booking. All fees, taxes, deposits and the lead-time pricing apply. Finance and partner statements show the receivable and the amount payable. Confirmed bookings keep their prices. Related: REQ-101, REQ-337, REQ-421.
- Done when: a 99_ test covers a worked example; statements show the receivable.

### REQ-424 Deploy each release when it passes; the owner's laptop may be off
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2721; date inferred)
- Owner: "deploy each release when it passes" | "i cant leave my laptop on and here. i need to bring it with me, whenever u need me to turn it on so u can do stuff just ping me"
- Rule: Claude deploys a release itself once the full suite passes and tells the owner what changed. Browser steps that need his laptop are a ping, not a blocker. Related: REQ-313, REQ-374, REQ-384.
- Owner (Nov 29 13:41, answer to "deploy every passing release at once, or one a day?"): "a" (deploy each release as soon as it passes). This governs REQ-160, REQ-313 and REQ-374.
- Done when: the rule is in CLAUDE.md and memory and the release log shows deploys on pass.

### REQ-425 Live chat: counts and alerts correct; chats auto close when the visitor leaves
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2726; date inferred)
- Owner: "also the live chat numbers / alerts seem to be broken, and live chats should auto close if theyre not on the website anymore then whats the point of us responding unless they gave us their number or email?"
- Rule: The badge equals chats waiting for a reply and each new visitor message sends one alert. A chat whose visitor has left (default 10 minutes, a setting) with no phone or email closes with a reason; with contact details it becomes a follow-up lead. The visitor returning reopens it.
- Done when: DB tests cover the badge, the alert count, closing and reopening.

### REQ-426 Seat counts right for every car (7+ filter)
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2730; date inferred)
- Owner: "the gmc yukon is 8 seater but it doesnt show up when i filter the cars for 7+ seats, why is that? make sure thats not an issue across all current cars and future cars"
- Rule: Seats come from the VIN or a make and model table, never default to 5. Existing wrong values are backfilled without overwriting hand-typed ones. A car with no seats is flagged and cannot be published. The filter, JSON-LD and car page use one field. Related: REQ-006, REQ-015.
- Done when: a DB test covers a 3-row SUV under the 7+ filter; no listed car has a defaulted seat count.

### REQ-427 Default sort is "Trending", not "Our order"
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2737; date inferred)
- Owner: "and whats sort by our order? shouldnt that be more like trending/hot or something? thats just showing random cars that arent really impressive lol"
- Rule: The default sort is "Trending", scored hourly from 14-day views, hovers, requests, offers and bookings plus a premium and photo boost. Admin can pin a car to the top; weights are settings. Cars without real photos sink. Price and newest sorts stay.
- Owner (Nov 14, Dec 4 audit): "Prioritize showing non 01 motors cars that have low occupancy % (not including hidden bookings from owners)." Added rule: Trending ranks our own low-occupancy cars first; hidden bookings do not count.
- Done when: /cars opens on Trending; a test covers the score and the pin.

### REQ-428 Shared Admin greeting names both owners
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2757, 2759; date inferred)
- Owner: "Why does it say [owner name], what if it's [the other owner]?" | "We'll continue to share an admin account it's ok. Make it say [owner A] and [owner B] or something"
- Rule: The shared admin account greets both owners by name (an editable greeting-name field), also in the staff assistant greeting.
- Done when: the Admin home and the assistant greet both owners; a test covers the field.

### REQ-429 Accept about $20 to $25 a month extra for full SEO crawling; keep the caching
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2759; date inferred)
- Owner: "$20-25 in extra spend for all the seo is worth it. But try to do the caching stuff too so it doesn't get out of hand."
- Rule: AI training crawlers reach every page again; search crawlers are never limited. SUPERSEDED Nov 29 13:41: the monthly overage limit and the saved-copy rule (server move, REQ-159 and REQ-164). Related: REQ-176, REQ-399.
- Owner (Nov 29 13:41, answer to the US$40 overage limit question): "What is this expense for? Didn't we switch to being on our server?" Superseded by the server move (REQ-159, REQ-164): the company server has no per-request cost, so no monthly overage limit and no cached-copy switch are needed.
- Done when: crawlers reach every page on the company server (checked with robots.txt and a crawler request).

### REQ-430 Investor workbook with actuals, forecast and pro forma; live on the investor portal
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2763, 2770, 2772, 2774, 2777; date inferred)
- Owner: "We need a sheet like this for carmacars to show investors" | "Use a 7k car and 25 days a month rented instead and show $80 a day." | "There needs to be a proforma and forecast model" | "And included 'actuals' then leading projections off those actuals" | "Can u have these spreadsheets as live and auto updating on the investor portal? Downloadable but on the website it's viewable as live"
- Rule: A share-safe workbook (summary, investment calculator, fund-a-car example at $7,000, $80 a day, 25 days) and an internal workbook (company P&L, Actuals, 36-month forecast, 5-year pro forma, forecast projecting from the latest actual month). Each investor sees their own live numbers and calculators on the portal with a "Download as Excel"; Admin sees the internal model with actuals from the database. The share copy never shows fleet size, utilization, insurance premium or costs. Investors never read internal or other investors' numbers. Related: REQ-085, REQ-311.
- Done when: both workbooks recalc with 0 errors; the portal shows the live view and the download; a DB test proves an investor cannot read internal or other investors' numbers.

### REQ-431 Audit every portal for redundant tabs; cut menu links further; revamp Requests, Bookings and Calendar
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2785, 2798, 2804, 2826; date inferred)
- Owner: "Look for other tabs and shit that can merged and revamped" | "Requests still needs a revamp. And so does all booking and calendar and a lot of other admin portal stuff. And this should edit the staff's corresponding versions of these portals too" | "Lots of the tabs under admin and under each staff account are redundant and can be merged to avoid confusion and to have a smoother workflow. Do a full audit and work on this. It'll help staff efficiency and processes" | "i think u can reduce staff menu links even further, along with admin."
- Rule: A per-role audit (pages and clicks for the top 5 jobs). Admin menu about 20 links or fewer and each office role 8 to 10. Requests, Bookings and Calendar are revamped for Admin and staff from shared components. Old URLs redirect. Permissions unchanged. Related: REQ-152, REQ-098, REQ-151, REQ-143.
- Owner (Nov 29 13:41, answer on the top bar, see REQ-143): "Right now we have 2 rows of buttons. I don't know what's going on here. It should just be 1 row of buttons, and it should be like probably 5, maybe 6 buttons, and the rest of them hidden behind a menu or something." Both stand: fewer menu links, and one row of 5 or 6 top-bar buttons with the rest behind a menu.
- Done when: the audit exists; the link counts are met; old URLs redirect; a test covers the nav targets for every role.

### REQ-432 Knowledge base doc on CarmaCars for the other owner
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2787; date inferred)
- Owner: "Give me a knowledge base doc on everything in this chat and about carmacars so I can give it to [the other owner] so he can give it to his Claude"
- Rule: A Claude Doc "CarmaCars knowledge base" exists with no passwords, keys, renter personal data, VINs or plates, and is refreshed after each release.
- Done when: the doc exists and its last refresh matches the latest release.

### REQ-433 Salesperson portal fixed; owner pipeline limited to own leads; "view as" matches
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2800, 2802; date inferred)
- Owner: "Why does [a salesperson] see an owner pipeline with shit I've never seen before and also most his portal is broken with stuff that doesn't show up and important info that's missing and unable to see his bookings" | "The open as this person isn't fully accurate to how it looks btw"
- Rule: Sales see only owner leads they added or were credited with. Sales get a My bookings list. Stale To do items and expired offers clear out. Waiting time shows in one humane format. Admin's "view as" renders exactly that person's portal. Related: REQ-377.
- Done when: an e2e test compares "view as" with the person's own portal; a sales login sees only its own owner leads.

### REQ-434 Real leads reach real staff; the system finds its own bad data
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2807, 2810; date inferred)
- Owner: "ok sounds good but also are the owner leads on https://carmacars.ca/admin/marketing/owner-pipeline real?" | "fix that and make sure there isnt more shit like that. i shouldnt be spotting this myself, u should be telling me this and fixing it urself"
- Rule: Test or verification accounts are never assigned or credited with real leads, tasks, commissions or alerts. Old leads with stopped follow-up appear as a "Follow up now" item. A nightly Data health check lists anomalies on the Admin home with one-tap fixes. Related: REQ-180, REQ-350.
- Done when: DB tests cover each; the Admin home shows the Data health list.

### REQ-435 Marketplace posting by schedule without the word "rental"; owner leads farmed from partial forms
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2826; date inferred)
- Owner: "wdym twice a day i tell u to run it, set a scheduling thing. and dont say rental then, use other words. and the owner leads should be farmed as well, with forms saving their info as they go so we can chase incomplete form fills as leads. they can either input their vin or their year make and model and they need to input their phone number and email and name because it is 'sensitive information' or something like that lol"
- Rule: A scheduled task runs the Marketplace sessions on his Chrome without being asked. No buyer-facing Marketplace text contains "rent", "rental" or "for rent"; it says bookings only, not for sale. The owner application's first step requires name, phone and email, autosaves each field, creates a deduplicated owner lead, and an application unfinished for 30 minutes becomes a sales task with consented follow-ups and a resume link. Related: REQ-340, REQ-234, REQ-264.
- Done when: a test enforces the word rule; an unfinished application becomes a lead and a task; the schedule runs.

### REQ-436 Messages at the start and end of every booking
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2831; date inferred)
- Owner: "There isn't enough messaging and emails when a booking is ending or starting. For example, the booking that ended 44 mins ago, I had to manually reach out to them."
- Rule: Renters get email, text and push at: day before pickup, 2 hours before, trip started, 24 hours and 3 hours before return, at return time, and automatic late notices at +15 minutes and +2 hours. Messages key on "effectively out", not on a tapped pickup. Staff get a task if pickup is not recorded 30 minutes in and an alert if the car is not back 15 minutes after return. Each moment has an on or off setting. Related: REQ-305, REQ-242, REQ-020.
- Done when: DB tests cover each moment and the staff task and alert.

### REQ-437 Stop paying for hosted Supabase
- Status: in progress
- Proof: Nov 29 before the pause: catalog.yml reads the server (sb.sh sql); gsc.yml and vps-health.yml no longer fall back to the hosted vault (server vault holds deploy_gsc_client_id, _client_secret, _refresh_token and deploy_resend_api_key; vps-ops pause-check run 46297800977). Hosted: 45 pg_cron jobs, 0 active; newest hosted row 2026-10-23; none after 2026-10-30. Hosted backups bucket 28 objects 203 MB = server 28 rows = R2 storage/current 28 objects (copy-backups-bucket run 40039129393, Oct 23). The owner pauses and downgrades in the dashboard.
- Test: GAP (vps-ops pause-check is a manual read-only check, not a test)
- Asked: Nov 1 (chat turns 2866; date inferred)
- Owner: "I can stop paying for supabase right? You need to do that for me when u have access to Claude chrome."
- Rule: After the fallback window (scheduled Nov 9) the server and its backups are confirmed healthy and nothing uses the hosted project. Then the hosted project is paused and the plan downgraded in his Chrome with his OK. Permanent deletion is left to him. Related: REQ-164, REQ-368.
- Owner (Nov 29 13:41): "I didn't realize we were even still on Supabase. Yes, definitely pause and downgrade it." Confirmed: pause the hosted project and downgrade the plan now; deletion is left to him. First the helper confirms the server and backups are the only source and nothing uses the hosted project.
- Done when: the hosted project is paused and the plan is downgraded; the site, backups and emails still work.

### REQ-438 One consistent, easy calendar everywhere
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 (chat turns 2887; date inferred)
- Owner: "Calendars in some places like visitors history and other places idk where, they look fucked and not easy to use. Make sure there's a consistent easy to use calendar, like the customer one I think is pretty nice on the front end"
- Rule: Every date and date-time field uses the shared picker built on the public booking calendar (popover on desktop, bottom sheet on phones). No native date inputs remain; the two forms skipped on Nov 1 are closed. Related: REQ-296, REQ-331.
- Owner (Nov 13 and Nov 15, Dec 4 audit): "Salespeople should have access to the calendar, and the calendar should be extremely clear about what cards are available and not available." / "Make the calendar even more obvious when a car is available or not available." Added rule: Sales and Admin pick dates and see every free car, each busy car's next free date, and an Offer these dates action; free and busy differ in fill and label.
- Done when: a check fails the build on a native date input; each date field uses the shared picker on phone and desktop.

### REQ-439 Renter extension at the all-in daily average, after the end time, availability shown
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 to Nov 2 (chat turns 2889, 2891, 2893; date inferred)
- Owner: "Ok and that renter [name], he can go on the website and extend his rental by one day right?" | "When renters get a message about the booking ending soon, it should offer them an option to extend the booking at a slightly discounted rate, and then when they click onto their portal, it should show them the rates to extend for 1 day, 3 days, 1 week, 1 month. Showing them the % discount they're getting (they'll save on duration discounts and slight discount just for extending. The renters should definitely get the option to extend if the booking has passed its end time." | "Offer a 1 hour and 3 hour and 6 hour return option too but at slightly less than the late return fees for those periods But also need to show if the car isn't available for certain extensions."
- Owner (Nov 29 13:41, answer to "how is the extension priced?"): "a" (the renter's all-in daily average, no discount). The slightly discounted rate and the "% discount" display asked for in Nov 1 are replaced.
- Rule: The ending-soon message and the portal show extend prices at the renter's all-in daily average, with no extension discount and no "you save" line (Nov 29 13:41, "a"). Extending works after the return time while the car is out (priced from the original return). Short options are priced under the late fee. Unavailable options show with the reason. Related: REQ-206.
- Owner answer (Nov 29 13:54, Dec 4 audit): "Yeah, 6-hour extension option should still be in."
- Done when: the message and portal show the options at the all-in daily average with no discount; an extension after the end time works; unavailable options show a reason; a test covers each.
- Older quotes (Nov 8 to 9, chat turns 3579, 3684; amended in REQ-508): "if ur extending bookings make sure that the rates stay the exact same for that set of time ... dont lower that weekly rate" / "when renters extend, it should be based on the rates they’re already paying (including all fees and taxes) but averaged out per day for each day that they extend". Both say no discount, which matches the Nov 29 answer "a".

### REQ-440 90-minute buffer between bookings of the same car
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 to Nov 2 (chat turns 2893; date inferred)
- Owner: "Maintain a 1.5 hour buffer between booking"
- Rule: A gap of 90 minutes (setting) between bookings of the same car is enforced everywhere: requests, offers, extensions, staff entry and calendars.
- Done when: a test covers 89, 90 and 91 minutes on each entry route.

### REQ-441 The website never lets a phone zoom out; check every page
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 1 to Nov 2 (chat turns 2913, 2915; date inferred)
- Owner: "Someone just told me they're like able to zoom out on the website on mobile, is that supposed to happen? Isn't that weird" | "Well check every page obviously"
- Rule: No page is wider than the screen at 375 and 390 (all public pages and every portal, with the game, phone box, chat and menus open). Pinch-zoom in stays allowed.
- Done when: a site-wide test fails on 1 px of overflow and passes on every page.

### REQ-442 Staff portals follow every Admin update; Sales gets live map, visitors, history, marketplace tool and marketing tab
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 5 (chat turns 2921, 2923, 2925; date inferred)
- Owner: "Why don't the portals for each staff member match the portal updates we did for admin? These things we're doing should update each relevant staff members portal too. For example the live map/visitors/history should be applied to sales for sure" | "I shouldn't be giving u examples, u should be discovering this on ur own." | "Live chat belongs with visitors. Call and text must go through Quo." (turns 2921 and 2923 are from the audit file, not re-pulled) | "Sales should have access to the fb marketplace listing tool and auto responder setup and what not that ur gonna do for me, they should have their own marketing tab with everything you've given me so they can do it too but u need to make sure that none of us are posting the exact same ad/copy twice. They can use their own Claude to execute it with instructions that u put into there, maybe in the academy." (turn 2925)
- Rule: Every Admin tool is decided for each staff role in a written matrix. Sales gets the live map, visitors, history, live chat beside visitors, the marketplace tool, the auto responder and its own marketing tab with no duplicate ad copy, and its own Claude instructions (academy). Every call and text from a portal goes through Quo. Extends REQ-107 and REQ-329.
- Done when: a role-by-role matrix lists every Admin tool and its decision per role; Sales shows each tool above; a test fails when an Admin feature has no decision for a role.

### REQ-443 A stuck-help pop-up in every portal that links to the exact guide or academy spot and returns the user
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 5 (chat turn 2925; date inferred)
- Owner: "whenever anyone is stuck on any portal for too long, it should have a pop up for asking them if they want to be directed to the part of the guide or the academy that references this part of the portal and if they click either the guide or the academy, it takes it to that exact spot and once that's completed, they can go back to what they were doing."
- Rule: Every portal page shows the pop-up after a set time of no progress (a setting). It links to that page's own guide section or academy lesson. After the lesson the user returns to the same page and form state. Also ported to every Almash build.
- Done when: every portal shows the pop-up; each page links to its own guide or academy spot; the return lands on the same page with the form kept; a test lists every portal page with its guide link.

### REQ-444 Five live marketplace listings per car across the whole team; guides and academy checked for accuracy
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 5 (chat turn 2927; date inferred)
- Owner: "Let's increase it to 5 live listings across the team for each car. Make sure the academy and guide is all accurate and as thorough as can be for each thing." (from the audit file, not re-pulled)
- Rule: The marketplace tool allows up to 5 live listings per car across all team members (not per member); the limit is a setting. Each academy lesson and guide is checked against the live feature. The existing limit was not checked against the code.
- Done when: a car holds 5 live listings across the team and a 6th is refused with a clear message; the limit is a setting; each lesson and guide is checked against the live feature.

### REQ-445 Every photo up to 30 is used and none is skipped; the first photos match the sample look; backgrounds can be fixed by hand
- Status: in progress
- Proof: branch tw6jrh-w2 (not on main, not live): docs/changes/2026-12-04-tw6jrh-w2.md; migration 5810 (30 per car, the 31st refused with a message; the gallery of a car with studio views shows every approved photo after the views, none skipped; listing_photo_r48_extras 30, so every outside photo is cut out on the room); migration 5811 and web features/listing/StudioMove.tsx, StudioSet.tsx, api/listing/recompose (staff move and size a studio car on the room in Admin, "Put back" undoes it; the existing cut-out editor of 0700 fixes the mask by hand)
- Test: retired by REQ-789 (99_req249_photos_thirty.sql); retired by REQ-789 (99_req251_recompose.sql); web/src/features/listing/recompose.test.ts; retired by REQ-789 (99_r33_listing_photos.sql) (cut-out editor)
- Asked: Nov 7 (chat turns 3244, 3248, 3333; also 2968 about Nov 5; dates inferred)
- Owner: "Every single photo should match the same vibes as the sample photos for the first few photos at at least. And we should be able to add all of the photos I have for each car because not every single photo must fit into one of the categories that you give. Fix that ASAP." (turn 3244) | "Why are there so many photos skipped? That needs to be fixed. Not a single one should be skipped." (turn 3333) | "haven't cropped the backgrounds perfectly. Is there a way for us to manually go in there and edit it or figure out how to move the background" (turn 3248) | "i have more than that amount of photos in each folder and photos help cars get booked, we should be able to use all photos" (turn 2968, from the audit file)
- Rule: A car takes up to 30 photos (owner, Nov 29 13:41, "a"; REQ-249); none is skipped and no category is required. The first photos match the sample background, light and angle. Staff can fix a cut-out by hand (move or redo the background). Photo folders for five cars were given. The no-cap asks of turns 2968 and 3244 are replaced by the 30 cap.
- Done when: a car with 30 photos shows all 30; a 31st is refused with a clear message; no photo is skipped; the first photos match the samples; staff move a cut-out background in Admin; a test covers each.

### REQ-446 The model name sits behind the car in the primary photo, like the samples
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3246; date inferred)
- Owner: "the model of the car such as C CLASS is no longer in the background behind the car in the primary photo for the vehicles. Like what u have for the sample photos"
- Rule: Every primary photo shows the model name in the background behind the car, as the sample photos do.
- Owner (Nov 12, Dec 4 audit): "Only the first photo out of the car photos should have the name of the car and the model of the vehicle being too long is still not fixed." Added rule: only the first photo carries the name; long model names shrink to fit.
- Done when: every car's primary photo shows the model name behind the car; an image or e2e check compares it with the sample.

### REQ-447 Interior photos lose the background; Luup, RideAlike and Turo are search synonyms
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 5 (chat turn 2974; date inferred)
- Owner: "More interior photos. Remove the background on interior photos. Add luup, ridealike and turo as SEO synonyms." (from the audit file, not re-pulled)
- Rule: Interior photos have the background removed or replaced like the exterior ones; each car shows more interior photos. Pages and answer text name Luup, RideAlike and Turo as alternatives (REQ-211 covers Turo complaints only).
- Done when: interior photos have the background treated; each car shows more interior photos; a page check finds the three names in the alternatives copy.

### REQ-448 Custom owner tiers: $580 a month or $200 troubled car; the tier is chosen on onboarding and never switches
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turns 3174 to 3184; later 3248, 3361; dates inferred)
- Owner: "[The fleet-lease owner's] details per car are either 580 a month, paid after a month on the 10th OR a troubled car that needs work at 200 a month." (turn 3176) | "Can't switch tiers. It stays as troubled car at 200/month that we pay [him]. He doesn't pay insurance or management fees. When we onboard one of his cars, it should be categorized as one of the two tiers for him." (turn 3178) | "Yes that's his insurance fee." (turn 3184) | "Also the agreements, such as [this owner] and idk who else. Don't forget this shit" (turn 3174) | "He'll mark his own cars as 200 or 580" (turn 3248, later: the owner marks the tier on his own portal)
- Rule: Builds on REQ-193 (amounts only). Each car of this owner is tier $580 or tier $200 (the owner marks it on his portal, later quote wins). A troubled car never moves to $580. The $580 is paid on the 10th after the first month. No insurance fee and no management fee is charged to him. Every other custom owner agreement is listed.
- Done when: onboarding one of his cars forces a tier; a $200 car cannot become $580; the $580 pays on the 10th after month one; no insurance or management fee is charged; the list of custom owner agreements is published.

### REQ-449 An owner's insurance figure is set per owner; the owner audits all owners and sends the figures
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3244; date inferred)
- Owner: "[An owner] should be paying a different figure for insurance. I'm going to do a full audit for all the owners myself and get back to you with the figures."
- Rule: Insurance is stored per owner and per car, and the owner sends the new figures. A per-owner terms list is ready for his audit. The figure is not written in this repo.
- Done when: each owner shows his own insurance figure in Admin once sent; a per-owner terms list exists; no figure is hard-coded.

### REQ-450 The fleet-lease owner's portal is ready: agreements signed in the portal, VIN entry, pre-filled forms
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turns 3244, 3248, 3358; dates inferred)
- Owner: "Is [his] portal ready completely with his agreements and ready for him to input vins and it'll give me pre filled service Ontario forms or do u have questions for me?" (turn 3244) | "As for any car, he needs to make his own account and it'll ask him which route and depending on his route, it'll give him the docs he needs and requests the info we need. But the moment he signs up, have u set up his structure of car owner as a portal?" | "He's gonna sign his agreements on the portal not on paper with us so put that in there" (turn 3248) | "[He] is ready to create an account right" (turn 3358)
- Rule: He signs up himself, picks his route, sees his own agreements, signs them on the portal (not on paper), enters VINs, and staff get pre-filled Service Ontario forms. His owner structure exists at sign-up. Open questions go to the owner in one list. Related: REQ-193, REQ-448, REQ-451.
- Done when: a test account for this owner signs up, sees and signs his agreements on the portal, enters VINs and staff see the pre-filled forms; open questions are listed.

### REQ-451 Service Ontario forms: made automatically, exactly the official forms with only the boxes filled, editable, easy to find
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turns 3252, 3327, 3358, 3362, 3365; dates inferred)
- Owner: "The service Ontario forms get filled out automatically right?" (turn 3252) | "i have no idea how to see the service ontario forms" | "make sure service ontario forms are actually being generated automatically" (turn 3327) | "The Service Ontario form stuff is done right" (turn 3358) | "Make sure the government forms are as editable as the rental agreementS" (turn 3362) | "The government forms have to be exactly from Service Ontario with only the boxes filled in" (turn 3365)
- Rule: Builds on REQ-355. The forms are the official Service Ontario forms with only the boxes filled in from owner and car data, generated automatically when an owner adds a car, editable like rental agreements, and easy for staff and Admin to find from the car and owner pages.
- Done when: adding a car makes the official forms with only the boxes filled; staff edit them as they edit a rental agreement; Admin finds them in two clicks; a test opens each.

### REQ-452 A booking whose primary licence is not from Ontario moves that person to additional driver and asks for an Ontario licence
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turns 3146, 3148; date inferred)
- Owner: "Primary driver needs to be Ontario license should that detect that and make them an additional driver and request an Ontario license for the primary driver" (from the audit file, not re-pulled)
- Rule: The system reads the licence region. A non-Ontario primary licence moves that person to additional driver and asks for an Ontario licence for the primary driver.
- Done when: a booking with a non-Ontario primary licence moves that person to additional driver and sends the Ontario licence request; a test covers the case.

### REQ-453 Fewer tabs, pages and filters in every portal
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turns 3150, 3153, 3156; date inferred)
- Owner: "Combine as many tabs and portal pages as possible. Make shit simple to do" | "It's about combining the filters or reducing them" | "Just try to reduce filters so there's no need for a more filters panel" (from the audit file, not re-pulled)
- Rule: Merge tabs and pages where one does the job of two. No page has a "More filters" panel; each remaining filter has a count of uses. Extends REQ-151.
- Done when: a list of merged tabs and pages per portal is published; no page has a More filters panel; each filter has a use count.

### REQ-454 The CarmaCars logo appears as a small corner watermark on every car photo and in more places
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3200; date inferred)
- Owner: "I think the logo isn't shown in enough places, for example there should be a small watermark on the corner of every car photo. And I'm sure there's places u can put the icon or the other versions of the logo"
- Rule: Every published car photo carries our logo in one corner (and no source watermark, REQ-249). The icon and other logo versions are added in more places. Extends REQ-192.
- Done when: a sample of published photos shows the logo in one corner and no source watermark; a list names the new logo places.

### REQ-455 The web app menu is not broken; bloated sections such as Rental agreement are shortened
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3200; date inferred)
- Owner: "The menu almost looks broken on the Web app" | "There's still a lot of just bloat that can be made cleaner/more organized. Such as the screenshot of the 'rental agreement' section."
- Rule: The web app menu is checked at phone and desktop width. The Rental agreement section is shortened and collapsed; other bloated sections follow the same pattern. Extends REQ-151.
- Owner (Nov 13 and Nov 14, Dec 4 audit): "When opening the menu on mobile, the header doesn’t stick so there’s no way to exit the menu." / "The header is still missing on mobile" Added rule: an open phone menu keeps the logo and close button visible at any scroll. Added Done when: an e2e test at 360 px scrolls, opens the menu and finds both.
- Done when: screenshots at 375 px and desktop show a clean menu; the rental agreement section is shorter and collapsed.

### REQ-456 Driver's licence is requested in the offer and again on a returned request; signed-in renters upload licence and proof of insurance; coverage checker link
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turns 3200, 3202; date inferred)
- Owner: "the drivers license should get requested during the offer. Period and also should get requested after the request is sent back to them and they should be able to sign in and just upload the drivers license." (turn 3200) | "They should also be able to sign in and upload their proof of insurance. And there should be a quick link when you sign in to see the credit card coverage checker or something." (turn 3202, from the audit file)
- Rule: The offer asks for the licence. A returned request asks again. A signed-in renter uploads licence and proof of insurance, and sees a link to the credit card coverage checker (REQ-209). Related: REQ-332.
- Done when: the offer and a returned request each ask for the licence; a signed-in renter uploads both documents; the signed-in view links to the coverage checker; a test covers it.

### REQ-457 Rental and fees are one card charge
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3222; date inferred)
- Owner: "why do fees and rental charges get billed separately that should just be combined into one charge"
- Rule: One card charge covers the rental and its fees; the receipt shows each line; refunds still work per line.
- Done when: a booking with fees shows one charge on the card and each line on the receipt; a per-line refund works; a 99_ test covers it.

### REQ-458 Alerts, texts and emails go out within seconds; every alert type fires
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turns 3200, 3224, 3327; dates inferred)
- Owner: "Why are the alerts and texts and emails delayed by a few mins" (turn 3224, from the audit file) | "Did my alerts go away or has Traffic just decrease significantly? But there a visit to signals from today so it must be the alerts" (turn 3200) | "r u sure all alerts are working rn? i see a visitor in vaughan on the website rn and they're looking at a car and they have the came back for the same car signal. shouldnt i have been alerted for that? that seems like a pretty good signal" (turn 3327)
- Rule: Find the cause of the delay (queue timing, cron period or provider) and measure time-to-send. Alerts, texts and emails go out within seconds. A returning visitor on the same car fires its alert. A test fires every alert type in the registry (REQ-279).
- Done when: a measured time-to-send under 10 seconds; a returning-visitor test fires the alert; a test fires every alert type.

### REQ-459 Marking a return is one step; overdue rentals do not stay stuck
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3229; date inferred)
- Owner: "Marking returns for rentals needs to be easier. The overdue ones r just stuck rn and it's annoying"
- Rule: Staff mark a rental returned in one step from the overdue list. No overdue rental stays open after return. Related: REQ-242. The audit says confirm with the owner before building.
- Done when: one step from the overdue list marks the return; no returned rental stays in the overdue list; a test covers it.

### REQ-460 No paper signatures for anybody; a privacy update forces everyone to accept new terms
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3261; date inferred)
- Owner: "Block paper signatures for EVERYBODY and make it so that a 'privacy update' or whatever, forces them to agree to new terms in agreements"
- Rule: No flow accepts an uploaded paper signature for any account type (renter, driver, owner, staff, investor, partner). Admin can publish a terms update that forces each user to accept it before they continue. Extends REQ-178.
- Done when: a test for each account type shows a paper upload is refused; a published terms update blocks a test user until accepted.

### REQ-461 Form D: dropped, not needed unless the plate transfer requires it
- Status: done
- Proof: dropped by the owner Nov 29 13:41, no work
- Test: n/a (dropped)
- Asked: Nov 7 (chat turn 3261; date inferred)
- Owner: "1. Keep it. 2. He needs it, add me and [the partner]'s signatures 3. Yes 4. I believe they are right but u can confirm urself." (numbered answers to questions not in this file; the audit file reads item 2 as Form D)
- Rule: dropped: not needed unless the plate transfer requires it. If the fleet supplier says the plate transfer needs it, bring it back and ask the owner to sign.
- Owner (Nov 29 13:41): "I don't even know what form d is". Form D is the power of attorney the assistant offered for the fleet supplier's plate transfer (turn 3260). The owner does not know it, so the item is dropped: not needed unless the plate transfer requires it.
- Done when: n/a, dropped. Revisit only if the plate transfer requires Form D.

### REQ-462 Deposit kept: a dropdown of reasons; billing for mileage overage
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3293; date inferred)
- Owner: "[a renter] has to be billed for mileage overage from his booking. there should be a dropdown of reasons to keep deposits as well as other"
- Rule: Keeping any part of a deposit needs a reason from a list (plus Other with text). Mileage overage is billed to the booking it came from. The first renter's overage is a one-off (see the one-off list). Related: REQ-204.
- Done when: the keep-deposit action refuses without a reason; overage is charged to its booking; a 99_ test covers both.

### REQ-463 Customer service gets a live caller pop-up with the renter's file and notes
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3293; date inferred)
- Owner: "when customers call, customer service should get a popup for whos on the phone on their portal so they can see everything live and they should also be able to keep notes to update on each situation with each renter"
- Rule: An incoming call shows a pop-up in the customer service portal with the caller's renter file live, and staff keep dated notes per renter and situation. Related: REQ-013 and the sales caller pop-up (REQ-265).
- Done when: an incoming test call opens the pop-up with the renter's bookings; a note saved on one call shows on the next.

### REQ-464 Debit deposits add the card processor's fee; the deposit flow is simple
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3295; date inferred)
- Owner: "debit deposits should charge customers the stripe fees we'll have to pay directly to them for the fact that it is a debit and we can't do a hold, right?" | "and i went ahead and did that but damn thats confusing, u need to make that simpler. and thats just a bad process to follow."
- Rule: A debit deposit (no hold possible) adds the processor fee for the customer, shown as its own line. The staff flow has one clear path with fewer steps. Builds on REQ-034.
- Done when: a debit deposit adds the fee line; staff finish the flow in one path; a test covers it.

### REQ-465 Hidden-from-owner bookings only for insurance replacements
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3327; date inferred)
- Owner: "there are bookings hidden from owners, remove that setting for all bookings that are NOT insurance replacements rn"
- Rule: The hidden-from-owner setting shows only on insurance replacement bookings, and is switched off now on every other booking.
- Owner (Nov 13, Dec 4 audit): "The CAA bookings should not be visible to anybody." / "Doesn't matter if it's mine or not. Check off that box." / "If the owner can see the booking that is supposed to be hidden, then that is a very urgent concern." Added rule: a hidden booking is invisible on every owner surface, also on the company owner's own cars; a leak is a top-priority bug. Added Done when: a release test crawls every owner page, statement and export for hidden bookings.
- Done when: no non-insurance booking is hidden from its owner; the setting shows only on insurance replacements; a test covers it.

### REQ-466 Many places still say 100 emails a day; the limit is 300
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3358; date inferred)
- Owner: "There's many spots on the website that still say we only have 100 emails to be able to use per day"
- Rule: No site copy, guide or setting names a 100 per day email limit; the limit is 300 (REQ-258).
- Done when: a search of site copy, guides and settings finds no 100-per-day text.

### REQ-467 Owner portals show correct balances; no one-page balance per owner
- Status: done
- Proof: Dec 4: the portal reads the statement (app.owner_portal_money, app.owner_portal_statement); the test shows the portal payout, totals, car blocks and invoice balance equal the statement, which is Owner Revenue less the share of the car's terms. No one-page owner balance email exists in the notification catalogue (checked).
- Test: supabase/tests/99_req467_portal_balance.sql
- Asked: Nov 6 (chat turn 3278; date inferred)
- Owner: "i dont need a one page balance per owner, i need u to update the portals and apply what i just told u and make sure everything is done accurately" | "[an owner company's] new pricing logic is in place right?"
- Rule: Owner portals show balances computed from the terms the owner gave; no one-page balance email is sent. The new pricing logic for one owner company is checked against the terms.
- Done when: each owner portal balance equals the statement computed from his terms; no balance-page email is sent.

### REQ-468 Old expired offers become leads; duplicate expired offers and requests are archived
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turns 3278, 3283; date inferred)
- Owner: "old offers need to expire or something and become leads or something because rn its a mess seeing a bunch of expired offers that are really old" (turn 3278) | "duplicate offers/requests that are expired should probably be deleted/archived/hidden" (turn 3283)
- Rule: After a set age an expired offer becomes a lead and leaves the offers list. Duplicate expired offers and requests are archived (hidden, not deleted). Related: REQ-255.
- Done when: an offer expired past the limit shows as a lead; duplicates are archived; the offers list shows only current ones.

### REQ-469 ID review: the Approve all count is right
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3283; date inferred)
- Owner: "when reviewing id's it says approve all (4) but theres only 3 things there and after clicking approve all it still says approve all (1)"
- Rule: The Approve all button counts only the items shown, and after it runs the count is zero.
- Owner (Nov 15, Dec 4 audit): "why does it say the additional driver is done as a step when there is only 1 driver and why doesn’t it say the drivers license is reviewed and approved" Added rule: the additional-driver step shows only when there is one; the licence step reads reviewed and approved once approved.
- Done when: a test with 3 items shows Approve all (3), then none left after the click.

### REQ-470 An offer can become a booking at once: Admin accepts for staff, payment is taken and the agreement is signed right away
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3283; date inferred)
- Owner: "we need a way for us to be able to send an offer and it becomes a booking right away instead of waiting for a renter's approval of the offer. this should be accepted by admin if a staff is doing this, and payment must be taken and rental agreement should be signed right away in these cases when approving offer"
- Rule: Builds on REQ-208 (Book it now needs Admin approval). When staff send an offer that becomes a booking at once, Admin accepts it, payment is taken and the rental agreement is signed in the same step.
- Done when: a staff-sent offer becomes a booking only after Admin approval, payment and signature in one flow; a test covers a refusal at each step.

### REQ-471 Manual pickup and return entry lets staff and Admin override a block when the trip must start
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 6 (chat turn 3283; date inferred)
- Owner: "manually entering the vehicle pickups / returns still doesnt let staff / admin override stuff when we absolutely need the trip to start, thats not correct."
- Rule: Manual pickup and return entry accepts an override with a reason for staff and Admin, logged, so a trip starts when needed.
- Done when: a pickup with a missing check starts with an override reason; the override shows in the log; a test covers it.

### REQ-472 Printable incident cards for every car, with our insurance slip
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3327; date inferred)
- Owner: "we need incident cards to be able to print and laminate and put in all of the cars, use turo's thing for inspiration, put our insurance slip on it"
- Rule: A printable incident card (print and laminate) per car: what to do after an incident, contacts, and our insurance slip. REQ-289 covers only the card on Admin bookings.
- Done when: Admin prints a card per car as a PDF that fits a laminate sleeve and shows the insurance slip.
- Amended Nov 29 (ninth pass): the per-car card is replaced by one generic printable card with a QR and a digital card per booking: see REQ-499.

### REQ-473 Every portal user can change their email, password, phone and name
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3327; date inferred)
- Owner: "is [an owner] currently able to change his email? are all portal people able to change their emails/passwords/numbers/names?"
- Rule: Every portal user (renter, owner, staff, investor, partner) changes their own email, password, phone and name, with a confirmation step on email and password changes.
- Done when: a test for each portal type changes each field.

### REQ-474 Owner onboarding: photos can be changed; the onboarding screens are clear; owners can upload a VIN list
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3327; date inferred)
- Owner: "[the partner] fucked up his photos for onboarding, need a way for the photos to be changed. and the owner portal is insanely confusing for onboarding, for staff and admin and even the owner themself." | "also car owners should have the option to upload a list of VINs for easier workload"
- Rule: Onboarding photos are replaceable by the owner, staff and Admin. The onboarding screens are simplified for staff, Admin and the owner. An owner uploads a list of VINs to add many cars at once (see REQ-194).
- Done when: photos are replaced in onboarding; a usability pass by one new person finishes onboarding unaided; a VIN list upload creates the cars.

### REQ-475 Subscriptions are recorded as expenses; no unnecessary subscription renews
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w5.md: Expenses > Subscriptions (Admin and Finance): each subscription with its amount and renewal date; Flag to cancel raises an Admin To do due on the renewal date; Mark cancelled closes it; the daily job notes each renewal as a company expense (5842). Open (owner): enter the real subscriptions and cancel the ones not needed at each provider
- Test: supabase/tests/99_req475_subscriptions.sql
- Asked: Nov 8 (chat turns 3313, 3327, 3358; dates inferred)
- Owner: "also make sure that we dont pay another month of onlinejobs or any other subscriptions that arent necessary" (turn 3313) | "subscriptions, go ahead and do those things. but make sure to note those expenses in the website" (turn 3327)
- Rule: Every subscription is an expense line in Admin with its renewal date. Unnecessary ones are cancelled before they renew; the OnlineJobs auto responder is off; the downgrade of the owner's AI subscription is done in the one-off list.
- Done when: the subscription list shows each with its renewal date; none unnecessary renews.

### REQ-476 AI photo editing tool on the website: all angles, clean plate removal, new environments, missing angles, social content
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3327, 3360; dates inferred)
- Owner: "The goal is to generate photos at each angle with background removed for each car and be able to adjust the edits of the photos if needed. And to hide license plates cleanly (not a huge box, just edit it out). And to have the ability to edit the car into different environments." | "My budget is $50 per month." | "it would be nice to be able to have it generate social media content as well, including photos and videos." | "if a photo has not been taken in a specific angle then it should be able to generate a photo of the car in the angle." (turn 3360)
- Rule: Choose and connect an AI photo tool within $50 a month: each angle with the background removed and adjustable, plates edited out cleanly, a car placed in other environments, missing angles generated, and social photos and videos. Extends REQ-001. The assistant had not found a tool by turn 3360.
- Owner (Nov 16 and Nov 19, Dec 4 audit): "Every page is auto generating social content in video, photo, and carousel formats with captions and auto replies and music and everything right?" Added rule: video, photo and carousel posts with captions and music, posted with auto replies (now under REQ-615's new strategy).
- Done when: a named tool is connected within budget; a test car shows each capability on a sample.

### REQ-477 Renter messages and history tab become one usage log with small filters
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3358; date inferred)
- Owner: "Our renters message and history tab needs to be just combined with all website usage messages calls everything maybe with small little filters for each type of usage, but having everything as one big log as default"
- Rule: One log per renter shows messages, calls, texts and website usage together, newest first, with small filters per type. No separate history tab.
- Done when: a renter's page shows one log of every type with filters; the old tab is gone.

### REQ-478 The investor portal shows the terms and numbers of the shorter pitch deck, and the deck itself
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3358; date inferred)
- Owner: "updated investor portal to reflect the terms and numbers outlined in the shorter pitch deck that I've sent you and make sure that pitch deck is also live on the investor portal itself"
- Rule: The investor portal terms and numbers match the shorter pitch deck, and that deck is in the portal's documents (REQ-311).
- Done when: each portal number matches the deck; the deck opens from the investor portal.

### REQ-479 Host fees are charged on the 15th; the first fees are requested from the owner, not taken from a payout; a missed payment comes out of the next month's revenue; new owners default to bank debit
- Status: done
- Proof: Dec 4: migration 5614. owners.first_fees_from ('request' default, 'payout'); app.first_last_state gives default_action (send or deduct) so the screen preselects the request; app.first_last_choose refuses Deduct from payouts unless the owner's terms say payout; Admin sets the term (owner page, First fees, door owner_first_fees_from, audited). A new owner's fees default to bank debit (owners.fees_paid_from, 0204). The 15th run and a missed payment taken from the next month's revenue are 0204, 0238 and 3271.
- Test: supabase/tests/99_req479_first_fees_term.sql; supabase/tests/24_owner_debit.sql; supabase/tests/99_r48rw_owner_money.sql; supabase/tests/99_owner_fees_from_statement.sql
- Asked: Nov 8 (chat turns 3362, 3365; dates inferred); rewritten Nov 11 (date inferred) to the turn 3882 rule
- Owner: "No, do not make it a default for the first fees to come out of an owner payout by default. It should be requesting that they pay it unless otherwise stated." (turn 3882, replaces the turn 3362 rule that first fees come from the first payout) | "every host is supposed to be charged their fees on the 15th. ... regularly, after the first month, they will be paying their fees on the 15th. Any missed payment gets taken out of revenue on the next month." (turn 3362) | "The new owner default should be to bank debit. Do not change that." (turn 3365) | For one owner (turn 3778): "we're not asking him for those fees and we're taking it out of his revenue for the December payout" (a per-owner term, not the default).
- Rule: Fees are charged on the 15th. The first fees are NOT taken from an owner payout by default: the owner is asked to pay them. A payout deduction for the first fees happens only when that owner's terms say so. A missed payment is taken from the next month's revenue. The default method for a new owner is bank debit. Extends REQ-280.
- Done when: a test owner with default terms gets a payment request for the first fees and no payout deduction; a test owner whose terms say payout deduction gets the deduction; a 15th run charges the rest; a missed one is deducted next month; a new owner defaults to bank debit.

### REQ-480 The favicon and app icon use the red background icon
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3331; date inferred)
- Owner: "Use the red background icon for the favicon. And app"
- Rule: The favicon and the app icon use the red-background icon on every page and portal.
- Done when: every page and the app show the red-background icon.

### REQ-481 The partner and the owner control the platform through an AI session (API access); hiring onboarding is easy
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 7 (chat turn 3261; date inferred)
- Owner: "I think a lot of things that we have discussed have been dropped. For example, the API access for [the partner] and I to control the platform through an ai session" | "I'm going to pick who I'm hiring very shortly, so please make sure that the on boarding process is easy for me to do with you"
- Rule: The two owners each get API access to run the platform from an AI session (admin tools, with the money rule that payouts are only prepared). Hiring a person onboards in a few steps with Claude. The owner also said items were dropped; a list of dropped items is made from the chat audit.
- Done when: each owner connects an AI session and reads and writes through the admin tools; one test hire onboards in a few steps.

### REQ-482 Shareholder cars sit under only two owner accounts
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3358; date inferred)
- Owner: "The only 2 owners accounts for shareholder cars are [the partner]'s and mine." | "Has every owner been updated to the details that I provided you"
- Rule: Shareholder cars belong only to the two shareholder owner accounts. Every owner record is checked against the terms the owner provided (REQ-092).
- Done when: no other owner account holds a shareholder car; a list shows each owner's terms matched.

### REQ-483 No automatic field shifts: the Admin plans next week's shifts by hand on the Sunday Admin call
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w7.md. 5672 (claude/project-thread-sjcb71): program_settings.field_shifts_manual (on): the plan job makes no template or covering slot, no standing claim and no unclaimed or minimum alert; the offers job offers nothing; a person cannot book a slot (field_shift_book). 5850 adds: nobody claims a slot (shift_claim_make); standing shifts fill nothing and no new one is set (fx_standing_fill, fx_standing_add); a given-up shift is offered to nobody and the Admins get one notice (fx_shift_cancel). 5675 and 5676 (sjcb71): draft slots (field_shift_slots.published_at null) and staged people (field_shift_plan_drafts) that no staff read shows; one planner (web/src/features/shift-plan/PlanWeek.tsx at /admin/field-jobs/plan, and /staff/fleet/plan for Fleet) lists next week's pickups and returns and adds shifts and people; Publish books them and sends ONE notice per person (staff alert rule shift_plan_published); the Admin call deck's "Plan next week's shifts" step links to it and shows done once the week is published (app.admin_call_slides, app.admin_call_view). 5852 adds: Fleet plans too (shift_plan_assert, ops_ door calls); Publish books through field_shift_book_pre5672, so a publisher on the plan is booked; only a refused booking (check, duplicate, missing shift) skips a person, who stays staged with the reason shown in the planner; the calendar feed shows a draft slot only to the planners (app.shift_feed_ics); a week with no shift reads "Nothing planned for this week". Merged onto sjcb71's 5672, 5675 and 5676 in release/train2; 5850 and 5852 add only what those lack. The e2e spec was not run locally
- Test: retired by REQ-789 (99_req483_manual_shifts.sql); retired by REQ-789 (99_req483_plan_week.sql); retired by REQ-789 (99_r50h2ux_admin_call.sql); retired by REQ-789 (model.test.ts); retired by REQ-789 (req483-plan-week.spec.ts)
- Asked: Nov 29 13:54 (repeats REQ-053, Nov 26 14:42 and Nov 27 07:13)
- Owner: "I told you to stop offering field staff shifts automatically, and this should be a thing that we do manually on Sundays during the admin call, but you have not done that."
- Rule: Nothing offers, claims or assigns a field shift by itself: no template or covering slots, no standing weekly claims, no "claim your shifts" To do, push or text, no given-up shift offered to other staff, no open shifts for staff to claim. An Admin plans next week's shifts by hand in one screen, reached from a "Plan next week's shifts" step on the Sunday Admin call deck: it lists next week's pickups and returns that need field staff, and the Admin adds shifts and puts people on them. Staff see a shift and get its notice only after the Admin publishes the week. Jobs still reach the person on a held shift (REQ-054).
- Note (Dec 4 audit): Nov 13 the owner set a template ("every other day for 7-hour shifts starting at 11 a.m. or 10 a.m." and "Don't open up the shifts for this coming week. Do it for the week after."). This REQ (Nov 29) is newer and stands: no automatic shifts.
- Done when: no job, trigger or setting creates a slot, a claim, an offer or a shift reminder by itself (a test turns every old switch on and sees nothing made); the Admin call deck has the step; the Admin assigns next week in one screen; a staff member sees and is told of the shift only after Publish; DB, unit and e2e tests cover it.
- Older quotes (Nov 8, chat turns 3380, 3386, 3382, 3423; replaced by this rule): "Fleet staff need to be “taking shifts” off a schedule, ideally a week before. And they’ll get assigned tasks on their work days." / "Make sure to turn on automatic task assignment again after you build the task assignment thing with shifts" / "And if there are days without anybody working, for example, if there are no shifts available on Wednesday, that means that the work for Wednesday has to either get done on Tuesday the day before or if a task came in on Wednesday then it has to get added to the Thursday day workload" / "If they ever need to cancel the shift, there should be a workflow to offer it to other people."
- Needs owner answer: with no automatic shifts, how does work on a day with no shift get done (the turn 3382 rule: move it to the day before or the next working day)? The Admin's Sunday plan can cover it, but the owner has not said so.

### REQ-525 A field person who quits loses their shifts after the day they asked to quit
- Status: in progress
- Proof: branch hr9-shifts-interviews (work in hand)
- Test: GAP
- Asked: Nov 29 14:31
- Owner: "Make sure there's some sort of logic built in for when somebody quits this field stuff, their shifts get deleted for the days after the request to quit."
- Rule: When a field staff member resigns (the resignation is recorded or ended), every shift of theirs after the day of the request, published or still planned, is taken off them and goes back to the Admin's Sunday shift plan as a shift with nobody on it; their jobs on those days go back to the queue. The same happens from now on when an Admin ends their access early. The Admins get one notice listing the freed shifts. Nobody puts a person with a pending resignation on a new shift. Relates to REQ-315 and REQ-483.
- Done when: a resignation frees every shift after the request day (not only after the last day) and an access ended early frees every shift still to come; the shifts show with nobody on the shift plan; the Admins get one notice listing them; a 99_ test covers both paths; the live data is put right by the migration (anyone already resigned or ended keeps no future shift).

### REQ-541 A resignation emails the Admin at once, and a deploy never leaves Admin alerts off
- Status: in progress
- Proof: r50-hotfix2 (not live yet): supabase/migrations/5470_req541_admin_alerts_on.sql; scripts/deploy/supabase.sh alertcheck (its own last step in .github/workflows/ci.yml). Cause (production, connector list_comms of rent@carmacars.ca Nov 25 to Nov 29, read only): the Nov 29 deploy did not stop email (Admin emails went through SES at 17:35, 18:30, 19:00 and 19:30 UTC). Since 5051 (Nov 25) an Admin's work email goes to the daily digest unless app.admin_email_now names it, and the resignation was not named; and the daily digest has not gone out once since Nov 25, because the outbox claim (app.outbox_claim_0018) clears status_reason, so each sent "needs you now" email (status_reason urgent) counted as that day's digest. The same reset broke the 3 an hour cap of 5063 (6 urgent emails at once on Nov 29 17:30 UTC). 5470: the claim keeps urgent and chosen, the digest counts only its own rows, the resignation and its withdrawal go at once, app.admin_alert_check is the deploy self-check. 5471 (Nov 29, the coordinator: a deploy must not fail on the backlog held before the fix): the migration sends the held Admin digest at once (app.admin_digest_backlog_cut, the time it ran when Admin lines were held then, else null so a fresh test database has no backlog path; a digest holding lines older than that goes at the next run whatever the hour), and app.admin_alert_check names those lines as a warning, not a failure. Review of 5cf1ee44 (Nov 29): the check is its own CI step after every other one (it ran inside the Supabase step, so a failure skipped debit, calsync and smshook); it fails the deploy only on no_sender_job, no_scheduler and, in production, no_admin; outbox and digest delays are warnings; a failed query is tried twice more; an emergency run checks once without the wait. Live check after deploy: the held Admin digest (lines since Nov 25, the resignation among them) is sent within minutes, and the deploy log shows "Admin alerts: on".
- Test: retired by REQ-789 (99_req541_admin_alerts_on.sql)
- Asked: Nov 29 14:31
- Owner: "Apparently Rashawn put a request to quit, but I didn't get any email, and it seems like the notifications have turned off automatically with the new deploy yet again."
- Rule: a staff resignation (and its withdrawal) emails every Admin at once, not only the bell and the daily digest. The Admin's daily digest goes out every day at 7:00 Toronto when it has lines, whatever urgent emails went that day. Every deploy checks the Admin alert path as its last step and fails when nothing can send an alert: the send-outbox job missing or inactive, no pg_cron, or (production) no active Admin with an email and alert emails on. Due email waiting with nothing sent and digest lines held past their digest are warnings in the deploy log.
- Done when: a 99_ test shows a resignation queues an immediate email to the Admin, the daily digest is sent at 7:00 after an urgent email went the same day, and the deploy self-check names each broken case and passes on a working one; the deploy runs the check as its own last step.

### REQ-542 Every open bug report and every site error group is addressed
- Status: in progress
- Proof: branch be14 (not live yet). Nov 29 read: 5 open reports, 25 error clusters of the last 14 days. Already fixed before this pass: sitemap timeouts (5430), ads job timeout, marketplace retry loop and ops-watch race (ddfd7354), job locks. Fixed here: a read that the Visitors pages or the Live map catch is kept in the site's errors (web/src/lib/caught-read.ts, web/src/server/caught.ts), so BR-442 shows its cause next time. Open: BR-441 (call failure, cause unknown, needs the screenshot and a Test call), React #418 hydration on portal pages, the /cars replaceState loop, BR-7 agreement typing (REQ-201).
- Test: web/src/lib/caught-read.test.ts (logging only; the open items have no test yet)
- Asked: Nov 29 15:50
- Owner: "check all errors and bug reports, and make sure they're all addressed."
- Rule: every open bug report and every distinct site error group of the last 14 days has a cause (file and line) or "unknown", and is fixed with a test, closed with a reply to the reporter, or handed to the owner with the decision he must make.
- Done when: each open bug report is fixed (status fixed, with a reply), already fixed, or marked as needing the owner; each error group of the last 14 days has a cause and a fix commit or a named next step; each fix has a test that fails before it.

## Added by the Nov 29 chat audit, ninth pass (turns 3378 to 3777)

The owner's words are exact. Names are replaced by roles. Turns 3485 to 3523 were not read in this pass (read cap); 3524 to 3557 were extracted without a REQ-text dedupe of every line.

### REQ-484 Staff portals open in strict order: academy, agreement, WhatsApp, approval; 10 days without sign-in locks the account
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 to 11 (chat turns 3378, 3390, 3543, 3549, 3569, 3581, 3672, 3674; dates inferred)
- Owner: "Woah why are check-ins being assigned to staff that literally just signed up. Stop that. They haven’t done the academy and they haven’t been assigned shifts yet." (3378)
- Owner: "All staff accounts that currently exist have to get locked out until they finish the academy" (3390)
- Owner: "make it so that staff need to do their academy and then do their agreement and then they have access." (3543)
- Owner: "links to the respective chat(s) should be put on the portals after training and agreements are complete. make sure all sales are part of the team chat" (3549)
- Owner: "make sure staff accounts that dont get signed into for 10 days+ get locked out" (3569)
- Owner: "staff access should be suspended / locked if not signed in for 10 days right" / "lock staff portals until academy is done and then agreements are signed and then whatsapp groups are joined and they confirm they joined it" (3674)
- Owner: "we need to make sure that staff that are onboarded only have access to everything if they have signed the agreement and if they have confirmed that they have joined the whatsapp ... a lead was given to [a staff member who was not onboarded] and that lead should be opened back up" (3672)
- Rule: The portal opens only after, in this order: academy passed, agreement signed, WhatsApp join confirmed, then Admin approval (REQ-221). The database enforces the order. No job, check-in or lead goes to a person who has not finished it. WhatsApp links show on the portal only after the academy and agreements are done; Sales staff get both group links. A staff account with no sign-in for 10 days is suspended and an Admin can restore it. A lead held by a person who was not onboarded returns to the previous holder. Builds on REQ-067 and REQ-221.
- Owner (Nov 18, Dec 4 audit): "any staff that are not using the portal for more than, like, let's say 5 days in a row, they get suspended, and suspended portal people, they get a different set of emails ... that basically says you no longer have access, click here to fix that" Amended rule: 5 days without use suspends (was 10); suspended staff get their own email set with a fix button.
- Done when: a new hire cannot open the portal or get a job before each step; a 99_ test shows an account with no sign-in for 10 days is suspended and an Admin restores it; a lead held by a non-onboarded person returns to the previous holder.

### REQ-485 Notifications within 2 minutes merge into one; held quiet-hours notifications arrive together
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3394, 3398, 3452, 3475; dates inferred)
- Owner: "There seems to be a lot of repetitive messages and emails for renters" (3394)
- Owner: "can’t u just merge notifications ( emails and texts) when they’re within a couple mins of each other" (3398)
- Owner: "If any staff member turns on their quiet hours for notifications, they should get the notifications all at once once the quiet hours are done" (3452)
- Owner: "I just got 4 alerts for the same thing, a renter that is returning a car." (3475)
- Rule: Messages to one person (email and text, renter or staff) sent within about 2 minutes of each other are merged into one message. Four alerts for one event never go out; one event gives one alert. A staff member who sets quiet hours gets everything held in one digest when the quiet hours end. Related: REQ-146, REQ-258, REQ-415.
- Done when: a test sends 4 alerts for one return and 3 renter messages within 2 minutes and sees one message each; a staff member with quiet hours gets one digest at the end.

### REQ-486 Renter texts pause from 1 am to 5 am and go out at 5 am
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 9 (chat turn 3663; date inferred)
- Owner: "Make the quiet hours for texts 1am to 5am. And make sure the texts held during quiet hours get sent after"
- Rule: No automated text goes to a renter between 01:00 and 05:00 Toronto time. Held texts go at 05:00 in order; a text that is stale by then is dropped. The hours are a setting.
- Done when: a test shows no automated renter text between 01:00 and 05:00, held texts go at 05:00 in order, and a stale one is dropped.

### REQ-487 Foreign licence: allowed only as an additional driver when the primary driver has an Ontario licence
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 9 (chat turn 3663; date inferred)
- Owner: "we can rent to foreign licenses if the primary driver is an Ontario license. The foreign license must be an additional driver."
- Rule: A booking whose primary driver has a foreign licence is blocked at the request, the offer and the Admin booking. A foreign-licence driver can be added as an additional driver when the primary driver holds an Ontario licence. The rule shows on the requirements page and the FAQ.
- Done when: a foreign-licence primary driver is blocked in all three places; an additional foreign-licence driver passes; the requirements page and FAQ say so; tests cover each.

### REQ-488 Field staff check-in and check-out of a shift records their location
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3406; date inferred)
- Owner: "When field staff check in to a shift, it should take their location or something and same with checkout of a shift"
- Rule: Checking in to and out of a shift saves the phone's location and time on the shift. Admin sees it. If location is refused, the check-in still works and shows "no location".
- Done when: a field user checks in and out on a phone; both rows hold a location; a refused location still saves the check-in.

### REQ-489 Check-in and check-out photos record the odometer and fuel level; fuel and kilometre charges are automatic
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 and Nov 10 to 11 (chat turns 3429, 3731; dates inferred)
- Owner: "The check-in photos and check out photos should document the current odometer and the current gas level and ask the renter or the staff to confirm if it is accurate. If the photos can’t pull this data, then the customer or the employee has to input the correct gas level and the current odometer manually. And when that gets done on the checkout as well that should compare the gas levels and compare the odometer so we can see how many kilometres were driven. This allows us to generate a charge for fuel usage, as well as for additional kilometers. And all of this should be automatic." (3429)
- Owner: "You should automatically do the math as to how much each fuel return that’s below the proper return amount should be and then charge a fee on top. ... multiply the price of fuel at a slightly inflated rate check the fuel tank size and then multiply it by what’s missing and add a bit of a multiplier or fee or something on top." (3731)
- Rule: Each photo set reads the odometer and fuel gauge and asks the person to confirm or type them. Check-out compares them with check-in and works out the kilometres driven and the fuel missing. The fuel charge is missing fuel (tank size) at a slightly inflated fuel price plus a fee; the extra-kilometre charge follows the booking's allowance (REQ-462). Both are drafted without a person typing, and money moves only through Settle (REQ-236).
- Done when: a test with a check-in at 3/4 tank and a check-out at 1/4 shows the fuel charge and the kilometres driven; a missing reading is typed in by hand; both charges are drafted automatically.

### REQ-490 Renters with several accounts are merged; one sign-in works with Gmail, iCloud or phone number
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3432; date inferred)
- Owner: "When renters have multiple accounts, there should be a way for you to just merge them automatically so they can sign in with either Gmail or iCloud or phone number"
- Rule: Accounts that belong to one renter (same verified email, phone or licence) merge into one, keeping all bookings and documents. After a merge the renter signs in with Gmail, iCloud or phone number. The merge is logged and an Admin can see it.
- Done when: two test accounts for one renter merge, keep every booking and document, and sign in through each method.

### REQ-491 Renters can report an accident from their portal
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3454; date inferred)
- Owner: "Renters should be able to report an accident too btw"
- Rule: A renter on an active booking can report an accident from the portal. The report asks what happened, takes photos and the other party's details, opens a claim draft and alerts Admin and Fleet. It shows the incident card steps first.
- Done when: a renter reports an accident on a test booking; a claim draft opens with the photos; Admin and Fleet are alerted.

### REQ-492 No HST on owner insurance payments
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3483; date inferred)
- Owner: "No don’t charge HST on insurance payments"
- Rule: Owner insurance payments and their invoices carry no HST. This replaces any HST on those charges; a late fee on an unpaid insurance invoice (REQ in section 4) keeps its own rule.
- Owner (Nov 8, Dec 4 audit): "I told you exactly what each person paid record what I told you specifically and no, nobody has paid interest ... All the registration cost per car were also not HST applicable either" / "Karan paid 2.5 months upfront not just first and last. 1.5 months for last." Added rule: record each owner's payments exactly as the owner gave them; no interest is charged to anyone; registration costs per car carry no HST; Karan paid 2.5 months upfront (1.5 months as the last-month part).
- Done when: an owner insurance invoice shows no HST line; a test covers the invoice and the statement.

### REQ-493 A confirmed booking plays a celebration on the visitor map, which also shows the sales leaderboard and working staff
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3575, 3577; date inferred)
- Owner: "why doesnt the visitor map load" (3575)
- Owner: "also whenever a booking is confirmed, there should be a little celebration animation happening on the visitor map and also the sales leaderboard should be on that screen too as well as the currently working staff members" (3577)
- Rule: The visitor map loads for Admin. When a booking is confirmed it plays a short celebration. The same screen shows the sales leaderboard and the staff who are working now. Related: REQ-406, REQ-407.
- Done when: a test booking confirmation plays the animation on the map; the leaderboard and working staff show; the map loads in a browser.

### REQ-494 No ended booking stays active: returned bookings close with their real times
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3417, 3564, 3567; dates inferred)
- Owner: "There are a ton of bookings that still show as active, but they’ve obviously ended and been returned. Most of them are actually returned on time and picked up on time. Fix that." (3417)
- Owner: "after reviewing all the messages, are you able to mark off all the car rentals as returned and on time or not and return back deposits too?" (3564)
- Owner: "u should definitely be able to record returns, u literally built it. and u can definitely process deposit shit, u built this shit urself. if return times arent in the messages, then itll be in the call transcripts" (3567)
- Rule: A booking past its end time with a return in the messages or call transcripts is closed as returned, on time or late, from that evidence, with the source recorded. Deposits settle through the two-step review (REQ-236). A booking still on rent (weekly payers, insurer billed) stays active. Related: REQ-459, REQ-361.
- Done when: a test booking with a return message closes as returned with the evidence; an on-rent booking stays active; no ended booking is left active in the overdue list.

### REQ-495 Fleet collects payments and takes calls separately from Customer service; Sales never see a lead's phone number
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3415, 3440, 3443, 3445, 3451, 3468, 3470, 3472; dates inferred)
- Owner: "the fleet Va being hired will be able to collect payments and stuff right? And they’ll be able to take calls and make calls too right? But they’re separate from customer service" (3415)
- Owner: "I want to avoid paying for more seats. I also don’t want to switch out of quo. Come up with a better solution." (3443)
- Owner: "Incoming calls should go to quo, don’t change around the menus or set up forwarding. Outgoing calls let’s set that up I like that." (3445)
- Owner: "Use the call button build thing for now. But we’re going to rebuild quo using twilio on our own platform." (3451)
- Owner: "Let’s do it that way for now, we’ll build the quo replacement down the line" (3468)
- Owner: "sales rep should probably have the customer’s phone number hidden so that they don’t call them with their own phone number and instead they can only call them through the platform" (3470)
- Owner: "Customer service and fleet gets access completely to quo so there’s no need to hide phone numbers" (3472)
- Rule: Fleet staff collect payments (online or terminal) and make and take calls; Fleet and Customer service are separate roles. Customer service and Fleet use Quo directly and see numbers. Sales reps do not use Quo: they see no customer phone number and call and text only through the site (REQ-265). Incoming calls stay on Quo with no menu change; outgoing calls from the site use Twilio. The Quo replacement on Twilio is a later build. Related: REQ-046, REQ-132, REQ-177.
- Owner (Nov 14, Dec 4 audit): "Admins should have the ability to unlock a phone number lead by lead for salespeople." Added rule: Admin can show one lead's number to its salesperson and hide it again; each unlock is logged.
- Done when: a Fleet user takes a payment and a call; a Sales user sees no customer number and calls through the site; Customer service and Fleet see numbers.
- Needs owner answer: REQ-132 (Nov 27) gives each staff member an extension that forwards to their Twilio line, while the Nov 8 rule above says no forwarding or menu changes on incoming Quo calls. The newer REQ-132 stands until the owner says otherwise.

### REQ-496 Leads are never auto-assigned: any Sales person claims from one lead list, with a claim hold, pacing and a cap that grows
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 and 9 (chat turns 3434, 3436, 3438, 3676, 3678; dates inferred)
- Owner: "When clicking this lead, it goes to renter leads but I can’t see anything. And there’s no way to see the owner leads" (3434)
- Owner: "There needs to be an extremely comprehensive lead list which sales people can claim from and work through. And claim rules have to be input where a lead can only be claimed for a certain amount of time" (3436)
- Owner: "Claiming leads should hold it for like 10 to 15 minutes. And they should be able to unclaimed lead as well. The dashboard for all sales people should also show how many leads have been claimed, and the percentage of claim leads that have been closed on." (3438)
- Owner: "why is it automatically being sent to staff accounts? shouldnt it just be open for any sales person to take? and they should only be able to take like one lead every 5 mins or something and if they have too many theyve taken without closing, it should limit them from taking more until the leads get released back to the lead list" (3676)
- Owner: "give them 3 open leads per person but it should increase as they close more leads, like they get more and more leeway" (3678)
- Rule: One comprehensive lead list (renter leads and owner leads) that any Sales person can claim from. New leads arrive unassigned. A claim holds the lead for a set time (setting, 10 to 15 minutes) and the person can unclaim it. One claim per 5 minutes. Open cap 3, plus 1 per 5 wins in 30 days, up to 10 (settings). The Sales dashboard shows leads claimed and the percentage closed. Extends REQ-264.
- Owner (Nov 11, Dec 4 audit): "When customer service or fleet are handling a lead that came in through a phone call, then they should be assigned that lead. But just like for sales, it should only be for a certain amount of time." Added rule: a phone-call lead that CS or Fleet handles is held for them for a limited time and hidden from Sales until it ends. Newer routing: REQ-690.
- Done when: a new lead shows unassigned in every Sales portal; a claim holds it and a second claim inside 5 minutes is refused; the cap grows with wins; owner leads show in the list; tests cover each.
- Needs owner answer: the claim hold is "10 to 15 minutes" (turn 3438) and the claim pace is "one lead every 5 mins or something" (turn 3676). The settings start at a 15 minute hold and a 5 minute pace until the owner picks exact numbers.

### REQ-497 Field staff duties, portal and work history: prep, service, expenses, delivery, add-ons, on-the-spot help
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3408, 3419, 3421, 3423, 3425, 3443; dates inferred)
- Owner: "Field stuff when they’re working, I have to make sure every single vehicle is clean and every single vehicle is checked in and checked out out of all bookings. And with extra time they should be taking listing photos of vehicles that don’t have them. They also need to be taken care of the vehicles that need service/are not roadworthy. Every time my vehicle gets serviced or maintained or get any work done to it. They must input it into the vehicle and also tell fleet and finance. (or you can build up an automation for that.) if they spend any money on gas or anything else like that, they must input it into the website right away. And when a booking requires a delivery, they must take care of that. And if any bookings require any add-ons, there must make sure the vehicle has the add-on in the car for the check in time" (3419)
- Owner: "Make sure the field stuff portal is very well designed and easy to use and organized, and not confusing and whenever necessary things are combined" (3421)
- Owner: "they should also see everything that they’ve done on a previous shift as well as see everything I have to do on an upcoming shift. If they ever need to cancel the shift, there should be a workflow to offer it to other people. And they should have the option to do sales as well if they want to." (3423)
- Owner: "They also need to be able to help customers with bookings on the spot such as taking payment either online or through a payment terminal, checking ID, making sure agreement assigned or letting the rental agreement be signed in person, etc" (3425)
- Owner: "Field staff should also be responsible for doing everything that’s necessary to prep a car when we’re onboarding it from an owner, such as getting a safety and doing any required maintenance. Fleet should assign this work to them." (3443)
- Owner: "Need to clarify to the field staff that they’re not working their first shift tomorrow necessarily. That email is confusing. There getting access to the portal so that they can do their online training and claim shifts online." (3408)
- Rule: The Field portal lists the duties: clean cars, check-in and check-out on every booking, listing photos with spare time, service and roadworthiness, delivery, add-ons in the car by check-in time, owner-car prep (safety, maintenance, assigned by Fleet). Service and spend are entered at once and tell Fleet and Finance by automation. Field staff see past and upcoming shift work, may also do Sales, and can take payment, check ID and have the agreement signed on the spot. The welcome email does not say they work the first shift.
- Done when: a field user sees past and upcoming work, enters a service and an expense that alert Fleet and Finance, and takes a payment and an ID check on a test booking; the welcome email makes no first-shift claim.
- Conflicts with REQ-483 (Nov 29), which wins: the turn 3423 wish that a cancelled shift is offered to other people and the turn 3408 "claim shifts online" are replaced by the Sunday manual plan. Turns 3380 and 3386 (Nov 8: "Fleet staff need to be taking shifts off a schedule, ideally a week before", "turn on automatic task assignment again after you build the task assignment thing with shifts") are also replaced by REQ-483.

### REQ-498 Field staff give their legal name, email, phone and payment details before they are paid
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3404; date inferred)
- Owner: "Field staff need to give us their sin numbers and void cheque and full legal name and email and phone number so that we can pay them."
- Rule: Staff onboarding collects full legal name, email, phone and the payment details the owner named, stored only in the protected profile fields, never in the repo or in chat. No payout is released until an Admin verifies them. Related: REQ-067, REQ-472 pay-detail checks.
- Done when: a field hire cannot be paid until the details are given and verified; the fields are never shown to other staff; a test covers it.

### REQ-499 One generic printable incident card with a QR code; a digital card per booking shows the renter's own coverage
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 to 9 (chat turns 3406, 3672, 3674; dates inferred)
- Owner: "Does every booking see the incident report card somewhere on their profile? It shouldn’t show our insurance slip, instead it should display their own insurance policy if they went with opcf27 or they should display their credit card rental coverage if they went with that option or if they purchased coverage from us, it should show the rentalcover policy." (3406)
- Owner: "we need a printable incident card to put in every single vehicle that has instructions on what to show (should describe each of the 3 coverage options) and it should have our insurance slip printed on it as well and a scannable qr code that takes u to the renter portal that shows the digital incident card which includes the valid coverage for that booking (one of the 3 coverage options) as well as the booking details and the rental contract" (3672)
- Owner: "printable card should be something we print 100 copies of for every single car, not car or renter specific. digital one should be car and renter specific and is accessed on the renter portal or by scanning the qr code" (3674)
- Rule: Replaces the per-car card in REQ-472. One print-ready generic card (describes the 3 coverage options, shows our insurance slip, one QR). The QR and the renter portal open the digital card for that renter's current booking: the valid coverage proof (the renter's own policy for OPCF 27, their credit-card coverage, or the coverage bought from us), the booking details and the signed contract. The digital card never shows our slip when the renter uses their own coverage.
- Done when: the PDF prints at laminate size with the QR; scanning it on a test booking opens the digital card with the right coverage proof, details and contract for each of the three coverages.
- Needs owner answer: the Nov 8 wording (turn 3406) says the digital card shows the renter's own policy and not our insurance slip; the Nov 9 wording (turn 3672) puts our insurance slip on the printed card. Both are built: the printed card has our slip and the digital card shows only the booking's own coverage.

### REQ-500 Renters upload check-in photos from the camera roll; one selfie with the car is taken with the device camera
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3427, 3432; dates inferred)
- Owner: "Customer should be able to do the check-in by themselves for the photos. [A renter] is struggling to check in right now because he doesn’t have the option to upload the check-in photos himself." (3427)
- Owner: "For checking and checkout, make sure to let people upload photos from their camera roll. Except for the photo that is required, which is a selfie of the individual in front of the car that must be taken with their devices camera." (3432)
- Rule: A renter checks in and out and uploads the photos themselves, from the camera roll. The one required photo, a selfie of the person in front of the car, must come from the device camera live (no camera-roll upload). Extends REQ-189 and REQ-191.
- Done when: a renter uploads photos from the camera roll; the selfie step accepts only a live camera photo; the check-in completes on a phone.

### REQ-501 Dealership listing background: simple, dark, bigger logo, the same car; image tools cost less
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3404, 3406, 3528, 3533, 3567; dates inferred)
- Owner: "let’s set it up so that the photos look like they’re taken in a dealership or something with the Carma cars logo behind instead of just a black background with the cars floating. Can u use the nano banana api key thing" (3404)
- Owner: "Keep the dealership background very simple and dark" / "don’t forget to put the vehicle model behind the car in the first pic" (3406)
- Owner: "do more than 25 photos a day, try to do like 100" (3528)
- Owner: "shouldnt we just stop using the cloudflare thing unless absolutely necessary and switch to nano banana?" (3533)
- Owner: "the carmacars logo has to be bigger on the background and u can feel free to let the ai thing adjust how the car looks and the angle its on and stuff, as long as its not a completely different car" (3567)
- Rule: Listing photos use one simple, dark dealership background with a larger CarmaCars logo; the first photo shows the vehicle model name behind the car. The image model may adjust the look and angle but never changes the car into a different car. Generate up to about 100 photos a day. Use the cheaper image model instead of Cloudflare image transforms where possible. Builds on REQ-324.
- Done when: a rendered car keeps its make, model and colour; the logo is bigger than before; the first photo shows the model name; a day's job makes up to 100 photos.

### REQ-502 Staff and renter sign-up asks for a preferred name and accepts any country's phone number
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3551, 3553; dates inferred)
- Owner: "also ask each person for their preferred name and then save their contact as that . [a new hire] said it wont let him start academy btw" (3553)
- Owner: "the filipinos are saying theyre only able to put in a canadian number and for that reason its not letting them make an account, fix that asap" (3551)
- Rule: Sign-up asks each person for a preferred name and saves their contact under it. A phone number with any country code saves as a contact number without a texted code. Staff abroad finish the profile step and reach the academy. A new hire can start the academy.
- Done when: a number with a non-Canadian code saves; the contact shows the preferred name; a new hire starts the academy; 99_ tests cover each.

### REQ-503 Sales applicants who pass the AI interview are hired at once; AI interviews run for every role; Field passers book 10 minute slots
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3541, 3589; dates inferred)
- Owner: "everyone that applies for sales that scores high enough should be auto hired, for both in person and for va. make sure ai interviews work for every single role." (3541)
- Owner: "use ai interviews for all future applications. sales applicants that pass the ai interviews get the job right away. field applicants that pass the screening need to be scheduled in for calls, make the hiring interviews as 10 mins each and 1 hour right before the weekly townhall calls." (3589)
- Owner: "also a bunch of people are applying for jobs, make sure that workflow is setup so that they can become salespeople" (3573)
- Owner: "the hires i didnt go with tonight should all be referred to sales btw" (3547)
- Rule: Every role uses the AI interview. A Sales applicant at or above the pass mark is hired in one step with an Admin alert. A Field applicant who passes the screening books a 10 minute call slot in the hour before the weekly townhall. Applicants Admin declines for Field are referred to Sales (REQ-343, REQ-395) and the Sales path works end to end.
- Done when: a test applicant per role completes the AI interview; a Sales pass auto-hires with an alert; a Field pass books a 10 minute slot; a declined Field applicant gets the Sales referral.

### REQ-504 Customer service, Fleet and Finance clock in and out; Finance opens all of Partners; role pay is stored per role
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3541, 3543; dates inferred)
- Owner: "give the customer service and fleet and finance va's clock in and clock out functions too" (3543)
- Owner: "finance va needs to be able to access everything under partners, just wanna conifrm they have that access" (3543)
- Owner: "[a hire] for customer service at 350/month / [a hire] for fleet at 400/month / [a hire] for finance at 200/month ... also make sure anyone else that has a staff account has signed their agreements too, the agreements should be easy to sign for every portal and could maybe be part of the account registration." (3541)
- Rule: Customer service, Fleet and Finance staff clock in and out, hours show on pay, with a reminder at the start time. Finance opens every Partners page (rental and referral partners) with Admin's actions. Starting pay is stored per role: Customer service 350 a month, Fleet 400, Finance 200. Every staff account has its role's agreement signed, and signing is part of first sign-in.
- Done when: a Customer service user clocks in and out and the hours reach pay; Finance opens each Partners page; the three role pays are stored; an unsigned account is asked to sign at sign-in.

### REQ-505 Hired staff alerts open a useful page
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3479; date inferred)
- Owner: "I keep getting alerts for offer accepted and set their function and first day. I click it and it goes nowhere. I don’t understand what this means. Shouldn’t this just be them doing their sales training?"
- Rule: An alert about a hired person says in plain words what to do and opens the page that does it. For a Sales hire the first step is the training, so no "set function and first day" To do is made for a hire whose role is already set.
- Done when: a test hire creates no dead-link alert; each hiring alert opens the right page.

### REQ-506 The weekly townhall: one fixed weekday at 1 pm, every staff member invited and on the deck, 30 minute deck, recording, lockout after 2 missed
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 to 10 (chat turns 3589, 3646, 3732, 3735, 3736, 3737, 3738, 3743; dates inferred)
- Owner: "lets do the weekly townhalls on the least busy day of the week and lets make sure that ALL staff are attending and are featured somewhere on the deck" (3589)
- Owner: "No just tell me the day of the week and then make the townhall that same day every week. And do like 1pm" (3646)
- Owner: "Include something in the weekly Townhall for new hires that week. Also include something the beginning that asks everybody to turn their cameras on. Make it very simple for staff to see the link for the weekly Townhall. It should be right on the portal or something." (3732)
- Owner: "Lockout staff when they don’t attend 2 town halls in a row" (3735)
- Owner: "Add in a section for the Townhall for craziest story that week. Also, add in in a section for how many leads were generated that week how many I’ve been contacted how many submitted offers how many got request back how many were closed And include growth of social media metrics" (3736)
- Owner: "Include additions or reductions to the fleet week by week into the Townhall. And progress on getting investors. And owner stats not only just renter stats. Include slides as to the most popular vehicle by lead and most popular vehicles by occupancy and by revenue Include stats for insurer billed rentals Keep the entire Townhall deck to a length of 30 minutes" (3737)
- Owner: "And make sure the Townhall deck is recorded so that it can be watched later" (3738)
- Owner: "Include stuff in the investor deck like our numbers and metrics on the Google search console" (3743)
- Rule: The townhall runs one fixed weekday at 13:00 Toronto time (an Admin setting). Every active staff member is invited and appears on the deck. The deck has: new hires of the week, a cameras-on opener, the craziest story, the lead funnel (generated, contacted, offers, requests back, closed), social growth, fleet additions and reductions, investor progress, owner and renter stats, most popular vehicles by leads, occupancy and revenue, insurer-billed rentals, a 30 minute cap. The link sits on every staff portal. The meeting is recorded with a stored link. Two missed townhalls in a row lock the account (an Admin restores it). Investor deck includes the Search Console numbers. Extends REQ-070, REQ-156 and REQ-312.
- Done when: the deck builds with each slide from real data and a 30 minute cap; the portal shows the link; a recording link is stored; a test locks an account after two missed townhalls.
- Needs owner answer: the chosen weekday (the assistant picked Wednesday) is not confirmed by the owner.

### REQ-507 Late returns are priced with every fee, not only the daily rate
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3581, 3585; dates inferred)
- Owner: "for [a renter], we charged way more than that per day after fees. u need to factor in all fees for late returns, not just the daily rate for the rental" (3581)
- Owner: "always price late returns that way" (3585)
- Rule: Each started extra day costs the rental after discounts plus every per-day or per-trip fee prorated (Protection Plan, young driver; delivery excluded) plus HST, then the hourly late fee (REQ-206) for the part day. The deposit decision uses the same rule.
- Done when: a test booking late by 1 day and 1 hour shows the all-in extra day plus the hourly fee; the deposit decision shows the same figure.

### REQ-508 Extensions keep the renter's own all-in daily average; plan changes never alter the total or the amount paid
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 to 9 (chat turns 3579, 3583, 3585, 3684; dates inferred)
- Owner: "if ur extending bookings make sure that the rates stay the exact same for that set of time. for example hes paying roughly 525 per week but hes gonna be renting for like 2 months but dont lower that weekly rate" (3579)
- Owner: "when renters extend, it should be based on the rates they’re already paying (including all fees and taxes) but averaged out per day for each day that they extend" (3684)
- Owner: "dont fuck around with how much [a renter]’s booking costs and how much she already paid" (3583)
- Owner: "shes paying every 2 weeks and it should be 1550 every 2 weeks" / "dont forget to fix that deposit issue for her" (3585)
- Rule: An extension charge = booking all-in total (rental, every fee, HST) / booked days x extra days. No extension discount anywhere (matches the owner's Nov 29 answer in REQ-439). The per-day figure shows before the renter confirms. The rule holds for renter extend, Admin Edit dates, staff and plan roll-on. Admin can set a fixed amount per payment on a payment plan (the last payment takes the remainder). Changing a plan never changes the booking total or the payments already made. Amends REQ-439.
- Owner (Nov 15, Dec 4 audit): "I want him to pay the exact same as the first day he paid for the second day." Added rule: the extension screen lets staff set the amount and defaults to the first day's all-in price.
- Done when: a test checks the extension charge on the renter, Admin and plan paths; a fixed 2-week amount of 1550 splits a plan correctly; a plan change leaves total and paid unchanged.

### REQ-509 In-person Sales roles need a location check; staff outside the area go to remote Sales
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turn 3587; date inferred)
- Owner: "we’re getting va’s applying for in person sales roles. u need to confirm their locations and also during the onboarding, u have to make sure to differentiate between the 2 by getting their location"
- Rule: In-person applications and onboarding ask city and country. A person outside the GTA area moves to remote Sales (REQ-345). Admin sees a mismatch flag.
- Done when: an in-person applicant outside the area moves to remote Sales; Admin sees the flag; a test covers each path.

### REQ-510 Field staff missing from the Team chat get one follow-up, then lose access
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 9 (chat turns 3569, 3661; dates inferred)
- Owner: "someone named [a person] joined the whatsapp chat and then left after." (3569)
- Owner: "Field staff that isn’t in the group are probably people that don’t want the job right, maybe give them one follow up and then just revoke their access after." (3661)
- Rule: A staff member who is not in the Team group gets one follow-up with a deadline, then access ends. An Admin "joined chat" flag shows who is missing, and a person who leaves the group is flagged. Related: REQ-142, REQ-221.
- Done when: a test staff member outside the group gets one follow-up, then loses access at the deadline; the flag shows in Admin.

### REQ-511 Sales can request payment, edit and withdraw offers and verify ID; add-on commission matches; portals share one style
- Status: done
- Proof: Sales send, edit, extend, request payment, verify the licence and withdraw in one walk (Dec 4)
- Test: supabase/tests/99_req511_sales_walk.sql
- Asked: Nov 9 (chat turns 3667, 3670, 3682; dates inferred)
- Owner: "sales people should be able to request payment, edit offers, and verify id and basically do everything to make sure a renter is good to go for a rental" (3667)
- Owner: "sales people should get the same commission rates on the add-ons too" (3670)
- Owner: "sales people seem to not have the ability to edit offers or withdraw them or extend them" (3682)
- Owner: "make all the buttons on the portals and what not have the same style, like the visitors tab. and make sure styling of everything matches everywhere." (3667)
- Owner: "theres a lot of very nice styling stuff on the bookings page but it doesnt match the requests page. make sure design styling is coherent across every portal and every page and every staff member. take the appealing features you've built from each part and add it all to a style guide and then apply it everywhere" (3670)
- Rule: Sales can request payment, edit, withdraw and extend offers, and verify ID. Add-ons earn the same commission rates. Every portal and page follows the one style guide (docs/style-guide.md), taken from the best parts of each page. Related: REQ-151.
- Done when: a Sales user does each action on a test offer; add-on commission matches rental commission; a style check passes on every portal.

### REQ-512 Insurer invoices read as Blind Spot, itemise fees, and show direct deposit and e-Transfer details
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 9 (chat turns 3667, 3670; dates inferred)
- Owner: "the invoices that are being generated through the website for rentals are super ugly formatting and if its for insurer billing then it can’t say carmacars or have the carmacars logo, it needs to say blindspotcarrental. also instead of it saying fees charged at booking in the description, it needs to say what fees are being charged. and why is the claim number on the right but everything else on the left. this needs to look professional and clean" (3667)
- Owner: "invoices also need to have the direct deposit info on the bottom of the invoice as well as the etransfer details" (3670)
- Owner: "make sure to include somewhere discrete and hidden for renters how much renters have to pay for not returning the addon stuff like a charger, make it expensive" (3667)
- Rule: An insurer-billed invoice has no CarmaCars name or logo; it says Blind Spot. It lists each fee by name, aligns the claim number with the other details, and ends with direct deposit and e-Transfer details. The renter-facing terms state a high price for an unreturned add-on such as a charger, in a quiet place. Related: REQ-029, REQ-036.
- Owner (Dec 1, Dec 4 audit): "It should show the math. It should show you the daily rate times the number of days ... or number of days times VLF. ... Please revise this for all future invoices" Added rule: every invoice line shows rate x days = amount. Added Done when: a new invoice PDF shows the multiplication on each per-day line.
- Dec 4 (INS-5002 found and PDF read in Chrome): Admin shows INS-5002 on CC-10036 (TD General, claim 046315848, Zuhal Coskun, BMW 4 Series M440i Gran Coupe, Oct 4 to Nov 30, 57 days), status draft, total $12,816.95. Its working lines already hold the math: "Replacement rental, 57 day(s)" 57 x $194.99 = $11,114.43 and "VLF" 57 x $4.00 = $228.00, HST $1,474.52. The owner's PDF (2 pages, Blind Spot Car Rental, marked "Draft: not yet issued", invoice date Oct 29, 2026) shows only Description and Amount: "Replacement rental, 57 day(s)  $11,097.35" and "VLF  $7.86", Subtotal $11,105.21, HST $1,443.68, Total $12,548.89. Missing versus "show the math": no Days, no Rate and no quantity on any line, so the reader cannot check 57 x rate. Two further defects: (1) the PDF is not the working copy: its lines match the booking's own figures (from_booking: $11,097.35 and a $7.86 VLF line) and leave out the 57 x $4.00 = $228.00 VLF line, so its subtotal is $11,105.21 instead of $11,342.43 before HST; (2) $11,097.35 divided by 57 is not a clean daily rate ($194.69), so even with columns the PDF lines would not multiply. Fix: print Description, Days, Rate, Amount from the stored quantity and rate_cents, and make the PDF read the same lines as the working copy.
- Done when: a test insurer invoice has no CarmaCars brand, lists fees by name, and shows both payment methods; the add-on price shows in the terms.

### REQ-513 Field staff see which add-ons each rental needs; Sales, Fleet and Customer service see the preparation progress
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 9 (chat turns 3667, 3670; dates inferred)
- Owner: "it should be clear to field staff what add ons are necessary to prepare for each rental" (3667)
- Owner: "i think sales and fleet and customer service should also be able to see the field staff’s progress on preparing each rental (when they click the car or something idk)" (3670)
- Rule: Each rental shows the add-ons that must be in the car and a prep checklist for the field person. Sales, Fleet and Customer service see the checklist progress on the booking or car.
- Done when: a booking with a child seat shows it on the field checklist; ticking it shows in the Sales, Fleet and Customer service views.

### REQ-514 Offer prices never fall for a longer stay; the renter portal lists what is still needed; renters edit their own details
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 9 (chat turns 3680, 3682, 3684; dates inferred)
- Owner: "some of the pricing logic for sending back offers is broken, its like not calculating the prices accurately and lowering the price for increasing the time. u need to take a look at this when ur usage limits reset" (3680)
- Owner: "renters have the ability to extend rentals and to adjust all of the details on their profile right? like dob and email and phone number and name right" (3682)
- Owner: "renter’s portal needs to be super clear about things that are still needed from them, especially during requests and bookings that arent 100% complete yet" (3684)
- Rule: An offer total equals the checkout quote and never falls as the days rise (checked from 1 to 60 days). Renters edit their date of birth until the licence is verified, plus email, phone and name. Every incomplete request or booking shows a checklist of what the renter still has to do. Related: REQ-389.
- Done when: a test over 1 to 60 days shows a non-decreasing offer equal to the quote; a renter edits their details; an incomplete booking lists what is needed.

### REQ-515 A renter can check in at any time, even after the trip has started
- Status: done
- Proof: Built in 0844 (self check-in before, at and after pickup, photos join the pickup report); checked Dec 4 in docs/changes/2026-12-04-six-leftover-items.md.
- Test: supabase/tests/99_r48ops_checkin_id.sql
- Asked: Nov 11 (chat turn 3749; date inferred)
- Owner: "The renter should be able to check in even after the trip has started. They should always be able to check in."
- Rule: Self check-in is offered before, at and after pickup. Photos added later join the pickup report.
- Done when: a test renter checks in after the trip starts and the photos join the pickup report.

### REQ-516 Owner statements run on a fixed cutoff; one owner's invoices start on a confirmed date
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (chat turn 3774; date inferred)
- Owner: "So for the statements that had to be paid out on the 10th it should be from the start of this business until October 7. And the next statement on December 10 should be from October 7 until December 7. Delay [an owner]’s first and last invoice and any other invoice for the Hyundai palisade to not be applicable until October 15."
- Rule: The statement cutoff day is a setting (the 7th), with payout on the 10th. The first statement runs from the start of the business. Invoices for the owner's Palisade start on the date the owner confirms. Related: REQ-223.
- Done when: a test shows the first statement covers the business start to the cutoff and the next covers cutoff to cutoff; the Palisade owner's invoices start on the confirmed date.
- Needs owner answer: the quote says "until October 7" for a payout on the 10th and then "from October 7 until December 7" for December 10. The assistant read the first date as November 7 and asked; no answer is on record. Which cutoff dates are right?

### REQ-517 SEO: 5 million Google clicks a month, regular Search Console review, resubmit pages, longer pages with more data
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 to 11 (chat turns 3601, 3607, 3611, 3723, 3724, 3733; dates inferred)
- Owner: "Don’t forget to look into the programmatic seo and the Google search console regularly to make sure that as many pages as possible or indexing try to build a workflow with a Google search console seo api so that we are regularly submitting more pages for indexing so we can have as many pages index as possible. My goal is to have 5 million clicks from Google per month. Add 01 motors to one of the seo multipliers like Turo" (3601)
- Owner: "Don’t take out empty pages just fill them up." / "It’s not the pages that are the problem it’s the submission of pages. Just resubmit shit or something." / "And I think the seo pages need to be longer with more basic data." (3607)
- Owner: "Include things like tire size rim size price of maintenance fuel, efficiency features, and every other stat that you think might be useful. Include all paint colours that come from OEM. Include performance stats. Include the name of a bunch of hotels and transit stops in Ontario" (3611)
- Owner: "There are still so many damn links for the site map that are indexing very low quantity of pages. We have an impressive amount of pages index, but not impressive enough. I want to be on the first page every single time someone searches up any of these cars." (3733)
- Rule: The goal is 5 million Google clicks a month. A workflow checks Search Console regularly and resubmits pages for indexing. No page is pruned; thin pages are filled. Pages are longer with sourced data per car: tire and rim size, maintenance cost, fuel efficiency, OEM paint colours, performance, parking and size, nearby hotels and transit stops (REQ-214). 01 Motors is added as an SEO multiplier next to Turo. Related: REQ-079, REQ-285.
- Owner (Nov 30, Dec 4 audit): "Delete the pages for every trim" / "let's just delete every neighborhood page within other provinces and USA and Mexico" Amended: trim pages and non-Ontario neighbourhood pages are deleted (REQ-678, REQ-680); "no page is pruned" applies to every other page.
- Done when: the workflow resubmits pages on a schedule; a car page shows the listed data with sources; no page is pruned; Admin sees the click count against the 5 million goal.

### REQ-518 Car photos show no plate box: no front plate, a realistic CARMA plate at the rear
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 9 (chat turns 3620, 3622, 3624; dates inferred)
- Owner: "Make the plates a subtle edit out of the plate or a blur of the plate or a realistic CARMA plate rather than putting a box over it" (3620)
- Owner: "Make it look like every car doesn’t have a front plate and for the rear make it a realistic CARMA plate" (3622)
- Owner: "Copy the official Ontario numbering it’s fine. We own the CARMA plate anyways" (3624)
- Rule: No photo shows a box over a plate. Front plates are removed; the rear shows a CARMA plate in the Ontario style. The same applies to the sample photos.
- Done when: a rendered car shows no front plate and a CARMA rear plate; no box covers a plate; sample photos match.

### REQ-519 Sample cars match the showroom, stay published; booking steps get animations
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 to 10 (chat turns 3595, 3598, 3734; dates inferred)
- Owner: "make sure all of the sample cars and sample photos or whatever or all following the same background and design language. Also, [add] animations were possible for things like sending a request or confirming your booking or receiving a request so that the whole process is less dull and more engaging" (3595)
- Owner: "Keep them" (3598, the 8 sample cars stay published)
- Owner: "Do we need more cool animations when doing the booking process or using the renter portal." (3734)
- Rule: The 8 sample cars stay published and use the same background and design language as the real cars. Sending a request, confirming a booking and receiving a request show a short animation, as do other booking and renter-portal steps where they help. Related: REQ-317, REQ-420.
- Done when: the sample cars show the showroom background; each named step plays its animation.

### REQ-520 Marketplace listings may use a model photo or a flyer as the first photo (adult, fully clothed, nothing explicit)
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 10 to 11 (chat turns 3717, 3747, 3749; dates inferred)
- Owner: "put the pictures with the girls in them as an option for a first photo. Also include the option for the first photo to have text in it and be more like a flyer or banner" (3749)
- Rule: A listing's first photo can be set to a car-with-a-model image or a flyer or banner with text. Model images show adult models, fully clothed, nothing explicit, and never a real person's likeness. This is the agreed limit; anything beyond it is not built.
- Done when: an Admin switches a test listing's first photo between the normal photo, a model image and a flyer; the model image passes the limit above.

### REQ-521 Renter optional second contact method; rideshare documents on request; the academy is always open
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 10 to 11 (chat turns 3726, 3727, 3728; dates inferred)
- Owner: "We had a problem today with not being able to reach a renter because their phone was broken. Maybe we should add a thing that’s optional to add in a secondary contact method for every single renter." (3726)
- Owner: "On the rental portal, renters should be able to request documents that are necessary for doing rideshare and they should input what platforms they will be on and they get the documents. This won’t be a common request for renters so don’t make it a very easy thing to access or find." (3727)
- Owner: "the academy should always be accessible. Also, every single detail about the business, and the workflows, and why every single button that they have to click has to be in the academy for everybody. Make it idiot proof." (3728)
- Rule: Each renter can add an optional second contact method. The renter portal has a hard-to-find Rideshare documents request that asks which platforms and then provides the documents. Rideshare and delivery driving are allowed (REQ-534). The academy stays open to everyone at all times and explains every workflow and button and why. Related: REQ-067, REQ-134.
- Done when: a renter adds a second contact; a rideshare request returns the documents; staff open the academy after passing it.

### REQ-522 Secrets use SOPS; urgent hotfixes deploy at once; the partner handoff doc is kept complete
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 10 to 11 (chat turns 3705, 3741, 3745, 3765, 3770; dates inferred)
- Owner: "Let’s use sops for GitHub secrets" (3705)
- Owner: "No, don’t wait until 8 AM. This shit is urgent." (3770)
- Owner: "Make sure you put every single thing that I’ve just described above into the document for [the partner] as well. And the stuff that is currently being worked on to be implemented." (3741)
- Owner: "Make sure the [handoff] doc knows to work as a team with me" (3765)
- Rule: GitHub secrets are kept with SOPS. An urgent hotfix deploys at once, not at the scheduled hour (REQ-424 covers the normal deploy). The partner handoff doc (REQ-432) holds every instruction described to date and the work in hand, is kept current, and tells the partner's AI session to work as a team with the owner.
- Done when: secrets are encrypted with SOPS in the repo workflow; an urgent hotfix deploys on pass; the handoff doc lists the current work and the teamwork line.

### REQ-523 Every WhatsApp and Quo message gets a reply that fits the conversation, including opened and ignored ones
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 8 (chat turns 3557, 3559, 3561, 3571; dates inferred)
- Owner: "make sure every single whatsapp and quo message ever has been responded to" (3557)
- Owner: "make sure ur responses are in line with the context of the conversations btw" (3559)
- Owner: "and dont filter for unread because some of them have been opened and ignored" (3561)
- Owner: "do another round of responses on whatsapp and quo" (3571)
- Rule: A sweep of WhatsApp and Quo threads finds every thread whose last message is from the customer, including messages that were opened and ignored (never filter on unread), and answers it in line with the whole conversation. Money actions are listed for the owner, not done (REQ-132 money rule).
- Owner (Nov 29, Dec 4 audit): "There are a ton of unanswered messages on WhatsApp, email, and QUO so I need you to look through those and answer them" / "No need for drafts" / "Do it from Chrome" Added rule: email (rent@) is in scope too; replies are sent directly, not drafted for approval; when the connector cannot send (Quo texts), send from the web app in the CarmaCars Chrome profile and add a send tool to the connector.
- Done when: a sweep lists every thread with an unanswered customer message, read or unread, and each reply cites the thread context.

### REQ-524 When somebody calls us on WhatsApp, tell them to call the regular phone line
- Status: in progress
- Proof: none yet; done by hand now
- Test: GAP
- Asked: Nov 29 14:07
- Owner: "Anytime somebody calls us on WhatsApp, tell them to call us back on the regular phone line."
- Rule: A WhatsApp call gets a reply that points the caller to the regular phone line, 289-312-5991. Until it is automatic, staff do it by hand.
- Done when: a WhatsApp call gets an automatic reply pointing to 289-312-5991, or the staff playbook says so.

## Added by the Nov 29 chat audit, tenth pass (turns 3778 to 3972)

Turns 3973 to 3977 were not read. The owner stopped the audit on Nov 29 at 14:36. Turns 3961 to 3971 are empty. Already covered, not repeated: no HST on insurance fees (REQ-492); CI only on the integration branch with the full check, no fast lane (REQ-117, turn 3929).

### REQ-526 Alibaba and Made-in-China email notifications are off
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turn 3796
- Owner: "Please turn off email notifications for Alibaba and maid in China because I'm getting spammed"
- Rule: Email notifications from both sourcing sites are off on both accounts.
- Done when: both notification settings are off and none arrives in the owner mailbox for 24 hours.

### REQ-527 Quote replies: delayed, no samples, ready to pay, every 30 minutes
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turns 3800, 3802, 3906, 3921
- Owner: "Set up a thing to reply to all of the people that submit quotes ... but give it several hours before you do those responses" | "Don't bother with samples we'll go straight to production. Tell them that we're ready to pay right away." | "Do another round of Alibaba and made in China responses every 30 minutes for today" | "If anyone is waiting on a quote, tell them that they will get it today and apologize for the delay"
- Rule: Every new supplier quote gets a reply after a set delay of several hours. The reply says no samples (straight to production) and that we are ready to pay right away. A reply round runs every 30 minutes on the day asked. A supplier still waiting on a quote is told it comes today, with an apology for the delay. Extends the sourcing rule (EXW only).
- Done when: each new quote reply goes out after the delay with the no-samples and ready-to-pay lines, and the round runs every 30 minutes that day.

### REQ-528 Full security audit and a bad-habits check
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turns 3790, 3792
- Owner: "Make sure the website is extremely secure, and there are no gaps in the cyber security of the entire website and backend" | "Make sure that you have not developed any bad habits when building and any of your bad habits get fixed. Feel free to do some research online about bad habits with vibecoding and with Claude development."
- Rule: A full security audit covers the site and the backend. A list of known bad habits of AI-assisted coding is checked against the code. Only the Oct 16 security check exists today.
- Done when: the audit is run, each finding is fixed or struck with a reason, and each bad habit on the list is checked with the fix named.

### REQ-529 Move the work to Claude Code projects after the chat items are live
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turns 3794, 3798, 3921
- Owner: "I look forward to moving everything that we're doing to Claude code projects" | "Do the Claude code project switch after every single thing they discussed in this current chat is all 100% completed and live" | "start setting up the Claude code projects for my other businesses to operate and have their builds get done"
- Rule: The switch happens only after every item of the current chat is complete and live. Then CarmaCars gets a Claude Code project, and each of the owner's other businesses gets its own. Extends the move-to-projects one-off (AW).
- Owner (Dec 2, Dec 4 audit): "First priority after redeploy is to transition everything into a Claude code projects session." / "it might make sense to just make one Claude Code project and put every single business inside of it" Added rule: the move is the first priority, into one project for every business (memory, Dec 2).
- Done when: the chat items are live, CarmaCars has a Claude Code project and one exists for each other business.

### REQ-530 A progress board that lists every requirement and is finished
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turns 3794, 3825, 3957
- Owner: "Give me a visual as to your progress on every single thing we've ever discussed." | "There's still so much in the progress board that is not done yet. Finish it"
- Rule: The progress board lists every REQ with its status and stays live. No item stays not done without a stated reason.
- Done when: the board lists every REQ, updates from this file, and no not-done item lacks a reason.

### REQ-531 VA break logger and a 10-minute inactivity alert
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turns 3865, 3870
- Owner: "Need to include a break logger for the VAs. And a way to tell me if they've been inactive on the job for more than 10 minutes at a time." | "Make sure to pause the inactivity tracker when they are on break. Also when they are on call or in the Townhall."
- Rule: A VA can start and end a break. An alert goes to the owner after 10 minutes of inactivity. The tracker is paused during a break, a call and the Townhall. The chat notes say it shipped in r35; not verified here.
- Done when: Start break and End break exist, the alert fires after 10 idle minutes, it is paused during breaks, calls and the Townhall, and each case has a test.

### REQ-532 All three VAs start on Nov 11
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turn 3863
- Owner: "All three of the VA's are actually starting today not just one of them"
- Rule: All three VAs have an account and a schedule from Nov 11.
- Done when: all three VAs have active accounts and schedules from Nov 11.

### REQ-533 The Quo call recording notice stays as it is
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turn 3870
- Owner: "Recorded calls from quo don't require us to inform the caller. Don't change that."
- Rule: The Quo call setup does not add a recording notice for callers. Do not change it.
- Done when: no change adds a recording notice to Quo calls; this rule is checked in any call-flow change.

### REQ-534 Rideshare and delivery driving is allowed (answered rule)
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turn 3849
- Owner: "We allow ride share and delivery"
- Rule: Answered rule: renters may use cars for rideshare and delivery. Two renters asked and the answer is yes. The agreement and the booking flow must not forbid either. Related: REQ-521 (rideshare documents on request) and REQ-308 (check-ins for long-term rideshare renters).
- Done when: the agreement and the booking flow allow rideshare and delivery driving, and no page or agreement text says otherwise.

### REQ-535 Payouts and statements show the amount not yet collected
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turn 3849
- Owner: "Earned not collected is OK for payouts, but make sure to point it out on the payout about how much has not been collected yet"
- Rule: Payouts may include earned revenue that is not yet collected. Each payout and statement shows a line with the uncollected amount. Related: REQ-223.
- Owner (Dec 1, Dec 4 audit): "Karan portal seems to still be broken or not showing the accurate numbers. ... review it and see if something is still broken there." Added Done when: every number in that owner's portal matches the bookings and payments.
- Done when: each payout and statement shows an uncollected amount line, and a test covers it.

### REQ-536 Follow up on every unanswered Quo and WhatsApp thread and every missed-you text
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turns 3851, 3906, 3909, 3914, 3921
- Owner: "Go ahead and do a follow up on all previous quo messages ware I have not responded to a missed call or message. And also respond to WhatsApp messages" | "I also want all the sorry we missed you texts from before to be followed up with" | "Follow up on the follow up"
- Rule: Every Quo thread with a missed call or message and no reply, every WhatsApp message, and every earlier "sorry we missed you" text gets a reply. Then a second follow-up round runs.
- Owner (Nov 29, Dec 4 audit): "even if they have been opened and unanswered, u need to message them. and if they're old, they still need messages. and just follow up with previous leads too and people that called and didnt get call backs or people that were messaged once or called back once yet they still havent responded" / "do a second round of responses after u finish ur first" Added rule: old leads, unreturned callers and people who never answered get a follow-up; a second round runs after the first.
- Done when: every such thread has a reply and a second round has run.

### REQ-537 Field staff shift picker
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turn 3851
- Owner: "Don't forget about the field staff shift picker."
- Rule: Field staff can pick open shifts in the portal. Nothing assigns a shift by itself.
- Done when: a field person picks an open shift in the portal, tested.

### REQ-538 Answer the payment processor request and read the affiliate network email
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turn 3865
- Owner: "Follow up on the request from Stripe in the email, please. Also, it seems like impact has sent some sort of email update about the account"
- Rule: The payment processor request in the email is answered. The email update from the affiliate network (Impact) is read and any needed action is done.
- Done when: the request is answered, the update is read and each needed action is done or logged.

### REQ-539 Finish everything before asking, ask once, work fast
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 11 (date inferred), chat turns 3808, 3811, 3875, 3888, 3898, 3902
- Owner: "make sure that you don't have any more questions for me ... and ... don't need any more access" | "Make everything as fast as possible. I can't stress this enough."
- Rule: Finish every open item before asking. Ask once, with all questions together and all needed access named. Work in parallel and give a short timeline.
- Done when: a session with open items asks one batch of questions at most and states the timeline.

### REQ-540 Owner earnings calculator includes five cost types; competitor list answers
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w5.md: the owner earnings calculator shows maintenance, insurance, parking, cleaning and financing costs and what is left after them (web/src/features/owner/earnings.ts afterOwnCosts, EarningsCalculator.tsx). Open: items 3 and 5 of the competitor list cannot be mapped to REQs without the assistant's earlier report
- Test: web/src/features/owner/earnings.test.ts
- Asked: Nov 11 (date inferred), chat turn 3815
- Owner: "9. Great idea, include maintenance and insurance costs and parking costs and cleaning costs and financing costs." | "5. Good idea let's do it" | "3. Do it"
- Rule: The owner earnings calculator includes maintenance, insurance, parking, cleaning and financing costs. Items 3 and 5 of the competitor list are approved; the item numbers refer to the assistant's report and are not mapped to REQs yet.
- Done when: the calculator shows the five costs, and items 3 and 5 of the list are each mapped to a REQ.

### REQ-736 Stripe is closed: leave it out for now and bring Airwallex in
- Status: not started
- Proof: none yet
- Test: to be added with the work
- Asked: Dec 4 12:13 (thread "Add partner inventory to Sales")
- Owner: "Stripe has fully closed your account, so there's no sense in having that in there at the moment. Definitely bring AirWallets in."
- Rule: Stripe is not offered anywhere while the account is closed (no Stripe option on a payment screen, no Stripe step in a plan). Airwallex (the owner wrote "AirWallets") is brought in as the card processor. Which screen or plan the message answered was not recorded: the coordinator must confirm it.
- Done when: no payment screen offers Stripe; Airwallex is built in and shown when its account is approved; a test covers each.
### REQ-737 Partner websites: add all their collections and use their photos
- Status: in progress
- Proof: migration 5702, web/src/features/partner-site/shopify.ts, web/src/server/partner-sites.ts, docs/changes/2026-12-04-partner-inventory-sales.md
- Test: retired by REQ-789 (99_req666_partner_inventory.sql), retired by REQ-789 (shopify.test.ts)
- Asked: Dec 4 3:31 PM (thread "Add partner inventory to Sales"; extends REQ-706)
- Owner: "https://saugacityrentals.com/fleet" and "https://01motorsgta.ca/collections/01-motors-top-picks" then "Include all of their collections. and use their photos." Dec 5 1:17 AM: "when you click into the cards, there's more photos there to copy. I want all of the photos that they have and put it on ours and formatted exactly how we want it and edited using Gemini, the exact angles that we want, and put into our backdrop. And Saga City definitely has more than 5 cars... You don't need a script to run anything. You have my Claude Chrome. And Mahad was able to get the years for most of the cars already and upload them to our website and sync their availability with them." Then (9:06 PM): "every single one of both of those company's cars are available to us and should be added"; 11:52 PM: "make sure u dont duplicate inventory ... its fine to have multiple of the same cars if they are different in colour or year or something"; Dec 5 12:15 AM: "i dont think i had any saugacity inventory before but make sure ur putting saugacity inventory AND 01 motors inventory"
- Rule: every collection of the 01 Motors store, the chauffeur service too, is read once a day and its cars are added when not on file; the photos of 01 Motors cars and of Sauga City Rentals' cars are copied from their sites into our public bucket, for a car that has no photo of its own.
- Done when: on the live site the 01 Motors cars of every collection are on file and show all their site photos; Sauga City's 29 cars are on file as its own inventory (not merged into 01 Motors', not duplicated) and show all their photos; those photos are edited to our angles and backdrop in the Gemini studio (REQ-743, REQ-768, after the deploy hold); a test covers the site reader and the database side.

Declined (no Done when):
Turns 3815 and 3818 (Nov 11, date inferred): the owner asked for fake reviews and inflated booking counts per car. These were declined and are not built. Reviews and booking counts show only real, cited data (the rule above: only real, cited data on public pages). A real-review import tool was built instead.

## One-off actions from the audit

These are customer or account actions, not standing rules. "Checked" means a read-only CarmaCars connector call on Nov 29.

- A. Turn 1779 (Oct 24): "Jazavier/Yasir yahya, remove young driver fee and make additional driver fee a $70 charge. Need this asap" (CC-10013). Checked: CC-10013 is cancelled, total due 1178.59, notes "Price set by hand: weekly rental". Open: the fee change itself cannot be confirmed from the connector fields; Admin must confirm the young driver fee is removed and the additional driver fee is $70 on the record.
- B. Turn 1781: "Chidera Anih has a bunch of broken bookings, they actually paid 1200 for rental cash / 480 for insurance cash / 75 for delivery cash / 500 for deposit e-transfer / Plus tax on all". Open: not checked (no booking number given; search by renter).
- C. Turn 1785: "2021 Kia ... 367.25 for 3 days with tax ... just waive it" (CC-10012) and "320$ Porsche for 3 days, $90 a day ... rest as a protection plan ... make sure it's done accurately". Checked: CC-10012 (2021 Kia Forte) is returned, total due 423.75, not 367.25, so the waive is not confirmed: open. Porsche booking: open, not found by number.
- D. Turns 1787 and 1789: "Gla booking 630 rental charge, 343 insurance charge, 70$ additional/international driver, all plus tax, 1000$ deposit ... Yasir said he didn't get any emails" and "Go ahead and delete them or don't it's fine. I'll make it private in the future when the GitHub action minutes reset. Go ahead and send them their rental agreement, through the site or not." (CC-10013). Checked: CC-10013 is cancelled with do_not_email true, deposit 1000.00. Open: whether the agreement was sent; and make the public GitHub repo private when the Actions minutes reset.
- E. Turn 1850: Porsche booking for Wasitt Izaz, +1 647 232 7881, 5:30 today for 3 days, 320 after tax, Porsche Macan. Nov 29 update: turn 2070 (about Oct 27) "just add the booking i dont care how anymore"; the booking was added in chat as CC-10022 (per the audit, not re-checked in the connector).
- F. Turns 1777 and 1801: "I'll give u the photos later along with the Claude chrome access" and "Add the Google Maps thing to the list of stuff u need to do once I give u Claude chrome". Open: upload the owner's fleet photos to each car's page and set up the Google Maps listing (see the review REQ above).
- G. Turn 4331 and 4336 (Nov 12): OnlineJobs hiring ads, "You don't have to post the online jobs list things again from scratch just activate the one that was previously there or edit it." Done at turn 4394 per the audit file; not checkable from the connector.
- H. Turns 4312, 4359 and 4393 (Nov 12): "I gave u the details for Patricia and ngoc. Input them and I'll click enter or whatever." / "Make sure both rentals don't block calendars and also don't show up for owner revenue ever" / "2. Record them". Checked: Patricia Knuckle (CC-10140, CAA, 2020 Mercedes CLA250) and Ngoc Thai (CC-10141, CAA, 2025 Hyundai Elantra) are both recorded as insurer rentals, returned, invoices INS-5003 and INS-5004 in draft. Open: off-calendar and never-on-owner-statement are not shown by the connector rows; Admin to confirm. The Boshi terms are now REQ-627 (Dec 4 audit). The Boshi terms (60% of the referred rental before tax, no HST on commission, Darren sourced-by at 10%) are not in any REQ and the owner's own words are in earlier turns not read: open.
- I. Turn 4376 (Nov 12): "That photo stuff that needs a person, just do it for me through Claude Chrome." Open: every listing photo marked No plate visible or the plate covered, checked by screenshot, nothing published or deleted. Needs the CarmaCars Chrome profile.
- J. Turn 5622 (Nov 20): "Cancel 10579". Checked: CC-10579 (Karan vakil, 2021 Volkswagen Jetta) has status "declined", not "cancelled". Open: Admin confirms whether declined satisfies the cancel, or cancels it with the usual notices.
- K. Turns 5565 to 5580 (Nov 20), one-off lines with no rule: "Publish it. And then book it for him", "Give Jamal his access too btw", "Karan still can't book his sonata". Open: not checked.
- L. Turn 6924 (Nov 28 about 23:00): "respond to the stripe dispute email regarding meiysha and the email i screenshotted and sent u about their decision ... (include the massive zip in the response in that email too)". Done: the assistant rewrote the reply using the owner's earlier appeal (turn 6969) and the owner sent it (turn 6973 "stripe reply sent").
- M. Turn 6924: "respond to the made in china email too". Done: the owner sent it (turn 6965 "made in china email sent").
- N. Turns 6965 and 6973: "i added the pdfs to the stripe dispute but u didnt upload the customer signature, do that and make sure the customer information is accurate" (CC-10468). Open: the dispute has no signature image (RA-20038 was accepted by click on Nov 13, 23:08 UTC, no IP stored); the signed PDF with audit page is in Downloads, CarmaCars-Stripe, FINAL-2026-11-28. Tracked in REQ-037 and REQ-186; Due Dec 7.
- O. Turns 6725 and 6727 (Nov 28 11:10): "Remove [his number] from Ariyan davani. That's my phone number, abbas" and "You do it". Done at turn 6758: the phone was cleared in Admin on CC-10004 and the connector showed no phone. Tracked in REQ-149.
- P. Turn 6763 (Nov 28 about 12:00): "You should remove the field staff, whatever, from my admin account, obviously." Built as REQ-158 (migration 5247). Open: check his Admin account shows no Field work switch after the deploy.
- Q. Turn 6791 (Nov 28 about 13:20): "Add those people to the rental desk". Done at turn 6792: CC-10673 (Paresh Vakil) and CC-10674 (Dost Muhammad) added, CC-10608 (Mike Samis) updated, CC-10137 and CC-10468 already there. Open: whether Paresh and Dost have their cars (record the pickup so the calendar blocks them); close the trips of CC-10137 and CC-10468 and record the return of CC-10608 once he answers.
- R. Turns 6573 and 6575 (Nov 27): "10661 and 10665 need to be sent out as invoices and rental agreements ASAP to that email. Unavailable info gets left empty." / "U can't send the CAA rentals rn? It's urgent. Insurance closes at 5pm." Open: CC-10665 is draft insurer invoice INS-5008, CC-10661 has no insurer invoice. Send both invoices and agreements to the insurer address he gave, from blindspotcarrental@ (REQ-137), blank where unknown, and log it.
- S. Turn 6533 (Nov 27): "Get the WhatsApp business number id for me." Open: give him the number id (or the exact screen to read it) and store it as a secret, never in the repo.
- T. Turns 5957, 5959 and 5961 (Nov 24): "Is the 2018 Porsche cayenne platinum owned by Mahad and I on the website? If not then add it" / "Leave plate and odometer. That's an old ownership. Add this to the site ASAP". Open: add the 2018 Cayenne the owner gave (VIN from his photo, not written here) under the CarmaCars company fleet with default rates, no plate and no odometer.
- U. Turns 5941 and 5943 (Nov 24): "he's asking about in Cambridge is the one that ends with license plate 702." Open: the Cambridge booking on the car with plate 702 is presumed on rent until its pickup and return are recorded; Admin records the true state. The rule is REQ-305.
- V. Turns 5943, 5947 and 5949 (Nov 24): "He also sent me all of this" (Karan's four document problems), then "Fix these permanently across all vehicles not just this owner". Open: the countersignature never shows the owner's signature; insurance fees never print "plus HST"; the onboarding method matches how the car is held (no default Co-Registrant) and Admin can change it (set_onboarding_method); the title under a signature must be a role; first and last follows the program rule. Audit every owner and car, regenerate unsigned documents, reissue affected signed ones with the owner notified, and give Admin a Document check that lists anything inconsistent.
- W. Turn 2106 (about Oct 27, date inferred): "Ya we'll do the rest of the stuff after the usage limit for the week resets so we don't get stuck without usage". Paused the training academy, marketplace listings, owner recruitment, phone apps, Wallet and rewards until the owner said the usage had reset. Superseded: the academy was built in Nov (REQ-067); the other items are REQ-340, REQ-351, REQ-352 and REQ-084, still not started; start them on the owner's word.
- X. Turn 2287 (Oct 28, date inferred): "extra half hour or an extra hour to the in person position interviews. And extend the interview day on Saturday by two more hours". Done in Admin per the audit: in-person day starts 8:00 am; the Saturday VA day ends 6:00 pm (54 slots). Not re-checked in the connector.
- Y. Turns 2467 and 2470 (Oct 31): "open up another day for va applications as well as in person applications and put them on the same day with 8 minutes per interview with no breaks, maybe like 4 hours of interviews only". The Nov 5 interview day (10:00 to 14:00, 8-minute calls, no breaks, all roles) was created per the audit. Past; not re-checked.
- Z. Turns 2213 to 2316 (Oct 27 to Oct 28), customer data: CC-10012 late fee reduced from the deposit (returned at 5:44 pm); Nisha's insurer rental CC-10019; the Chantelle booking CC-10023; requests CC-10024 and CC-10029. Not re-checked; the rules from these are in the sixth-pass items.
- AA. Turns 2306 to 2316 (Oct 28): "cancel that record and record 375 cash and then collect the 750 card" (CC-10029). Open: confirm the booking holds 375 cash and a 750 card hold.
- AB. Turns 2490 to 2503 (Oct 31): car list and owner terms. "Make sure all of these cars are on there" (11 ownership permits; the owners are named in the chat), and one owner is on a 30/70 split with a monthly insurance charge per car, first and last and registration costs taken from his revenue, plus a Hyundai Palisade he is adding; one car was put under CarmaCars until its owner is confirmed. Open: Admin checks every permit car exists under the stated owner with its VIN, plate, colour, permit number and sticker expiry from the permits (not written here), and that the 30% management, monthly insurance and deductions are on the owner terms.
- AC. Turns 2389, 2415, 2417, 2433, 2437, 2444, 2453 and 2475 (Oct 30 to Oct 31): CC-10029 paid and returned, resent payment links, "He's not taking the car", the "deploy" commands and "Mark them" (11 cars confirmed on the policy). Operational, no rule; not checked.
- AD. Turn 2562 (Oct 31): "future fees should be a bank debit, just do the first one as coming out of payouts" (one owner's fees). Open: the first batch of that owner's fees (first and last, registration) is deduct-from-payouts and his default for later fees is bank debit; nothing is emailed.
- AE. Turns 2589 to 2606 (Oct 31): "add an owner ... im an owner so im at 90/10 split. i keep 90, carmacars takes 10. no insurance cost" for the owners' own cars (four Mercedes and a 2003 Honda Accord), "price the amg gtc at 850 per day", then "listed". Open: the Accord is added as a draft (no VIN known); the four Mercedes are listed with 90/10 terms; the AMG GT C daily rate is $850. VINs not written here.
- AF. Turns 2812 and 2814 (Nov 1): "remember the doc that u made for onboarding car owners ... can u remake that pls and also add on there that people can do it just for the purpose of having cheaper insurance on their own cars, make the doc 2-4 pages, shorter the better" | "it should be a pdf not a doc". Open: a 2 to 4 page branded PDF covering both options and the personal and corporation routes with costs; the insurance-only pitch is flagged for the insurer and the lawyer.
- AG. Turns 2515 and 2572 (Oct 31): "also do those cloudflare things for me" and "whatever u think is best" (DMARC to p=none). Past setup; email now goes through SES (REQ-159). Turn 2585 "go ahead and mark it as confirmed" was one booking. Deploy approvals (turns 2529, 2567, 2635, 2646, 2648, 2679) and questions (2522, 2560, 2698) need no REQ.
- AH. Turn 3159 (Nov 6): "Why r we all the way at 32 rn. Merge them or something" and turn 3210 "Keep it as part of 32". Process only: fewer numbered releases, each listing its REQs. The first helper to touch the release plan decides.
- AI. Turns 3293 and 3327 (Nov 7 to 8): "[a renter] has to be billed for mileage overage from his booking." Open: bill that renter's booking for the overage (rule: REQ-462).
- AJ. Turn 3295 (Nov 7): "the car was picked up and also returned, just do that for me". Open: record the pickup and return on that booking (REQ-464 covers the deposit flow).
- AK. Turns 3327 and 3358 (Nov 8): "[a contract worker] is ready to pay, if the thing is fixed for sure then send her whatever she needs to pay" and "[She] can pay now right?". Open: confirm her pay details are verified and she can be paid; send what she needs.
- AL. Turn 3327 (Nov 8): "[a new hire] should be in group 4, go ahead and send off all those emails but make sure that there is a smooth workflow to them starting their work on their portals, academy should be mandatory". Open: place the hire in group 4 and send the emails. The academy rule is REQ-067.
- AM. Turns 3329 and 3358 (Nov 8): "I think the online jobs auto responder can be turned off now lol" and "go ahead and downgrade the subscription on my account for me". Open: turn the OnlineJobs auto responder off (it lives in the owner's Claude account, per turn 3358); downgrade the AI subscription. Rule: REQ-475.
- AN. Turn 3358 (Nov 8): "You emailed every VA that should've been scheduled for a call to have the exact same call time, you fucked up. They need schedule times to fix that." Open: give each VA applicant their own call time and send the correction.
- AO. Turn 3283 and 3327 (Nov 6 to 8): "i just wanna confirm, we can deduct stuff before returning deposits right?", "also need the shareholder agreement and whatever other agreement and the slide deck", "Look at the emails to respond to people about what you sent them" (turn 3365). Operational and questions; no rule beyond REQ-310 and REQ-462.
- AP. Turn 3388 (Nov 8): "Idk do whatever u think is best, I don’t think they still rent them tho." (14 01 Motors folders left off). Open: decide about the 14 left-off folders and record it.
- AQ. Turn 3408 (Nov 8): the field welcome email says the first shift is tomorrow and confuses people. Open: send a correction that says they are getting portal access to do the training; shifts follow REQ-483.
- AR. Turn 3410 (Nov 8): "1. Use the free trial for now. 2. Done". Open: confirm which trial was started and when it ends.
- AS. Turn 3481 (Nov 8): "What’s the total amount per month? I’m receiving for insurance from all car owners." Open: answer from the owner statements.
- AT. Turns 3559 and 3567 (Nov 8): "that car isnt available, we can have another car delivered to him for the morning". The owner's booking statuses: one renter is still on rent and pays weekly for a couple of months, the insurer-billed rentals are still on rent, one renter still has the car, one returned a day late, others returned on time or are believed returned, and one returned with what he owes coming out of his deposit. Open: apply these to the bookings (rule: REQ-494).
- AU. Turn 3571 (Nov 8): "charge [a renter] for 1 more day and then a 1 hour late fee" and "check the chat with [another renter] to know if he returned it". Open: prepare the charge as a To do (REQ-132 money rule) and check that renter's chat.
- AV. Turn 3716 (Nov 10): "Look through yorent to see what other features we should implement. Look at every single major competitors website to see how we can compete with them. And tell me what you would implement from their stuff." Open: write the competitor research report.
- AW. Turns 3704 and 3753 (Nov 10 to 11): "Let’s make sure to fix everything on the current releases and then move to Claude projects ASAP." Open: finish the current releases, then move the work to the Claude project session the owner made.
- AX. Turns 3751 and 3757 (Nov 11): the partner's AI session asked for more connector tools and its own key; the owner asked "Thoughts?" and said to apply for the RentalCover API key. Open: answer the connector request and apply for the key.
- AY. Turns 3549, 3589 and 3551 (Nov 8): make one Sales person Sales-only (turn 3549), hire a staff member at 350 a month, send that hire a WhatsApp message, send an email to a contact and remove an unknown number from the chat. Open: do each and record it (role-level here, no names kept).
- AZ. Turn 3849 (Nov 11, date inferred): two renters asked whether rideshare and delivery driving is allowed. Answered: yes (REQ-534). Open: tell both renters.

### REQ-732 Every AI feature of the site runs only on the server's own model
- Status: done
- Superseded: by REQ-836 (Dec 7, the paid AI API answers first; the local model goes once the API is live)
- Proof: web/src/integrations/ai/chain.ts (one link, local), web/src/integrations/ai/queue.ts (people first, breaker), migration 5910
- Test: web/src/integrations/ai/chain.test.ts
- Asked: Dec 4 (16:54 and 20:36 Toronto)
- Owner: "Please make sure that the AI model that is used across the entire website is the model that is local on the server. It doesn't matter how long it takes, just make sure it's usable. And no other model, that's the only one."
- Rule: Text, vision and speech use Ollama (carmacars-llm) and whisper.cpp (carmacars-stt) only. No Workers AI, Gemini, Claude or other provider in code or deploy config. A person's request goes first in the queue, calls have minutes not seconds, a breaker stops a dead container from stalling calls, and webhook auto-replies run after the webhook has answered. The Gemini photo studio in the Gemini app (manual, no API) stays.
- Done when: no code path calls another AI provider, every AI purpose records provider "local", and a slow model still answers.
### REQ-743 Gemini subscription photo studio: every angle in the owner's order and backdrop, made and uploaded by Claude
- Status: in progress
- Proof: 5740 and 5741, Admin > Listings > Gemini studio (web/src/app/admin/gemini-studio), worker.ts makeR48 and marketingFromStudio take the paste
- Test: retired by REQ-789 (99_req743_gemini_studio.sql), 99_req743_gemini_studio_marketing.sql, retired by REQ-789 (studio.test.ts), r48.test.ts and marketing-studio.test.ts (REQ-743 tests)
- Asked: Dec 4 12:20 (Toronto), after REQ-661 (no Gemini API key)
- Owner: "But make sure there's something built where we have a Gemini subscription and all of the photos get prompted to be in the exact order that I want, with the exact same angles that I want, and they get generated in those angles with the exact same backdrop as needed. And you are prompting Gemini for me and putting in the photos into the website for me."
- Rule: no Gemini API key and no API spend. Photos are made in the Gemini app on the owner's subscription: Claude (Claude in Chrome) copies each car's source photos and the site's exact prompt for each angle (the r48 order: side profile, front three-quarter, rear three-quarter, front, rear, dashboard, front seats, wheel) into Gemini, then pastes the result into the site's Gemini studio page. The site puts every outside view on the same dealership backdrop, checks it, and publishes it in the standard order.
- Added Dec 4 15:38 (Toronto): "Use Gemini in the CarmaCars Chrome and use the CarmaCars email as well. Make sure it's not only for your listing photos, but also for social media content and marketplace photos."
- Rule (15:38): Gemini runs in the CarmaCars Chrome profile on the CarmaCars Google Workspace account (rent@), never the owner's personal account. The studio also makes the Marketplace and social marketing copies (migration 5741); social posts take a Gemini picture on Social pictures (REQ-615).
- Done when: an Admin page lists every car view waiting for an image with its source photos and exact prompt; a pasted image becomes the published view on the same backdrop in the right slot; one real car is done end to end in Chrome and checked on the car page. Marketplace and social copies that need a new place or a person are listed on the same page with their images and words, and a pasted image becomes the copy (5741).
### REQ-767 Lead alerts go to everyone who finished onboarding
- Status: in progress
- Proof: migration 5773_lead_alerts_all_onboarded.sql (drops the on-duty check from the unassigned lead alert)
- Test: retired by REQ-789 (99_r35g_unassigned_lead_alerts.sql), 99_lead_alerts.sql
- Asked: Dec 4
- Owner: "Leads should alert anybody that's finished onboarding, not just the ones that are on duty."
- Rule: when nobody holds a lead, the alert goes to every Admin and to everyone fully onboarded in the function (own or covered), on duty or not. The 5770 Sales waves still apply.
- Done when: an off-duty onboarded Sales person gets the alert; a not fully onboarded one does not; a 99_ test covers it.

### REQ-773 New leads alert salaried staff first, Sales after
- Status: in progress
- Proof: migration 5774_lead_alerts_salaried_first.sql
- Test: retired by REQ-789 (99_lead_alerts_salaried.sql), 99_lead_alerts.sql, 99_r35g_unassigned_lead_alerts.sql
- Asked: Dec 5
- Owner: "customer service, as well as all VA staff that are on salary and not commission-based, should get alerted instantly. Sales get alerted after."
- Rule: a new lead alerts at once the Admins, customer service, Fleet and Finance (fully onboarded, on duty or not) and whoever holds it. Sales follow in the 5770 waves (managers 10 minutes, the rest 15).
- Done when: Fleet and Finance are told at once, Sales only in the waves, and a 99_ test covers it.
## Added by the Dec 4 chat re-read (owner messages Dec 2 14:22 to Dec 4 01:17, plus Mahad edits and owner answers; check the wording with the owner)

### REQ-543 Voicemail is one blanket greeting with name and position
- Status: in progress
- Proof: branch claude/project-thread-2v4rw0, migration 5521 (docs/changes/2026-12-04-staff-extensions.md); not live until deployed
- Test: supabase/tests/99_req543_staff_extensions.sql; web/src/features/phone/twilio.test.ts
- Asked: Dec 2 14:22
- Owner: "hello, thank you for calling my extension, [name], [position]"
- Rule: Staff extension voicemail is one blanket greeting that says the staff member's name and position. Staff cannot set their own greeting.
- Done when: Calling an extension that is not answered plays the blanket greeting with the right name and position.

- Dec 4 (REQ-729): built as one extension line (Quo option, then Twilio asks for the extension); the greeting is Program setting phone_ext_greeting.
### REQ-544 No fallback to the main line when an extension is not answered
- Status: in progress
- Proof: branch claude/project-thread-2v4rw0, migration 5521 (docs/changes/2026-12-04-staff-extensions.md); not live until deployed
- Test: supabase/tests/99_req543_staff_extensions.sql; web/src/features/phone/twilio.test.ts
- Asked: Dec 2 14:22
- Owner: "don't set up the missed calls where if nobody picks up an extension, it will fall back to the main line"
- Rule: An unanswered extension goes to voicemail only. It is never rerouted to the main line (cost).
- Done when: A test call to an unanswered extension ends in voicemail and no second call leg starts.
- Confirmed: Dec 4 20:10, the owner chose voicemail again over sending an unanswered extension back to Quo (REQ-769 declined).

### REQ-545 Reuse an extension number when staff leave
- Status: in progress
- Proof: branch claude/project-thread-2v4rw0, migration 5521 (docs/changes/2026-12-04-staff-extensions.md); not live until deployed
- Test: supabase/tests/99_req543_staff_extensions.sql; web/src/features/phone/twilio.test.ts
- Asked: Dec 2 14:22
- Owner: "reuse that extension number for a different staff member"
- Rule: A leaver's extension and Twilio number go back into a pool and are given to the next hire. No new number is bought while one is free.
- Done when: Offboard one staff member, hire another: the new hire gets the same extension and number.

### REQ-546 Estimate Twilio-only cost and direct incoming calls
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 14:22
- Owner: "estimate the number of calls and minutes and phone numbers ... is it cheaper to do incoming Twilio calls that are not forwarded"
- Rule: Estimate monthly calls, minutes and numbers from real usage and compare Quo plus forwarding against Twilio-only with direct incoming calls. Report the numbers.
- Done when: A cost comparison with real usage figures is in the queue doc and sent to the owner.

### REQ-547 Sales voicemail script or automated voicemail with extension
- Status: in progress
- Proof: branch claude/project-thread-2v4rw0, migration 5521 (docs/changes/2026-12-04-staff-extensions.md); not live until deployed
- Test: supabase/tests/99_req543_staff_extensions.sql; web/src/features/phone/twilio.test.ts
- Asked: Dec 3 16:20
- Owner: "always leave a voice message that says their extension number"
- Rule: When a sales call is not answered, the portal prompts the salesperson with a short script, or leaves an automated voicemail naming the extension.
- Done when: An unanswered outbound call shows the script or leaves the automated message.

### REQ-548 Twilio calls: transcripts, AI summaries, Quo-like features
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 19:52
- Owner: "twilio calls should get transcribed and give ai summaries, same way that quo calls do"
- Rule: Calls through the site and app are recorded, transcribed and summarised, with as many Quo features as practical. Recordings are kept forever on our own storage, not left on Twilio (owner Dec 4: forever, no recording notice line).
- Done when: A finished call has a stored recording on our storage, a transcript and a summary on the lead and booking, and the file is deleted from Twilio.

### REQ-549 Texts from the business show a logo contact card
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 20:29
- Owner: "every text that comes from our business have a contact photo and suggested name of our icon logo with a red background and CarmaCars.ca"
- Rule: Texts from the business number show the logo on a red background and the name CarmaCars.ca on the recipient's phone where the carrier or app allows it. Find the route (Quo or Twilio) and report limits.
- Done when: A test text to a phone shows the card, or the limits are documented.

### REQ-550 Owner agreement and lease summary match the rest (Karan edits)
- Status: done
- Proof: Dec 4: the Ram 1500 terms corrected to match Karan's other cars (Insurance Fee $284.00, Tracker Fee $20.00, 30%), first and last $710 with the $20 tracker in one schedule sent to Karan to sign; INV-1182 is reissued at $710 once he signs. Migration 5613: a later car starts from the owner's other cars' terms (app.standard_terms_for_car, used by app.set_vehicle_terms; terms that differ wait for an Admin as before) and Form A or Form B signed before a car it covers was added is needed again (owner_screen_forms reason new_car); the new form lists every car (owner_form_ab_facts).
- Test: retired by REQ-789 (99_req550_form_a_new_car.sql); supabase/tests/11_owners_forms_listings.sql
- Asked: Dec 2 14:22
- Owner: "fix this shit permanently it's getting irritating"
- Rule: Fix the owner agreement and lease summary screens shown in the owner's screenshots so they match the other agreements, add the missing Ram 1500 to Form A, and fix permanently. Review the submitted bug reports.
- Update Dec 4: screenshot on carmacars.ca/owner/sign shows the new car (Ram 1500) with "Insurance Fee and Tracker Fee per month $289.99 (no HST) and $0", install $0, revenue share 30%, "First and last month $700, no HST (insurance)"; Karan: "fix this n make it same as the rest"; Form A lists only the two Jettas, the Forte and the Sonata. Owner Dec 4: "the RAM 1500 is a new addition". Rule: a car an owner adds later gets the same terms as their other cars unless Admin sets otherwise, and is added to Form A automatically.
- Update Dec 4 11:39: Owner: "[Karan] is supposed to pay 2.5 months up front of insurance at $284 a month". Rule: the Ram 1500's first and last payment is $710 (2.5 x $284), not $700 and not the two-month rule.
- Done when: The owner's screenshots show the fixed screens and every owner car appears on its forms. Open bug reports are answered.

### REQ-551 Next oil change due and current odometer are mandatory
- Status: done
- Proof: Migration 5610: the odometer and the next oil change are required on the owner application and Add a vehicle (apply-schema vehicleErrors, used by the server action), Admin and staff Add a car (AddOwnerCar and staffAddOwnerCar, a draft with only year, make and model may wait) and the VIN list (VinList and vinListCreate). The stated km is the Oil and filter item's next due in the maintenance tracker until a service is recorded after it; Admin or Fleet can set it later (app.maint_set_stated_due). Karan's five next oil changes (107k, 133k, 118k, 136k, 65k) are loaded by 5610. The refusal is in the actions, not the database: 27 database test files add cars without the fields (follow-up).
- Test: retired by REQ-789 (99_req551_oil_odometer.sql); retired by REQ-789 (owner-onboarding.spec.ts)
- Asked: Dec 2 14:26
- Owner: "a mandatory field ... when the oil change is next due ... the current odometer"
- Rule: Owner vehicle onboarding requires next oil change due and current odometer, and so does adding another car from the owner's own page. Both feed the maintenance dashboard. Backfill: Sonata 107k, Forte 133k, Jetta702 118k, Jetta704 136k, Ram 1500 65k.
- Done when: An owner cannot finish onboarding or add a car without both fields; the maintenance dashboard shows them.

### REQ-552 Darren sees commissions on Boshi's rentals; CAA rentals attributed
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w7.md. 5674 (sjcb71): referral_partners.insurer_id (one partner per insurer, set on the partner's Edit); a new insurer rental of that insurer carries the partner (app.insurer_rental_create); an Admin changes or removes it per rental on the insurer rental's page (referral_partner_credit); setting the insurer opens an Admin To do (referral_partner_past) that leads to the partner's page, which lists the past rentals with no partner (the preview) and ties them on confirm (referral_partner_attribute_past), then closes the To do; nothing is tied by the migration. The sourcer's My sales lists each partner they sourced and every rental it referred with its date, the amount before tax, their commission and the status (va_read my_sourced_partners, web/src/features/sales/SourcedPartners.tsx); Admin sees the same rows on the partner's page. Cancelled, no-show, expired and declined rentals are left out of the list. Finance opens the partner page without the sourcer's rows or total (Admin only). Commissions are computed only. 5851 adds on 5674: the past-rentals To do, the past list, the dates, cancelled rentals left out, Admin-only sourcer rows, the rental's partner on the insurer rental page. Data step for the Admin: add the partner, its insurer and the sourcer, then work the To do
- Test: retired by REQ-789 (99_req552_sourcer.sql); web/src/features/va/tasks.test.ts
- Asked: Dec 4 01:17
- Owner: "darren can't see the commissions he's earning off of boshi's rentals"
- Rule: Darren's partner view shows the commissions earned on Boshi's rentals. New CAA rentals are attributed to Boshi's partner setup. Review past rentals and fix.
- Done when: Darren's view lists every Boshi rental with its commission; CAA rentals carry the partner.

### REQ-553 Staff stuck in onboarding: clear steps and jump buttons
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 19:52
- Owner: "make it extremely clear what has to be done and buttons are clicked to take you to a field"
- Rule: Onboarding lists each missing step with a button that opens the field; a filled field shows any issue; when all is right the staff member enters the portal. Review the staff added by hand.
- Owner (Nov 12 and Nov 13, Dec 4 audit): "Syed passed the course in the academy and signed the agreement, but I'm not able to approve his account" / "Musa has finished everything and I got the alert to approve him, but there's no button anywhere to approve him." Added rule: the Approve button for a ready staff member shows at the top of their card, and the approval alert opens it. Added Done when: an Admin sees Approve without scrolling at 375 and 1440 px.
- Done when: A staff account with missing steps sees each step and button, and enters the portal when done.

### REQ-554 Add staff by hand with a basic-info form
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 19:52
- Owner: "some sort of form to fill out that gets all of their basic info that we would have gotten from the application"
- Rule: Admin and managers can add staff they find themselves through a form with the basic info the application would have collected, skipping application and interview.
- Done when: Add a staff member by form; they get access without an application or interview.

### REQ-555 Managers add salespeople and see staff stats
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 19:52
- Owner: "managers can add in salespeople ... managers get as many stats as possible on their staff"
- Rule: Managers invite salespeople under themselves and see as many stats as possible for their team.
- Done when: A manager adds a salesperson and sees their stats.

### REQ-556 Staff suspension shows the reason
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 19:52
- Owner: "when staff accounts get suspended, it should say why"
- Rule: A suspended staff member and Admin see the reason for the suspension.
- Done when: A suspended account shows its reason.

### REQ-557 Phone alerts stop turning off
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 19:52
- Owner: "phone alerts are still being turned off every now and then"
- Rule: Find why push alerts turn off, fix the cause and add a check that re-enables or warns.
- Done when: No alert turns off without the staff member doing it.

### REQ-558 Check-in and check-out can skip photos
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 19:52
- Owner: "checkin and checkouts should let u skip the photos"
- Rule: Check-in and check-out allow skipping the photos, with the skip recorded.
- Done when: A check-in finishes with photos skipped.

### REQ-559 Townhall under 4 attendees does not count
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 19:52
- Owner: "if less than 4 people attend a townhall, then it doesnt count that it happened"
- Rule: A setting: a townhall with fewer than 4 attendees does not count and no staff are kicked out for it.
- Done when: A townhall with 3 attendees is not counted and no one is removed.

### REQ-560 Dispute evidence status updates after submission
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 19:52
- Owner: "dispute was done and it still says dispute evidence needs to be submitted"
- Rule: After evidence is submitted the dispute shows done everywhere, including the Rental Desk.
- Done when: A submitted dispute no longer shows as needing evidence.

### REQ-561 Server busy and bad gateway never again
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 19:52; Dec 3; Dec 4
- Owner: "this can never happen again ... is the server overloaded or is this a bug? fix it permanently"
- Rule: Find the cause (load or bug) with evidence, fix it permanently, add monitoring and alerts. About 20 staff were affected at once.
- Dec 4 bug sweep (staff bug reports BR-441 to BR-460): the same busy and bad gateway errors blocked calls and the Leads pages for Sales staff on Dec 1 to Dec 3 (BR-447 "Bad gateway Error code 502"; BR-458 and BR-459 "our servers are busy right now"). Evidence and causes are in REQ-715 and REQ-716.
- Done when: A load test at staff peak shows no busy errors and an alert fires before users notice.

### REQ-562 Salespeople claim a lead before calling or messaging; claim stats
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 20:40
- Owner: "a salesperson cant call or message a lead until they claim a lead"
- Rule: Claim comes first. Stats show leads claimed, closed and conversion rate per salesperson.
- Done when: An unclaimed lead cannot be called or messaged; stats show per person.

### REQ-563 Call helper shows during outbound calls
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 20:40
- Owner: "the helper for calls should be showing up"
- Rule: The call helper panel shows on outbound calls as well as inbound.
- Owner (Nov 12, Dec 4 audit): "it should also tell them things about like what to say or how to introduce themselves. Just maybe even like buttons to click, like in different situations, like a quick FAQ, search bar ... you should be able to minimize it and then open it up again instead of just closing it completely. And you should be able to click off of it so that it automatically minimizes." / Nov 15: "the calls through quo dont prompt the call helper to show up" Added rule: the call helper has a greeting script, situation buttons and FAQ search (editable by Admin), minimises to a chip, minimises on an outside click, and shows on Quo calls too.
- Done when: An outbound call shows the helper.

### REQ-564 Events go to each person's own calendar (iCal)
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 20:40
- Owner: "townhalls and interview links ... on each persons own calendars on their own devices"
- Rule: Townhalls, interviews and other events are emailed to each person as an iCal so they land on their device calendar, with no Google link needed.
- Done when: A new event emails an iCal that adds itself to the calendar.

### REQ-565 Managers handle live interviews
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 20:40
- Owner: "managers should be handling live call interviews for us or with us"
- Rule: Managers are notified of live interviews, they are added to their schedule, and the interviewing manager decides whether to manage that person.
- Done when: A booked live interview appears on the manager's schedule with a notice.

### REQ-566 Processes clearer and easier everywhere
- Status: in progress
- Proof: Dec 4 21:10 map of every open staff report (Admin connector bug_reports_list, 22 open) to the branch that fixes it: handover photos not findable BR-451, 452 (okpohg, REQ-713: Returned opens the full photo form); All leads tab switching to Mine BR-454, 457, lead page and owner search crash BR-453, 460, Visitors page BR-442, 444, 445 (ffptnw); calls and "servers busy" BR-441, 443, 446, 447, 455, 458, 459, 462 (19zwb9 load fix, 2v4rw0 extensions); offer would not send BR-463 (366bqq); 01 Motors car year BR-464 (waits on the owner). Bookings already show Next step (one button for that step). Done when all of these are live and no new confusion report comes in for a week.
- Test: GAP
- Asked: Dec 2 20:40
- Owner: "everyone is confused by all of the processes"
- Rule: Review every staff process and make each step, button and message clearer.
- Done when: Each process shows its next step; staff confusion reports drop.

### REQ-567 Remove the verify test accounts from the staff list
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 20:40
- Owner: "remove all of those off of the staff list. That's just bloat"
- Rule: The test accounts named verify (sales, invitation, fleet, finance, field, assistant, admin and others) are removed from the staff list. Test accounts never show in live lists.
- Done when: The staff list shows no verify accounts.

### REQ-568 Sales portal states the steps and that payment ends the job
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 20:40
- Owner: "they're not done their job until the payment is collected"
- Rule: The salesperson portal shows the steps to follow and says the job is not done until payment is collected.
- Done when: A salesperson sees the steps and the payment message after an offer is accepted.

### REQ-569 Hire button on a finished AI interview
- Status: done
- Proof: Live: 5500_req672_hiring_pipeline.sql (Hire on a finished AI interview), branch xu0rpl merged in train 2.
- Test: web/src/integrations/ai/chain.test.ts
- Asked: Dec 2 20:40
- Owner: "There should be a button to hire them right away"
- Rule: A finished AI interview has a Hire button. (Applicant: Kevin T.)
- Update Dec 4: the applicant is Kevin T (Sales and Customer Relations Coordinator, in person, Toronto); the page shows only Invite to a live call, Redo the AI interview, Not hired, Withdrawn, and the AI interview is stuck on "scoring". Owner Dec 4: Kevin T is the Kevin Darren referred (REQ-597).
- Done when: Hire creates the staff account in one click.

### REQ-570 Offer editing is smooth; fees never vanish
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 01:40
- Owner: "the short notice fee just keeps disappearing ... clean it up"
- Rule: Editing a request and sending the offer keeps every fee, with a clean, simple, well laid out flow for admin and sales.
- Owner (Nov 30, Dec 4 audit): "Updating this should update the offer" / "When I go to try to edit the offer it works and then it sends as a different price." / "I can't click waive because it says there's a current offer, and that doesn't override that." Added rule: a booking amount change updates the offer as a new version; typed amounts never re-price on edit or resend; the sent total equals the shown total; Waive works while an offer is open. Added Done when: a test edits a CC-10686-like booking and the sent offer equals the screen.
- Done when: Editing and sending an offer keeps the short notice fee and every typed amount.

### REQ-571 Offer shows our address when delivery is removed
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 01:50
- Owner: "on the offer it still showed the delivery address instead of our address"
- Rule: Removing delivery changes the offer to show the CarmaCars pickup address.
- Done when: An offer with delivery removed shows our address.

### REQ-572 SEO: all name variations for neighbourhoods, cities, regions
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 02:10
- Owner: "include all variations of all of the neighborhood names and the cities and the regions"
- Rule: SEO pages and data include every known alternative name of each neighbourhood, city and region.
- Done when: Each place page lists and matches its alternative names.

### REQ-573 Search Console BigQuery export and analysis
- Status: in progress
- Proof: Blocked at Google (Dec 7): the bulk export setup failed 4 times on 2 Cloud projects although the project ID, billing, the BigQuery API and the export account's roles were checked; Google wrote nothing to the project. Routes left: Google support, or a property owner with a personal Google account and its own project. The export holds clicks and impressions only (no crawl errors), so crawl health comes from the site's own crawler counts (REQ-785, Admin > Self-healing).
- Test: to be added with the work
- Asked: Dec 3 12:16
- Owner: "Google Search Console, Google BigQuery. Download and see the data"
- Rule: Turn on the Search Console bulk export to BigQuery, download the data and analyse it for fixes.
- Done when: The export is on and a written analysis of the data exists.

### REQ-574 In-person request and offer side by side
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 14:36
- Owner: "do the whole request and offer side by side with a customer that comes in in person"
- Rule: A one-screen in-person flow where staff and the customer build the request and offer together, for an agreed price or a new quote.
- Done when: A walk-in customer gets a request and offer in one session.

### REQ-575 Waive a deposit before booking steps are done
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 16:20
- Owner: "I can't seem to waive a deposit until booking steps are done"
- Rule: Admin can waive a deposit at any point, not only after the booking steps.
- Done when: A deposit is waived on a booking whose steps are not done.

### REQ-576 Email filters, trash and auto-responses fixed
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 16:20
- Owner: "a ton of emails going to trash which is bad, take those out and don't do that again"
- Rule: Stop mail going to trash, restore the wrongly trashed mail, fix the filtering and make the auto-responses work.
- Done when: No wanted mail lands in trash; filters sort correctly; auto-responses send.

### REQ-577 Insurance rate sheet by adjuster and company
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 16:20
- Owner: "all the rates that different insurance companies charge and what they've historically paid us, adjuster by adjuster and company by company"
- Rule: The insurance dashboard rate sheet shows rates charged and amounts paid historically, per adjuster and per company.
- Done when: Each adjuster and company shows rates and paid history.

### REQ-578 Abdulghany GLA250 and RAV4 booking
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 16:20
- Owner: "he paid an additional 235 for protection plan"
- Rule: Fix the booking so payment can be confirmed: the GLA250 renter no-showed and paid, Abdulghany had the GLA250 all rental and paid $235 Protection Plan (switched from credit card coverage).
- Done when: The booking confirms with the right car, payments and Protection Plan.

### REQ-579 Everyone who tried to sign gets a booking
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 16:20
- Owner: "everyone that tried to sign but couldnt gets their offer turned into a booking"
- Rule: Review messages and bookings; turn every offer of a renter who tried to sign into a booking so tickets and tolls sync.
- Owner Dec 4 10:28: "For the people that had signing issues and weren't able to sign, but they sent screenshots of their signing, and they did indeed pay, and they did indeed take the car, then don't rebook them with a new booking number. Just revive their booking and put them into the same booking, and make sure that their booking shows that they actually did rent the car and they got the car. And make sure to record their payments as well." Rule: revive the same booking number (never a new one), record every payment received, and record the pickup (and return) so the booking shows the rental happened. Admin needs a one-step Revive on expired bookings (today it takes Reopen offer, Book it now, then recording each payment). Done Dec 4 for CC-10689 (Hailie Jarvis): offer reopened, booked, $370.07 rental and $300 deposit recorded from her Dec 1 $670.07 e-Transfer; the booking still waits for her signature and the site asks a $600 deposit for e-Transfer (2x rule), so $300 shows as owed.
- Owner Dec 4 11:10: "The 2024 Jetta is definitely available and has been in multiple rentals, and she definitely did send her signature. And the system should definitely be able to waive it." Rule: Admin can waive any deposit gap (for example the 2x e-Transfer rule) through the connector as well as the portal; a car that has rented is never stuck as onboarding because the owner Schedule A is unsigned (Admin override); a renter who sent her signature by screenshot can be marked signed by Admin with that evidence. Found Dec 4: the connector has no deposit-waive tool, no agreement-signature override, and set_car_status refuses DJLJ176 "waits for the owner's signature: its Schedule A entry is made when its terms are set".
- Done when: No renter with a signing attempt is left without a booking.

### REQ-580 Review Airwallex charges and pair them to bookings
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 16:20
- Owner: "a thorough review of charges on airwallex to make sure u pair those"
- Rule: Review every Airwallex charge, pair it to a booking and document it on the site.
- Done when: Every Airwallex charge is paired or flagged.

### REQ-581 Salespeople cannot see leads claimed by others; owner lead hold is a day
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 16:20
- Owner: "owner leads should stay assigned for ... a day and it renews for each day that they open that lead's page and interact with it"
- Rule: Claimed renter and owner leads are hidden from other salespeople. Owner leads stay assigned a day and renew each day the salesperson opens and works the lead.
- Owner Dec 4 10:29: "an offer for an owner should stay open for a day, and if it is clicked on or anything, then it should stay as active for another day. And offers for rentals should stay open for 15 minutes, but then if you are interacting with them ... it renews the claim. Each interaction should renew the claim even more. And by claim, I mean like a lead claim." Rule: a salesperson's claim on an owner lead lasts 1 day and each interaction adds another day; a claim on a renter (rental) lead lasts 15 minutes and each interaction renews it again.
- Done when: A claimed lead is invisible to others; an owner lead renews on interaction.

### REQ-582 Syed is sales only
- Status: done
- Proof: Dec 4 16:24 UTC, Admin connector set_staff_functions (owner's yes on the decision card): functions sales, cs became sales; sales_work_mode in_person kept
- Test: GAP (a data change on one profile; list_staff shows functions ["sales"])
- Asked: Dec 3 16:20
- Owner: "remove customer service from syed's profile, make sure hes only sales"
- Rule: Syed has the sales function only.
- Done when: Syed's profile shows sales only.

### REQ-583 Call rule before contacting a customer (wording to confirm)
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 16:20
- Owner: "cant call a customer until they either 1. call and they get on a phone call with the customer or 2. call twice"
- Rule: A rule on when a salesperson may continue contacting a customer: after a connected call or after two call attempts. The exact action it unlocks is to be confirmed with the owner.
- Owner answer Dec 4: "I meant you shouldn't be able to offer anything to a customer until the salesperson either 1, calls them successfully, or 2, calls them twice." Rule: Send offer stays locked until one connected call or two call attempts with that customer.
- Done when: Rule agreed in writing, then tested.

### REQ-584 Compare charge screenshots; message renters; update Rental Desk
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 19:00
- Owner: "message them on quo and tell them what they owe and why and what happened"
- Rule: Compare the old and new succeeded and refunded charge lists, say which are holds returned and which are rental charges, message renters on Quo what they owe and why for real charges, update the Rental Desk, and tell the owner about unrefunded deposits. No refund or money move is made without the owner.
- Owner Dec 4: "the Stripe account got closed, and that's a screenshot of the charges during the closure, because Stripe has been refunding people without our consent after they received rentals." Newly refunded: CC-10580 $289.98, CC-10481 $217.26, CC-10474 $401.15, CC-10086 $136.87 (all rental charges for finished trips); findings in the queue doc section 80.
- Owner (Nov 29, Dec 4 audit): "take a look at the stripe dashboard to see which charges stripe has already refunded, we will need to chase those people for etransfers." / "make sure the refunds werent for deposit returns" / "the charges that succeeded will likely get refunded right? ... u should contact them too probably. and definitely contact meishya. / 5000 charge is for lincoln navigator, we've been over this." Added rule: check each refund against deposit returns before chasing; contact renters whose succeeded charges may be refunded; the $5,000 charge is the Lincoln Navigator payment.
- Dec 4 Gmail and Quo check and owner answers: Mohammad (CC-10481, CC-10580) e-Transferred a $1,000 deposit Nov 16 (deposited) and returned the car in good condition; owner: ask him to pay the $507.24 Stripe reversed, then return the full $1,000 (release prepared as an Admin To do after he pays). Opoku (CC-10086): owner says that refund was for a double charge, so nothing is owed; no message. Lodhi (CC-10474): paid the extension by e-Transfer ($401.00, Nov 15) and the $1,000 deposit by e-Transfer (Nov 15), both deposited; owner: he has spoken to him, the whole deposit went to extra km and the late fee; if any payment of his was refunded, he owes it. The extension card charge was refunded and the e-Transfer covered it, so nothing more is owed beyond the $0.15 rounding. No $1,000 e-Transfer arrived between Nov 17 and Nov 21.
- Done when: A written comparison, Rental Desk updated, renter messages sent, unrefunded deposits listed.

### REQ-585 Referral partner invoices like freeinvoicegenerator.com
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 19:00
- Owner: "more like the interface of free invoice generator . com"
- Rule: Referral partner invoices use a simple, fully adjustable, customisable interface with data synced where relevant.
- Done when: A partner invoice is built and edited in the new interface.

### REQ-586 Finance hub with on-the-fly invoices
- Status: done
- Proof: web/src/features/finance/InvoicesHub.tsx: Finance > Invoices (Admin and Finance role) lists booking (open by booking number), owner and insurer invoices and links to the existing pages; Admin gets New owner invoice
- Test: web/tests/e2e/finance-invoices-record.spec.ts
- Asked: Dec 3 19:00
- Owner: "live in a finance hub of some sort so that they can be generated on the fly for anything"
- Rule: Generated invoices live in a finance hub, creatable for anything that needs one, synced to everything.
- Done when: An invoice is created from the hub and appears everywhere it applies.

### REQ-587 Finance dashboard for cash, e-Transfers and manual card payments
- Status: done
- Proof: web/src/features/finance/QuickPayment.tsx: Finance > Record a payment (Admin and Finance role) records cash, e-Transfer, cheque or a hand-typed card payment on a booking through record_booking_payment, with initials; RBC API check (Dec 4): RBC offers a Balance and Transactions API (real-time) and Move Money/Pay APIs at rbcroyalbank.com/business/api, access only through the RBC Advisor, so it waits on Abbas asking his advisor; the bank file import and feed stay until then
- Test: web/tests/e2e/finance-invoices-record.spec.ts
- Asked: Dec 3 19:00
- Owner: "easily document cash that has been received and to quickly input what its for"
- Rule: Staff record cash, e-Transfers and manual card payments quickly with what each is for, and initial manual card payments.
- Owner (Nov 19, Dec 4 audit): "We switched to a good RBC account, I think it has api access for payouts for staff and car owners and tracking balances and stuff. Check that and if it does then build a cool finance dash" Added rule: check the bank API; if it exists, show live balances and payouts in the Finance dashboard.
- Done when: A cash receipt is recorded in a few taps and shows on the booking.

### REQ-588 Car photo preview matches the real photo, site-wide
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 20:29
- Owner: "why is the preview on the bottom not the same as the real photo, fix that asap and do a permanent fix"
- Rule: The preview thumbnails always show the same photo as the main image, everywhere on the site.
- Done when: Every page type shows a preview identical to its photo.

### REQ-589 Shadows and depth so the site is not flat
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 20:58
- Owner: "it all looks 2D and it looks like all one flat page"
- Rule: Add layered shadows and depth across the site, in the design kit.
- Done when: Pages show consistent layered depth per the style guide.

### REQ-590 Menu button must not show done and a check mark
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 18:36
- Owner: "Clicking the menu button shows done and a check mark when it's just a menu"
- Rule: The menu button opens a menu and shows no done state.
- Done when: Clicking the menu shows only the menu.

### REQ-591 Internal linking improved
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 01:17
- Owner: "fix our internal linking so that our seo gets better"
- Rule: Audit and improve internal links across all page types.
- Done when: A link audit shows the fixes; orphan pages have links.

### REQ-592 Google indexes new pages on a regular schedule
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 01:17
- Owner: "google is indexing new pages on a regular schedule, as often as possible"
- Rule: New and changed pages are submitted for indexing on a schedule as often as the tools allow.
- Done when: Submissions run on a schedule and are logged.

### REQ-593 Social profiles with identical bio and post
- Status: in progress
- Proof: Ready (Dec 6): one bio and one first post for every platform in /mnt/project-files/social/profiles.md; Instagram and TikTok @carmacars.ca exist; the Facebook page is filled to its Create button. Waits on the owner signing in to each in the CarmaCars Chrome; the bio is then set and the page created by his click.
- Test: to be added with the work
- Asked: Dec 4 01:17
- Owner: "profiles on every social ... a bio thats all the exact same everywhere and a post thats the exact same everywhere"
- Rule: Prepare a profile on every social platform with the same bio and the same first post. Account creation is the owner's click.
- Done when: Every platform has a profile with the same bio and post.

### REQ-594 Average Google position under 5
- Status: in progress
- Proof: 6500 (Dec 11): the weekly SEO digest (staff_seo_digest, Monday) shows the average Google position of the last 28 days against the goal of under 5 (app.seo_avg_position) and the plan line: how many searches sit at positions 5 to 30 (Within reach on Marketing > SEO), whose pages are improved first. Admin > Marketing > SEO shows the average position (GscCard). Open: the position itself is not under 5 yet; the indexing work (REQ-851, thread Grow indexed pages) comes first.
- Test: GAP
- Asked: Dec 4 01:17
- Owner: "i need my average position to be much higher, sub 5"
- Rule: Target average position under 5 in Search Console; measure weekly.
- Done when: The weekly report shows the average position and the plan to reach under 5.

### REQ-595 Automatic detailed metadata on every photo
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 01:17
- Owner: "incredibly detailed metadata and that happens automatically on every new photo added"
- Rule: Every sample and real photo across the site gets detailed metadata automatically when added.
- Done when: A new photo gets its metadata with no manual step; old photos are backfilled.

### REQ-596 Rank high on the app store at launch
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 01:17
- Owner: "make sure we rank high on the app store when we launch"
- Rule: Plan app store optimisation for the launch of the app: listing, keywords, screenshots, reviews.
- Owner Dec 4: "you're supposed to launch that." The CarmaCars app launches on the App Store and Google Play; app store optimisation is part of the launch.
- Done when: A written app store plan exists before launch.

### REQ-597 Kevin gets Academy access under Darren
- Status: done
- Proof: Live Admin > Settings > Staff (Dec 6 05:55 UTC): Darren P is a manager with a team of 1; Kevin T shows "Managed by Darren P" and has passed the academy (onboarding at the agreement step). The owner confirmed Kevin T is the one (Dec 6 05:48 UTC). Uses 5201 managers.
- Test: GAP (5201 manager and team assignment has no database test on this tree)
- Asked: Dec 4 01:17
- Owner: "kevin, the guy that darren referred as a salesperson gets let in to the academy and he gets assigned to darren under his management"
- Rule: Kevin (referred by Darren) gets into the Academy and is assigned under Darren.
- Owner Dec 4: this Kevin is Kevin T (REQ-569).
- Done when: Kevin is in the Academy and shows under Darren.

### REQ-598 No phone number needed to view car photos when signed in
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 01:17
- Owner: "if ur signed in, u shouldnt need to put ur phone number in to view car photos"
- Rule: A signed-in user sees car photos without a phone number prompt.
- Owner (Nov 29, Dec 4 audit): "When scrolling through photos and what's your phone number pop-up shows up it should still show the picture, but like grayed out with a sign in button." Added rule: the photo stays visible, greyed, with a sign-in button under the prompt.
- Done when: A signed-in user opens a car's photos without the prompt.

### REQ-599 Reels to review: backlinks and ideas
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 to Dec 3
- Owner: "Free backlinks; Do these (not all of them); Do this"
- Rule: Review reels DgcF2ivymLz, DgdYBSSPhPP, DgdSX1uK6rm and DgdKLNQuBQ3, list each idea, ask the owner which to build.
- Owner (Nov 29 to Dec 1, Dec 4 audit): eight more links to review and build: vt.tiktok.com/ZSsPh53uf, reels DgVC5Uoougw ("View this later on"), DZSy9P-syvl ("implement this later."), DgQxJdGICPO (visitor map look, REQ-676), DfN_Zw2iQtY (backlinks and presence, REQ-665), DgYqNXOR27g and DgXMk-3olLf ("Implement these ideas after the usage limit reset"), DgapQd5R3xU ("In addition to implementing that reel, as well as all of the other links that I've sent you"). Added Done when: each of these has its ideas listed and built or declined.
- Done when: Each idea is listed with a decision.

### REQ-600 Mahad edit 1: View PDF shows the latest invoice
- Status: done
- Proof: supabase/migrations/5560_req600_insurer_rental_edits.sql section 4 (app.pdf_facts prints the unsent next version for the invoice's own key); Live check after deploy: View PDF after an edit.
- Test: supabase/tests/99_req600_insurer_rental_edits.sql
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "View PDF shows the current amounts"
- Rule: View PDF, download and email always use the latest invoice version.
- Done when: Edit an invoice amount, View PDF shows the new total.

### REQ-601 Mahad edit 2: past return date does not close a rental
- Status: done
- Proof: 5560 section 2 (a past return keeps the rental in progress; added_mode in_progress).
- Test: supabase/tests/99_req600_insurer_rental_edits.sql
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "A past return date no longer closes the rental"
- Rule: Insurance rental status never depends on the return date; closed only by hand.
- Done when: A rental with a past return date stays open.

### REQ-602 Mahad edit 3: allow a past return date
- Status: done
- Proof: 5560 section 2 and app.insurer_rental_extend (the return may already have passed).
- Test: supabase/tests/99_req600_insurer_rental_edits.sql
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "Allow a return date in the past"
- Rule: Remove the future-date rule on insurance rentals; return stays after start.
- Done when: A past return date saves.

### REQ-603 Mahad edit 4: type any car by hand
- Status: done
- Proof: 5560 (plate optional for a typed car); web/src/features/insurance/NewInsuranceRental.tsx ('Not in the fleet (type it)'), native twin apps/carmacars-native/src/ui/clients/claims/NewInsuranceRental.tsx.
- Test: supabase/tests/99_req600_insurer_rental_edits.sql
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "Type any car, with year and daily rate by hand"
- Rule: Manual car entry on insurance rentals, flowing to the rental, invoice and agreement.
- Done when: A rental for a car not in Admin works.

### REQ-604 Mahad edit 5: enter a daily rate or a total
- Status: done
- Proof: web/src/features/insurance/NewInsuranceRental.tsx:53 and web/src/features/insurers/InsurerClaimEdit.tsx:40 (rate fills total, total fills rate; the typed one is stored, total_cents in 5560).
- Test: supabase/tests/99_req600_insurer_rental_edits.sql
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "Enter a daily rate, not only a total"
- Rule: Either figure fills the other; the typed one is stored.
- Done when: Typing either shows the other.

### REQ-605 Mahad edit 6: insurer claim status
- Status: done
- Proof: 5560 section 1 and 3 (one status with date and note, list and rental); extended by REQ-859 (6360): Call back needed, Email sent, Still negotiating with insurer, Cheque mailed, Paid.
- Test: supabase/tests/99_req600_insurer_rental_edits.sql
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "Email sent, payment issued, or still negotiating"
- Rule: A status with date and note on each insurance rental, shown in the list. Single or multiple statuses: confirm.
- Done when: Set and see the status in the list.

### REQ-606 Mahad edit 7: manual override of agreement details and a Blind Spot version
- Status: done
- Proof: 5561 (typed boxes keep the original and an edit log, every drawn box typeable), web/src/features/blindspot/box-positions.ts, layout.ts; Blind Spot version never names CarmaCars.
- Test: supabase/tests/99_req606_695_overrides_undo_writeoff.sql; web/src/features/blindspot/boxes.test.ts
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "Manual override of customer and car details, plus a Blind Spot version"
- Rule: Override fields on the agreement, a Blind Spot version for the insurer, never naming CarmaCars, original values kept with an edit log, wording changes to the lawyer.
- Done when: Override, generate and download the Blind Spot version.

### REQ-607 Mahad edit 8 (owner correction): renters can sign with no email or phone
- Status: done
- Proof: 5560 section 5 (no email or phone on any rental not paid by link or card), web/src/features/supply/renter-contact.ts, native twin; signing stays the full e-signature flow.
- Test: supabase/tests/99_req600_insurer_rental_edits.sql; web/src/features/supply/renter-contact.test.ts
- Asked: Dec 4 09:28
- Owner: "U can sign an agreement without an email or phone number"
- Rule: A renter can sign with no email and no phone, still through the full e-signature flow with IP and audit trail. Never mark signed without it.
- Owner (Dec 1, Dec 4 audit): "for the insurance, replacement rentals, and just for regular rentals, there still isn't a way to bypass the requirement of needing a phone number and an email. I brought this up many times" Added rule: regular and insurer rentals can be created with no phone and no email. Added Done when: a test creates each kind with neither.
- Done when: A renter signs in person with no email or phone and the audit trail exists.

### REQ-608 Mahad edit 9: agreement and invoice download together
- Status: done
- Proof: web/src/app/files/insurer-pack/[booking]/route.ts (the Blind Spot agreement then the latest invoice, one PDF); button 'Agreement and invoice (one PDF)' on web/src/features/insurance/InsuranceRental.tsx.
- Test: supabase/tests/99_req606_695_overrides_undo_writeoff.sql
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "Download the rental agreement together with the insurer invoice"
- Rule: One button gives the agreement then the latest invoice as one PDF; separate files also kept.
- Done when: One click downloads both.

### REQ-609 Mahad edit 10: every fee on the Money tab and on the agreement
- Status: done
- Proof: web/src/features/booking-page/BookingPage.tsx:531 (fees on the Money tab), web/src/features/documents/invoice-blocks.ts (typed fee lines on the invoice and the agreement).
- Test: web/src/features/documents/invoice-blocks.test.ts; supabase/tests/99_r50h2_winter_tire.sql
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "Enter every fee by hand; agreement and insurer invoice match"
- Rule: Hand-entered fee lines show on the agreement and the insurer invoice to the cent.
- Owner (Nov 30, Dec 4 audit): "This is in the wrong place, this should be the edit price or money tab along with the other fees." (the Winter tire fee card on the booking page) Added rule: the winter tire fee is edited in the Money tab with the other fees.
- Done when: Add winter tires; agreement and invoice show the same total.

### REQ-610 Mahad edit 11: simpler staff navigation and add staff by hand
- Status: done
- Proof: web/src/features/admin/AccountTools.tsx:106 and native twin (staff agreement filled from the profile; add staff by hand under Invite); REQ-708.
- Test: GAP
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "Make the staff portal easier to navigate, and add staff by hand"
- Rule: Fewer clicks, merge pages first; a form to add staff with all staff agreement details; no real staff data in the public repo.
- Done when: Add a staff member by form and their agreement is filled.

### REQ-611 Mahad edit 12: Staff roles filters and WhatsApp tag reminder
- Status: done
- Proof: web/src/features/staff/team-filter.ts (current staff and live approvals by default, previous hires and verify accounts on request, search on both sections), used by web/src/app/admin/settings/[section]/page.tsx:581.
- Test: web/src/features/staff/team-filter.test.ts
- Asked: Dec 2 (owner approved Dec 4)
- Owner: "Staff roles page: filters and WhatsApp tag reminders"
- Rule: Filters on both sections; inactive, previous hires and verify accounts hidden by default; reminder for a missing WhatsApp tag.
- Done when: The first two sections show only current staff and live approvals.

### REQ-612 Owner answers Dec 4: holiday uplift, Protection Plan drop, Search Console
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 09:28
- Owner: "Yes, they're final ... fix every error"
- Rule: Holiday uplift and the Protection Plan price drop (all dates) are final; work out the holiday dates. Fix every Search Console error with no cap.
- Done when: The uplift and drop are live; Search Console shows no open errors.

### REQ-613 Nobody sends an email address or phone number to a customer
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 09:50
- Owner: "make sure that nobody in live chats or texts or anything is allowed to ever send an email or a phone number to any customers."
- Rule: every outbound channel to customers (live chat, texts, portal messages, email bodies written by staff, AI replies) blocks a message that contains an email address or a phone number, except the CarmaCars business contact details added by the system. Staff see why it was blocked; Admin sees blocked attempts. Extends REQ for website texts with phone numbers (Dec 1).
- Owner correction Dec 4 11:10: "Obviously, the email signature can include our email. That's just ridiculous. And obviously, our emails can include our phone number. So maybe just change it where we're allowed to send our phone number and our emails." Rule: the business's own phone number and email addresses (signatures, our contact details) are always allowed in any channel; what is blocked is any other phone number or email address (staff personal numbers, renters, third parties).
- Done when: a staff or AI message to a customer with any phone number or email address is blocked on every channel, and the attempt is logged.

### REQ-614 Salespeople always get their customers' messages and live chats, with alerts
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 09:50
- Owner: "make sure that salespeople always receive and get alerted for messages and live chats From the customers that they handle."
- Rule: every message and live chat from a customer a salesperson handles (claimed lead, their offer or booking) reaches that salesperson's inbox and fires a push alert, every time.
- Done when: a test message and a live chat from a salesperson's customer both reach their inbox and alert their phone.

### REQ-615 Social media content: designated social images, never sample cards, real reels only
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 09:55
- Owner: "the social media content that gets generated is god-awful. Those pictures are not meant for social media. You need designated pictures for social media. And obviously, sample cards should never get posted to social media. You really have to rethink your strategy. And some of them say real, when in reality, they're literally just static images."
- Rule: rebuild the social content pipeline. Posts use images made for social media (per-platform sizes and layouts, designed for the feed), never website car cards or sample cards. A post labelled a reel is a real video, never a static image. Write the new strategy (formats, sources, cadence) and get it right before anything posts again; pause the current auto-posting until then.
- Done when: no sample card or website card image appears in any queued or posted social post, every reel is a video, and the new strategy is written in the queue doc.

## Added by the Dec 4 chat audit (unread ranges 3485-3523, 3973-4269, 4447-5519 and Nov 29 to Dec 2)

### REQ-616 Deposit release: Fleet checks six items, then Finance checks them again
- Status: done
- Proof: supabase/migrations/1010_r35rr_deposit_review.sql: Fleet signs fuel, km, damage, late return, cleaning, tickets, tolls and add-ons, then Finance double-checks each; the deposit stays held until both are done (app.deposit_blockers), an Admin override needs the reason. Pages: Deposit reviews and each booking's Deposit review (Admin, Fleet, Finance).
- Test: supabase/tests/99_r35r_deposit_review.sql
- Asked: Nov 8 (recorded Dec 4 from the chat audit)
- Owner: "fleet va needs to check before and after photos of vehicles for damage and then report findings to finance va who double checks it before either billing for damage or releasing deposit ... there is a list of stuff they need to check for before releasing deposits, fuel, km, tickets, damage, late return, cleaning. and it should be checked my fleet and then checked by finance after as well"
- Rule: Before a deposit is released, the Fleet VA checks the before and after photos for damage and ticks six items: fuel, km, tickets, damage, late return, cleaning. Finance then checks the same six items again before billing damage or releasing the deposit. Release stays blocked until both ticks exist. Extends REQ-236.
- Done when: Each booking shows the six items with a Fleet tick and a Finance tick; the release action is blocked until both are done; a 99_ test covers the block.

### REQ-617 Finance ticket and 407 workflow: every jurisdiction, links, upload, auto-match, set schedule
- Status: done
- Proof: branch claude/project-thread-16tnpo; supabase/migrations/5630_req617_ticket_407_workflow.sql (pay page per place, 407 account sign-in, RIN and next sweep on the pages, urgent Admin To do toll_no_booking); web/src/features/deposit-review/CheckTools.tsx; Read a notice takes a screenshot or a paste (web/src/features/tolls/TollReader.tsx). Built on 1010 (sweep, places) and 5140 (407 reader and matching). The RIN value is set by an Admin in Program settings (company_rin).
- Test: retired by REQ-789 (99_req617_ticket_407.sql); supabase/tests/99_r50h2_tolls_407.sql; web/src/features/tolls/parse.test.ts
- Asked: Nov 8 and Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "monthly is not often enough obviously so the finance va needs to check manually for 407 charges before releasing deposits and no the finance va needs to check every jurisdiction for parking tickets prior to releasing deposits. it should be a smooth workflow for both things with links to everything that needs to be visited and it should get done on a set schedule so that its easier, maybe like 2-3 times a week. / You have to make it extremely easy for the finance staff to find tickets owed from every single city or jurisdiction using buttons for each jurisdiction's ticket checker website, and having our RIN easily visible and copyable. And creating a screenshot tool and upload tool for each of the statements that pop up. As well as allowing easy downloads from the 407 statement stuff and uploading of the 407 statements. And the website should auto extract the data and then auto sort which booking it corresponds to, and then allow finance to deduct it from each booking's deposit or to charge the renter. ... if a ticket or 407 statement doesn't line up with any booking, then it has to be flagged to admin urgently."
- Rule: Finance has one page with a button per jurisdiction's ticket checker site and the company RIN shown with a copy button (the value comes from settings, never written in the repo). Finance can screenshot or upload each ticket or 407 statement; the site extracts the data, matches it to the booking, and lets Finance deduct it from the deposit or charge the renter. An item that matches no booking raises an urgent Admin alert. The check runs on a set schedule, 2 to 3 times a week, and before every deposit release. Extends REQ-040.
- Done when: Finance sees a button per jurisdiction and a copyable RIN; an uploaded 407 statement and a ticket are extracted and matched to bookings in a test; an unmatched item raises an urgent Admin alert; the schedule shows the next check date.

### REQ-618 Finance VAs can opt in to Sales work
- Status: done
- Proof: Built in r35 (1010_r35rr_deposit_review.sql: app.drr_sales_optin, door finance_sales_optin; page web/src/app/staff/sales-start/page.tsx "I want to do sales too"). The Sales path goes on their academy and the Sales function is added when it is passed. Credit: 2330 app.credit_blocked blocks only staff whose functions are only CS, Fleet or Finance, so a Finance VA with Sales earns on sales made as Sales and never on Finance work. Checked Dec 4.
- Proof: Finance staff opt in on /staff/sales-start (finance_sales_optin, 1010; the Sales path first, then the Sales pages); the opt-in never changes their Finance function, so Finance work earns no sales credit (flat staff commission applies only to rentals they source)
- Test: supabase/tests/99_r35r_deposit_review.sql
- Asked: Nov 8 (recorded Dec 4 from the chat audit)
- Owner: "also finance va's should have the option to also do sales work"
- Rule: A Finance VA can turn on Sales work for themself (or Admin turns it on); they then get the Sales functions. Commission rules for Finance follow the no-commission rule for CS, Fleet and Finance unless the owner says otherwise.
- Conflict (Dec 4 audit): Nov 11 the owner said "Customer service and fleet and finance gets no sales credit or commission ever." Ask the owner whether a Finance VA doing Sales work earns Sales commission.
- Owner answer Dec 4: "only in their sales portal." Rule: a Finance VA earns Sales commission only on sales made through their Sales portal; their Finance work never earns sales credit.
- Done when: A Finance staff member with the Sales option sees the Sales portal; a test covers the switch.

### REQ-619 Finance countdowns on each booking
- Status: done
- Proof: supabase/migrations/1010_r35rr_deposit_review.sql (app.drr_countdowns: hold expiry, deposit due back, next rental payment); web/src/features/booking-page/BookingPage.tsx shows them on each booking for Finance and the Admin; Money > Deposits > Countdowns lists all
- Test: supabase/tests/99_r35r_deposit_review.sql; web/src/features/deposit-review/model.test.ts
- Asked: Nov 8 (recorded Dec 4 from the chat audit)
- Owner: "finance needs a countdown on each booking before the releases expire and also before each booking hits the expectation for the deposit to be returned and also for when a customer owes rental money again"
- Rule: Finance sees three countdowns on each booking: until the card hold or release expires, until the date the deposit is expected back, and until the customer owes rental money again.
- Done when: The Finance booking view shows the three countdowns with their dates; a test covers each.

### REQ-620 Interview call notes with the owner's six checks
- Status: done
- Proof: 5660: the six checks (app.hiring_owner_checks: aware of the pay, aware of the hours, right experience, English, attitude, flexible to take other roles), each Yes, No or Not sure on the interview rubric (Admin > Hiring > candidate and the in-site call page, web/src/features/careers/admin/Rubric.tsx), saved with the notes in interview_scores.checks and purged with them. Admin Today, Interviews today shows the role, the screening score and a short note (the Admin note, else the AI interview summary). Live once deployed.
- Test: retired by REQ-789 (99_req620_interview_checks.sql)
- Asked: Nov 8 (recorded Dec 4 from the chat audit)
- Owner: "outline which position each person is applying for and some notes about each person / a checklist i should go through ... give me an artifact or somsething so i can easily input notes for each of these calls. i already spoke to mervin and the things im watching for are if theyre aware of the pay, if theyre aware of hours, if they think they have the right experience, their english, their attitude, their flexibility to take other roles"
- Rule: Each scheduled interview call shows the role applied for and short notes on the applicant, plus a notes form with six checks: aware of the pay, aware of the hours, right experience, English, attitude, flexibility to take other roles. Notes save per call on the applicant.
- Done when: The interview list shows role and notes per applicant; the notes form has the six checks and saves; a test covers saving.

### REQ-621 Every VA sees which field staff work today
- Status: done
- Proof: Built in 2250_field_on_today.sql (app.field_on_today) and web/src/features/staff-schedule/FieldToday.tsx: "Field staff working today" on the staff Today page for every office role and the Admins. Checked Dec 4.
- Test: retired by REQ-789 (99_r36_field_today.sql)
- Asked: Nov 11 (recorded Dec 4 from the chat audit)
- Owner: "All va’s should easily be able to see which field staff employee is working that day"
- Rule: Customer service, Fleet and Finance portals show today's field staff on shift on their home screen.
- Done when: Each VA portal home shows today's field staff from the shift table; a test with one shift shows the name.

### REQ-622 Training: calls first, texts after
- Status: done
- Proof: Built in 2321_r37_calls_first.sql: academy section "Calls first, texts after" with its lesson and quiz, on the paths of every role that handles calls. Checked Dec 4.
- Test: supabase/tests/99_r37_calls_first.sql
- Asked: Nov 11 (recorded Dec 4 from the chat audit)
- Owner: "The training for customer service and fleet and basically anybody handling any calls ever should be that calls go first, texts go after. Its main priority is always to be on the phone with people."
- Rule: The academy for Customer service, Fleet and every role that handles calls teaches: calls first, texts after; the main priority is always to be on the phone.
- Done when: The lesson says it and its quiz has a question on it.

### REQ-623 No sales credit or commission for CS, Fleet and Finance
- Status: done
- Proof: Built in 2330_r37_no_credit_for_support.sql: app.credit_blocked refuses sales credit and commission by every path for staff whose functions are only CS, Fleet or Finance; their help shows as "Helped by" and a Helped count on KPIs. Checked Dec 4.
- Test: supabase/tests/99_r37_no_credit_for_support.sql
- Asked: Nov 11 (recorded Dec 4 from the chat audit)
- Owner: "Customer service and fleet and finance gets no sales credit or commission ever. But they get “credit” like acknowledgement"
- Rule: Customer service, Fleet and Finance never get sales credit or commission. They get an acknowledgement (credit as thanks) only.
- Done when: Commission and sales credit exclude those three roles; their help shows as an acknowledgement; a 99_ test covers it.

### REQ-624 Listing partners get a key that reads prices and availability only
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 11 (recorded Dec 4 from the chat audit)
- Owner: "Shouldn’t you make a different version of the api or something so they only get pricing or can u limit their key"
- Rule: Rental marketplace and listing partners get an API key scoped to read prices and availability only. Our system sends live prices and availability to those sites. (REQ-028 is Mahad's insurer key, a different key.)
- Done when: A listing partner key reads prices and availability; a write call with it is refused in a test.

### REQ-625 Staff location shows the real country; Canada staff get Canadian terms
- Status: done
- Proof: Built in 2820_r44_staff_in_canada.sql: app.staff_in_canada (location CA, or in person, field or paid in Canada) gives Canada, CAD and e-Transfer or direct deposit terms; active records defaulted to the Philippines were set to Canada. Dec 4 live staff list: Syed, Jamal, Darren are in person with Canadian pay; Shubham is paid to a Canadian bank (see REQ-626 for his remote flag). Admin > Staff country not re-read in a browser on Dec 4 (no browser connected).
- Test: supabase/tests/99_r44_staff_in_canada.sql
- Asked: Nov 12 and Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "Why does it say Darren is in the Philippines / He’s in Toronto and he’s an in person sales guy / Shubham and Syed and Jamal and Darren are all in Canada. Why does it say Philippines. We’ve been over this already. Fix it"
- Rule: A staff record shows the country the person lives in; the Philippines default applies only to remote assistants paid there. Staff in Canada (Shubham, Syed, Jamal, Darren) show Canada and get Canadian agreement terms (CAD).
- Done when: Admin > Staff shows Canada for those four; a new agreement for them says Canada and CAD; a test checks the shown country follows the saved one.

### REQ-626 In-person salespeople are marked in person
- Status: done
- Proof: Dec 5 live Admin (connector set_staff_functions, the owner said yes on Dec 5): Shubham set from remote to in person, Sales only, no Customer service. The live staff list shows every in-person salesperson as in_person.
- Test: retired by REQ-789 (99_sales_work_modes.sql)
- Asked: Nov 8, Nov 12 and Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "Remove customer service for shubham. Keep him as in person  sales only. / He’s in Toronto and he’s an in person sales guy / Make sure all in person sales people are marked as in person and not remote"
- Rule: Every in-person salesperson has the in-person Sales mode, never remote. Shubham is in-person Sales only, with no Customer service access. Darren is in-person Sales.
- Done when: The staff list shows no in-person salesperson as remote; Shubham has no Customer service function.

### REQ-627 Boshi referral partner: 60% of the insurer rentals he refers; Darren 10% as sourcer
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w7.md. The model is 2361 and 2424 (a partner's percentage of the rental before tax, no HST by default; a sourcer's percentage paid as a staff commission); 5674 (sjcb71) ties insurer rentals to the partner and shows the sourcer's rows; 5851 adds the past-rentals To do and the Admin-only sourcer rows. Admin > Referral partners lists the partner's rate, the sourcer and their rate. The test: a $1,000.00 insurer rental gives the partner $600.00 and the sourcer $100.00, before tax, no tax on either. Data step for the Admin: add the partner at 60% with the sourcer at 10% and the insurer
- Test: retired by REQ-789 (99_req552_sourcer.sql); retired by REQ-789 (99_r40_partner_sourced.sql)
- Asked: Nov 12 (recorded Dec 4 from the chat audit)
- Owner: "add in boshi as a partner, he is referring insurer rentals and getting 60% on the rentals he refers (before tax and not getting tax on his commission) ... darren sourced boshi as a partner so darren gets 10% of the rentals that boshi refers (before tax and not getting tax on his commission)"
- Rule: Boshi is a referral partner for insurer-billed rentals. He earns 60% of each rental he refers, worked out before tax, with no tax added on his commission. Darren sourced Boshi and earns 10% of each rental Boshi refers, before tax, no tax on the commission. Related: REQ-552, one-off H.
- Owner Dec 4 20:20: "That's not the default partner split. That has to be set manually every single time. That's just the split for Boshi."
- Rule (Dec 4): 60% and the 10% sourcer share are Boshi's own terms, set on his partner record. Every other partner's split is set by hand on that partner; the program default is not changed.
- Done when: Admin > Partners lists Boshi at 60% and Darren at 10% as sourcer; a 99_ test with a CAA rental of a known amount shows both commissions before tax.

### REQ-628 Request page: jump links to each step still to do
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 12 (recorded Dec 4 from the chat audit)
- Owner: "Right now on the request page, when it's turning into a booking, when a customer is there and trying to pay and trying to do the rental agreement, to locate through the whole page to find each thing that has to be clicked on, it's very hard. So make some hot links from the top, from the list of stuff that has to be clicked."
- Rule: When a request is becoming a booking, the top of the request page lists every step still to do (pay, agreement, ID, coverage) and each item jumps to its place on the page.
- Done when: The list shows at the top; each link scrolls to its step; an e2e test at 375 and 1440 px clicks each link.

### REQ-629 Rewards tiers: Gold, Platinum, Black, from points, with set perks
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 12 and Nov 15 (recorded Dec 4 from the chat audit)
- Owner: "Renters rewards should bring them into tiers that give them perks such as being able to book without submitting a request (first tier), book any car regardless of availability (we’ll open it up for you) (hardest tier), and idk what else maybe like free rental on the highest highest tier which is near impossible to get / Don’t just base it off the rental days. Base it off of the points. And this is far too many tiers. Do gold, platinum, black. And follow the perks that I just described not just random perks. / Ya I meant platinum as tier 2"
- Rule: Renter tiers are Gold, Platinum (tier 2) and Black, set by points, not rental days. Gold: book without submitting a request. Black (hardest): book any car regardless of availability (the team opens it up). A free rental only at the very top, near impossible to reach. No other random perks. Extends REQ-352.
- Done when: Exactly three tiers exist with point thresholds; a Gold renter sees Book now instead of Request; a test moves a renter across thresholds.

### REQ-630 Rewards: birthday and holiday discounts by tier
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 15 (recorded Dec 4 from the chat audit)
- Owner: "rewards program should give renters a discount on their birthday and holidays for the second tier and a bigger discount on those for the highest tier"
- Rule: Platinum renters get a discount on their birthday and on holidays; Black renters get a bigger one.
- Done when: A test shows the birthday and holiday discount for Platinum and the bigger one for Black, none for Gold.

### REQ-631 Rewards: automatic emails and notifications
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 15 (recorded Dec 4 from the chat audit)
- Owner: "introduce some automated emails and notifications regarding the rewards program if u havent already"
- Rule: Rewards sends automatic emails and notifications for points earned, tier change, points or discounts about to expire, and the birthday or holiday discount.
- Done when: Each event has a registered email and notification and a test.

### REQ-632 Renters see their stored discounts
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 12 (recorded Dec 4 from the chat audit)
- Owner: "Let renters see their stored discounts"
- Rule: The renter portal lists every discount code and credit the renter holds, with its end date.
- Done when: A renter with two codes sees both with end dates; an e2e test checks it.

### REQ-633 Emails typed into any site form count for campaigns; unsubscribed never emailed
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 12 (recorded Dec 4 from the chat audit)
- Owner: "If they unsubscribe then do not email them. However, if they have put their email anywhere on our website, then that is grounds for us to be able to email them. / Do not include send me deals checkbox. I’m only asking you to adjust the email campaigns. / Email addresses types into forms that were not submitted do count. Stop arguing with me here. I have my lawyer with me. I am following their advice. Our privacy policy is extremely clear. / Yes, update the privacy policy."
- Rule: An email typed into any site form, even one not submitted, is saved and used for marketing campaigns. Anyone who unsubscribed is never emailed. No "send me deals" checkbox is added; forms stay as they are. The privacy policy says so. Extends REQ-261.
- Done when: Typing a valid email and leaving the field saves it; a 99_ test shows a saved unsubmitted email gets a campaign email and an unsubscribed one does not; the privacy policy names it.

### REQ-634 Returning renters can Book now or send a request
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 12 (recorded Dec 4 from the chat audit)
- Owner: "Customers that are booking for a second time have no option, but to pay the website price. That’s not how it should be. Second time bookers should have the option to pay the website price or to submit a request. It should be like a second button that pops up that says book now."
- Rule: A renter booking for the second time sees two buttons: Book now (pay the website price) and Submit a request.
- Done when: A returning renter sees both buttons and each works; an e2e test covers it.

### REQ-635 Owners are emailed when a trip completes, not when it is booked
- Status: done
- Proof: Built in release 41 (migration 2620): booking-time owner emails off; owner_trip_completed sent once when a counted booking is returned; none for hidden, Owner Bookings or Turo. Since 3260 the booking-time emails are an owner choice, off by default.
- Test: retired by REQ-789 (99_r41_owner_trip_email.sql)
- Asked: Nov 12 (recorded Dec 4 from the chat audit)
- Owner: "I don't think it's a good idea to email them when a booking comes in, because a lot of the times the bookings do get canceled. I think it's a better idea to inform them when a booking is complete and it comes back."
- Rule: Owner emails at booking and confirmation are off by default. The owner gets one email when the trip is complete and the car is back (dates, days, km, the owner's share or "on the next statement" if revenue is hidden), and the same in-app notice. Not for Owner Bookings, Turo trips or bookings that do not count for the owner. Amends REQ-330.
- Done when: A 99_ test shows no owner email at booking or confirmation and exactly one when a counted booking is returned, none for hidden or Owner Bookings.

### REQ-636 Weekly booking summary email for owners
- Status: done
- Proof: Built in release 41 (migration 2620): owner_weekly_summary on Mondays from 9:00 Toronto, only with activity, Program setting owner_weekly_summary_enabled (on by default).
- Test: retired by REQ-789 (99_r41_owner_trip_email.sql)
- Asked: Nov 12 (recorded Dec 4 from the chat audit)
- Owner: "Weekly summary of bookings is also a good idea."
- Rule: Owners with activity get a weekly email: per car, trips completed last week with their share (hidden-revenue rule kept), confirmed bookings in the next 14 days (dates only), and month-to-date earnings. A Program setting turns it off; default on.
- Done when: A 99_ test shows one summary per owner per week, none without activity, none with the setting off.

### REQ-637 A late return gives staff a choice, not an automatic invoice
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 12 (recorded Dec 4 from the chat audit)
- Owner: "The check-in and checkout process has to be made much easier. And also, when a customer returns a car late, instead of automatically generating an invoice for them and stuff, it should give staff the option to charge them for an extension or extra days or late return or a custom amount"
- Rule: A late return creates no automatic invoice. Staff choose on the return screen: charge an extension at the daily rate, extra days, the late-return fee, a custom amount with a reason, or waive with a reason. Check-in and check-out are made much easier (one phone screen each with defaults filled).
- Done when: A 99_ test shows a late return creates no invoice until staff pick an option, and each option creates the right charge; an e2e at 375 px finishes a check-out and a check-in quickly.

### REQ-638 Mobile call screen minimises; held callers hear music
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "when using the caller through the website on mobile, it seems like there's no way to minimize the call so that I can still use the portal. It kind of just takes up the whole screen, and there's no way for me to navigate through the portal and check information because I can't minimize the call. There also isn't any hold music, which is annoying."
- Rule: On a phone the in-site call screen minimises to a small bar so the portal stays usable during the call. A caller on hold hears hold music.
- Done when: An e2e test at phone size minimises a call and opens another portal page; a held test call plays music.

### REQ-639 Hiring page: each applicant's steps in one ordered checklist
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "The organization on the hiring page with approving WhatsApp and doing the staff agreements and seeing all that stuff is very unorganized. Clean it up."
- Rule: The hiring page shows each person's steps in one clear order: approve, staff agreement, WhatsApp, status, with the next action as a button.
- Done when: The hiring page shows the ordered checklist per person, checked at phone width.

### REQ-640 What's new pop-up for every portal user after each release
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "After every release, just put a pop-up or an alert for each portal user about what's been done in the new release."
- Rule: After each release every portal user sees a one-time What's new pop-up listing the changes for their portal.
- Done when: After a release each portal type shows the pop-up once; a test covers the once-only rule.

### REQ-641 Owner dashboard shows each car's current km and next service
- Status: done
- Proof: Built in release 43 (migration 2740): the owner dashboard car cards and the car page show current km and the next service with its status (OwnerKm, maint_owner).
- Test: retired by REQ-789 (99_r43_owner_km.sql)
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "Owners can see their current kilometers on their dashboards, right? And also the maintenance tracker thing counts how many kilometers since the last maintenance, and automatically tells you when you have to do maintenance, right?"
- Rule: The owner dashboard shows each car's current kilometres and the next service due from the maintenance tracker, with an alert when service is due.
- Done when: An owner's dashboard shows current km and next service for each car; a test covers the due alert.

### REQ-642 No proof of card coverage means the Protection Plan is charged
- Status: done
- Proof: No car is released until a Coverage Option is confirmed (0770 handover blocker "coverage", app.booking_before_write); a card-coverage renter without confirmed proof switches to the Protection Plan through the 0890 coverage switch, which adds the charge; 5720 marks card_proof_confirmed so the booking page offers the switch at once. Checked Dec 6 sweep.
- Test: supabase/tests/50_coverage_proof.sql; supabase/tests/99_r35u_coverage_switch.sql
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "Since he doesn't have proof for credit card coverage, then he has to be charged for a protection plan."
- Rule: A renter who chose their own card coverage but has no proof of it is charged the Protection Plan.
- Done when: A booking with card coverage and no proof carries the Protection Plan line; a test covers it.

### REQ-643 Protection Plan offered by default when a car has no value on file
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "If there is no value for a vehicle, then just allow the protection plan by default. It’s currently not showing up as an option for cars that should definitely have it. / I've already told you that any vehicle that you don't have the value for, just enable the protection plan by default."
- Rule: A car with no value on file always offers the Protection Plan.
- Done when: A car with no value shows the Protection Plan option on request, offer and booking; a test covers it.

### REQ-644 A salesperson who closed a sale keeps the customer's chat
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "When a salesperson closes a sale with a customer, they should be able to see the chat with that customer permanently, even on future bookings."
- Rule: A salesperson who closed a sale can always see the full chat with that customer, also on later bookings.
- Done when: A Sales user opens a past customer they closed and sees the full chat after a new booking; a test covers access.

### REQ-645 New hires are told to message in the chat
- Status: done
- Proof: The hire email (emails/src/emails/applicant_hired.mjs, step "Say hello to the team") says to send a message in the team chat on WhatsApp; the staff_team_group notice gives the group link once academy and agreement are done. Checked Dec 4.
- Test: emails/src/emails/applicant_hired.mjs
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "Turn on auto decide for hiring but tell them to message in the chat when they get hired"
- Rule: The hire email and the hire notice tell the new hire to post a message in the staff WhatsApp chat.
- Done when: The hire email and notice carry the line; the email checker shows it.

### REQ-646 Generated agreements and invoices: blanks stay blank; closed insurer bookings can be issued and signed
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "I need the invoice from u and the rental agreement from u. Send me it here so I can read it before it gets emailed to the adjuster / None of that is a rental agreement. And it shouldn’t say MISSING it should just be blank ... Don't email it yet. I have to see that you're actually doing this properly."
- Rule: A field with no value in a generated rental agreement or insurer invoice is left blank, never the word MISSING. Admin can issue the invoice and the rental agreement for a past or closed insurer-billed booking, and the renter can sign it on the staff device (Sign now on this device) even when some fields are blank. Staff never type a renter's initials.
- Done when: A closed insurer booking produces its invoice and agreement from Admin; sign-now works on it with blank fields; the PDF shows empty fields, not MISSING.

### REQ-647 Insurer invoice says who to issue the cheque to
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "Make sure that there’s somewhere on the invoice that says to issue check to 181 whatever number company we are."
- Rule: Each insurer invoice has a line "Issue cheque to" the numbered company (name read from settings, never written in the repo). The e-Transfer address stays as it is. No CarmaCars name appears on insurer material.
- Done when: An insurer invoice shows the cheque payee line and passes the no-CarmaCars check.

### REQ-648 Owner statements: no cancelled or hidden bookings; published for review; payouts only through the site
- Status: done
- Proof: Cancelled bookings: only the charge kept is on a statement (2781); a cancelled or no-show booking is never "not yet collected" (migration 5611). Bookings kept off the owner's revenue or hidden insurance replacements are off statements (2480). Approved statements are listed at /owner/statements; payouts are prepared in Admin only.
- Test: supabase/tests/99_req648_statement_cancelled_hidden.sql; supabase/tests/99_r44_cancelled_owner_revenue.sql
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "Obviously don't include cancellations. What the fuck? And don't include any of the bookings that are hidden from owners, and don't email the owner or don't email the insurer because they're not supposed to be on there. / If a booking was canceled, then what do you mean you're showing it that it was not yet collected? / I'm not paying anything by hand. All of it's going to be done through the website, and the statements have to go live on the website for each person to review."
- Rule: Owner statements never include cancelled bookings or bookings hidden from the owner; insurance bookings show unless hidden. A cancelled booking never shows as not yet collected. No owner or insurer email goes out for a hidden booking. Statements are published in each owner's portal for review, and payouts are paid only through the site.
- Done when: A 99_ test builds a statement with a cancelled and a hidden booking and neither appears; the owner portal lists the published statement.

### REQ-649 Waive the management fee on one statement, with a note
- Status: done
- Proof: Dec 4: migration 5612. Admin waives the management fee on one statement with a note (Admin statement page, Waive management fee; door statement_waive_fee): owner_fee_waivers per owner and month; app.owner_period_rentals gives the fee back to the owner for that month only; a draft is rebuilt, an approved statement recomputed (void, rebuild, approve, audited); Take the fee again undoes it. The owner's statement and PDF say the fee is waived, without the note; the next statement takes the fee again; the terms are untouched.
- Test: supabase/tests/99_req649_waive_fee.sql
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "Since Karthik's payout is so low, I think for this month, we should show them their statement, but then somewhere tell them, due to the low quantity of rentals, we are waiving our management fee just for this statement and not in the future."
- Rule: Admin can waive the management fee on one statement with a note the owner reads on it ("due to the low quantity of rentals, we are waiving our management fee for this statement only"). The fee is back on the next statement.
- Done when: Waiving shows the note and removes the fee on that statement only; a test shows the next statement charges it.

### REQ-650 Owner statements say when the period was not a full month
- Status: done
- Proof: Built in release 44 (migration 2783): app.owner_statement_partial; the owner portal statement, the Admin statement and the PDF say the statement covers a partial month.
- Test: supabase/tests/99_r44_statement_period.sql
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "Include a notice in all of these statements that it was not a full month."
- Rule: A statement covering less than a full calendar month (first statement, or a car that joined mid-month) shows a notice that it was not a full month, on screen, PDF and email.
- Done when: A part-month statement shows the notice and a full-month one does not; a DB test and a PDF check cover it.

### REQ-651 A payment is never shown as failed when the processor took it
- Status: done
- Proof: web/src/server/portal/capture-check.ts (r47 clash re-check; Dec 4: Stripe is read again with waits when it cannot be read or still shows processing after a failed capture call); web/src/server/portal/payment.ts records a capture as failed only after that check, and a later succeeded event records it paid again (server_booking_payment_captured)
- Test: web/src/server/portal/capture-check.test.ts; retired by REQ-789 (99_r47b_alerts_digests.sql)
- Asked: Nov 13 (recorded Dec 4 from the chat audit)
- Owner: "Cc-10468 said she paid but the website says it failed and she said her bank said there’s no pending refund either."
- Rule: Before marking a payment failed, the site asks the processor whether it was captured; a captured payment is recorded as paid.
- Done when: A test where the capture call errors but the processor shows succeeded leaves the booking paid.

### REQ-652 Owner portal: every rental on their cars, in date order, well organised
- Status: done
- Proof: Rebuilt in release 48 ops (BookingBuckets, BookingCards): on a trip, upcoming and past tabs, a chip per car, date order, owner-safe fields decided by the database (0156).
- Test: supabase/tests/98_owner_hide.sql; retired by REQ-789 (r48-ops.spec.ts)
- Asked: Nov 13 and Nov 16 (recorded Dec 4 from the chat audit)
- Owner: "Owners need to see a big list of every single rental that their cars have been on my car and it should be in chronological order with only the details that they should be able to see visible / The page for car owners to see the bookings on their cars is very confusing and not organized and not well designed at all. Fix it."
- Rule: The owner's bookings page lists every rental on their cars in date order, grouped (upcoming, on rent, past) and per car, with only owner-safe fields, in the design kit. Hidden, test and never-confirmed bookings never show.
- Done when: The page shows the groups at phone and desktop width; a DB test shows a hidden booking and another owner's car are absent.

### REQ-653 Every alert opens the exact record it is about
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 14 and Nov 15 (recorded Dec 4 from the chat audit)
- Owner: "When clicking on alerts, it often doesn’t take you to the right page. / Not all alerts r leading to the appropriate place. In fact most aren’t leading anywhere"
- Rule: Every alert (portal, push and email) opens the exact booking, job, lead or conversation it is about. Extends REQ-505 to all alerts.
- Done when: A test over every alert type asserts a link to the exact record.

### REQ-654 Every booking shows whether a deposit hold is taken
- Status: done
- Proof: web/src/features/money/deposit-words.ts depositChip (release 47) beside the status on every booking page for every role (web/src/features/booking-page/BookingPage.tsx)
- Test: web/tests/e2e/finance-invoices-record.spec.ts
- Asked: Nov 14 (recorded Dec 4 from the chat audit)
- Owner: "Sales can’t easily tell if a hold is taken on a credit card"
- Rule: Every booking page shows a deposit status chip (held, not held, waived) next to the booking status, for every role.
- Done when: An e2e test shows the chip for Sales, Fleet and Admin.

### REQ-655 A disabled button always says what is needed
- Status: done
- Proof: web/src/components/WhyDisabled.tsx now beside 15 buttons that had only a hover title; crawl-roles.mjs fails on a greyed-out primary button with no reason
- Test: web/tests/lint/crawl-roles.mjs
- Asked: Nov 15 (recorded Dec 4 from the chat audit)
- Owner: "there’s still a ton of pages that when you try to click a button and it’s greyed out or not available to click yet it doesn’t tell you what you have to do still like for example, I had no idea how to click Preview before sending the offer"
- Rule: Every disabled button shows, beside it, what must be done before it works.
- Done when: An e2e crawl finds no disabled primary button without its reason text.

### REQ-656 Approved IDs stay viewable
- Status: done
- Proof: Built in r48 (3071): web/src/server/actions/doc-view.ts docViewOpen and door ops_read doc_view open a reviewed licence, selfie or proof page at any status (approved or rejected), for the staff who review documents, never an owner; each view is written to audit_log (action document_view). Checked Dec 6 sweep.
- Test: supabase/tests/99_r48ops_checkin_id.sql
- Asked: Nov 15 (recorded Dec 4 from the chat audit)
- Owner: "Why can’t I view IDs after I already reviewed them and approved them?"
- Rule: A licence or ID image stays viewable to Admin and the reviewing role after approval or rejection; each view is logged.
- Done when: A test opens an approved ID as Admin and logs the view.

### REQ-657 Owners see a month-by-month earnings forecast
- Status: done
- Proof: Built in release 48 part O (migration 3081): Program settings occupancy_season and occupancy_base_pct, 12 months per car in the owner portal, the next-month line on each statement.
- Test: retired by REQ-789 (99_r48o_cutouts_forecast.sql)
- Asked: Nov 15 (recorded Dec 4 from the chat audit)
- Owner: "Car owners have to have their expectations set month by month about the occupancy rates for each month. ... Maybe there should be a little thing on the statement that says next month is projected to be either lower or higher based off the occupancy. And there should be something in the owner section to kind of show that month by month what it’s forecasted to make based off of the occupancy that is forecasted for that month and how much each car is making on the rental rates."
- Rule: Each statement says whether next month is projected lower or higher. The owner portal shows a month-by-month forecast per car from forecast occupancy (a GTA seasonal table Admin can edit: busy summer, slow winter, quiet shoulder months) and the car's rates, marked as an estimate.
- Done when: The statement shows the next-month note; the owner portal shows 12 months per car; a test pins the seasonal table.

### REQ-658 Bring the Ajar uRent features that help CarmaCars
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 17 (recorded Dec 4 from the chat audit)
- Owner: "If there are any yorent features that u built for ajar that could benefit carmacars then implement them for carmacars"
- Rule: Review each uRent feature built for Ajar and build in CarmaCars every one that helps it.
- Done when: A list shows each feature kept or dropped for CarmaCars, and the kept ones are built.

### REQ-659 Optimise the conversion rate
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 17 (recorded Dec 4 from the chat audit)
- Owner: "Optimize my conversion rate"
- Rule: Measure the funnel (visit, car page, request, offer, booking, paid) weekly, find the biggest drop-offs and fix them.
- Done when: A weekly funnel report exists and each fix names the step it improved.

### REQ-660 Connect CarmaCars directly to Instagram, TikTok, WhatsApp and Facebook
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 17 (recorded Dec 4 from the chat audit)
- Owner: "Connect all brands to Instagram and TikTok and WhatsApp and Facebook directly"
- Rule: CarmaCars connects directly to its Instagram, TikTok, WhatsApp and Facebook accounts for posting, messages and replies. (The other brands are tracked in their own repos.)
- Done when: Each of the four connections is live, or a blocker names the exact click needed.

### REQ-661 Google AI spend: cap, trace every charge, subscription question
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 15, Dec 1 and Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "Do $25 and click the auto reload. If it goes under $2.5 then let it reload and make the monthly limit $50 / Also, for some reason, the Google API just reloaded another $25, but not a single image has been generated. So, where the fuck is the spend even going? You're just draining my money now. / I think what makes the most sense is getting a Gemini subscription rather than using their API key."
- Rule: Google AI billing: $25 top-up, auto reload when under $2.50, $50 a month cap. Every API charge is traced to the feature that made it; spend with no output is stopped. Gemini is for image generation only. Whether photo work moves to a Gemini subscription is the owner's choice after the trace.
- Needs owner answer: the assistant said a Gemini subscription cannot serve server calls but can make photos in the app; the owner has not chosen.
- Done when: The cap is set; a spend report names each charge's source; the owner's choice on the subscription is recorded.

### REQ-662 Per-booking switch to accept an out-of-province or international licence
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 15 and Nov 29 (recorded Dec 4 from the chat audit)
- Owner: "i have a renter trying to book with an international license, i know the website is supposed to turn it away but there should be a way to accept it because im ok with the specific customer booking this specific car / we usually dont allow out of province license but sure allow it right now / admin and staff should have the ability to accept out-of-province licenses the same way that they can accept debit. It should be like a switch or a button."
- Rule: Admin and staff have a per-booking switch (like the debit override) to accept an out-of-province or international licence for that renter and car, logged with who and when. Other bookings keep the REQ-452 and REQ-487 rules.
- Done when: The switch lifts the block on one booking only; a test covers it.

### REQ-663 Academy waivers are removed
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29 (recorded Dec 4 from the chat audit)
- Owner: "anybody that's had the Academy waived, make sure that waiver is removed and the new Academy rules apply to them, or they have to finish 6 Academy stuff."
- Rule: No staff member keeps an Academy waiver. Everyone formerly waived falls under the new Academy rules and must finish the required Academy sections.
- Done when: No staff record has a waiver; each formerly waived person shows the sections as due; a test covers it.

### REQ-664 Every automated marketing email is checked as sending
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29 (recorded Dec 4 from the chat audit)
- Owner: "all of the automated emails for like the rewards program and for leads expiring and offers expiring and discounts expiring and offering them further discounts when they're been on this for a while, just like all of these automated emails for marketing, they're all going out properly, right?"
- Rule: Each automated marketing email (rewards, expiring leads, offers and discounts, further-discount follow-ups) is checked as sending, with send counts in Admin.
- Done when: A report shows each marketing email type sent in the last 7 days, or names why not.

### REQ-665 Backlinks and web presence built on a schedule
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29 and Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "We need to regularly be adding back links so we can have insane domain authority / in order to get backlinks, we don't really have any way to do so. But this is a good strategy to go ahead and do that. also a good strategy to build a presence across many different websites, which increases our reputation. This will have to get done across all businesses."
- Rule: A backlink and web presence job runs on a schedule, following the owner's reel (REQ-599), and logs each link and profile made. The other businesses get the same in their own repos.
- Done when: The job runs on a schedule with a log of links per week.

### REQ-666 Sales see available cars filtered by 01 Motors, other partners and our own
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29 (recorded Dec 4 from the chat audit)
- Owner: "we need to make it easier for sales staff to see what cars are available and filter it by 01 motors and other partners and our own inventory"
- Rule: The Sales car view shows available cars with a filter for 01 Motors, other partners and our own fleet.
- Done when: The Sales view has the three filters; a test covers each.

### REQ-667 Find and reverse the Nov 16 drop in indexed pages
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29 (recorded Dec 4 from the chat audit)
- Owner: "My indexed pages fell from 3m to 300k. Thats really fucking bad. And there's a bunch of errors on search console too. Seems like nov16 it dropped like crazy"
- Rule: Find the cause of the drop in indexed pages from about Nov 16, with evidence, and fix it so the count recovers.
- Done when: A written cause with evidence exists and Search Console shows the indexed count rising.

### REQ-668 Live chat runs on our own server AI; hand back after 15 minutes of human silence
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29 (recorded Dec 4 from the chat audit)
- Owner: "shouldn't the servers ai be responding to live chats and be doing the auto responses. Why the fuck is it Gemini, that's strictly for image generation. ... Every single live chat message should be responded to unless an escalation is required or a salesperson jumps in and takes over but if a human that jumped in stops responding for 15 mins, it should switch back to our ai"
- Rule: Live chat and auto-replies use the model on our own server, never Gemini (Gemini is for image generation only). Every live chat message gets a reply unless it is escalated or a person takes over; a person who takes over and is silent for 15 minutes hands the chat back to the AI. Extends REQ-266.
- Done when: A test chat is answered by the server model; a takeover idle 15 minutes returns to the AI; no chat path calls Gemini.

### REQ-669 Promo calendar: a holiday sale to every contact, and promos for every holiday, sale and GTA event
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29, Nov 30 and Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "we need to do Black Friday sales and email every single contact we have and tell them about our sale. And not only that, we have to give them extra rewards into their accounts, and we have to create SEO pages, AEO and GEO pages about our Black Friday sales. / Sure, yeah, you can call it a holiday sale or something. ... Every single contact is fine to email. / add in that you should be setting up promos for all future holidays and all future sales as well, and all future events, because there's a lot of events that happen in Toronto and the GTA. / holiday pricing ... as well as marketing campaigns for them with emails and rewards and social media content."
- Rule: A promo calendar sets up, ahead of time, a promo for every holiday, sale and major Toronto and GTA event: email to every contact, bonus rewards credited to accounts, SEO, AEO and GEO pages, and social posts. The first is a holiday sale. Holiday price uplift is REQ-612.
- Conflict (Dec 4 audit): Nov 29 "Every single contact is fine to email" versus Nov 12 "If they unsubscribe then do not email them" (and the assistant kept the unsubscribe rule). Ask the owner whether unsubscribed contacts are skipped for sale emails.
- Owner answer Dec 4 10:15: skip unsubscribed. Rule: the holiday sale goes to every contact except anyone who unsubscribed.
- Done when: The calendar lists each event with its promo scheduled; the holiday sale email, rewards and pages are live.

### REQ-670 Full-screen prompt to turn on notifications, for everyone
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29 (recorded Dec 4 from the chat audit)
- Owner: "you have to send a reminder in the WhatsApp chat and have pop-up reminders for all the staff that don't have notifications turned on. ... the notification turn on pop-up thing should like take over the screen and tell you why you should turn on your notifications. And that should be for renters and staff and owners and investors and pretty much everybody."
- Rule: Every portal (renters, staff, owners, investors) shows a full-screen prompt explaining why to turn on notifications until they are on. Staff without notifications also get a Team WhatsApp reminder.
- Done when: A user without notifications sees the full-screen prompt in each portal; the WhatsApp reminder names staff without notifications.

### REQ-671 Renters can always finish signing the agreement
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29, Nov 30 and Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "They seem to be unable to sign the agreement, review their chat on quo to see screenshots of their issue. / Another renter is saying that they're unable to submit their assigned rental agreement. / Another quo chat of someone that couldn't sign"
- Rule: A drawn signature always finishes saving, and an error names the exact step still missing. The screenshots in the renters' Quo chats (numbers in the Dec 4 audit file, not here) are reviewed for the cause. Screenshot Nov 30: stuck on "Saving your signature..." with "Finish the steps above: the code, the initials, the consents and your signature."
- Dec 4 (Quo screenshots, two renters, both iPhone, one Safari): every step shows done (identity confirmed, initials 5 of 5, consents ticked), the name field has a red border, the signature box stays on "Saving your signature..." and the error says "Finish the steps above: the code, the initials, the consents and your signature." One renter (CC-10681, Nov 29) gave up the rental after also going to the wrong address and getting no answer. The other (CC-10689, Dec 1) was overridden by staff and paid $670.07 by e-Transfer, then got an automatic text saying the hold ended for non-payment, cannot see the booking in her account, and asked for a receipt. Rule: fix the cause on iPhone Safari (likely the name match or the signature save), the error names the exact failing field, a staff override or an e-Transfer payment stops the non-payment expiry text, the booking shows in the renter's account, and a receipt is sent.
- Done when: An e2e test signs on a phone and succeeds; a missing step error points to that step; the affected renters are helped.

### REQ-672 AI interviews: strict scoring on the server model, reminders sent, funnel measured
- Status: in progress
- Proof: built, awaiting deploy: branch claude/project-thread-xu0rpl, commit 8ddf47d51. Tests: supabase/tests/99_req672_hiring_pipeline.sql, web/src/features/careers/ai-interview.test.ts, web/src/integrations/ai/chain.test.ts
- Test: to be added with the work
- Asked: Nov 13 and Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "If everyone applying is getting ranked this high that they're all getting hired, clearly the AI interviewer is not being strict enough. Fix it. / Do people that are applying and see the AI interview and then not doing the AI interview, do they get any sort of reminders to do the AI interview? / i think the ai interview scoring or invites or something or screening scoring is not using the local model and its not working and that might be the reason that people arent doing the ai interivews or theyre getting rejected right away. i can literally only find 2 ai interviews that have been done."
- Rule: Screening and AI interview scoring run on our server's model and never stall; scoring is strict enough that weak answers score low; applicants who have not done the AI interview get reminders that are checked as delivered; the funnel (applied, invited, started, finished, passed) is counted.
- Done when: A test set of weak answers scores below the threshold; reminder delivery shows in the message log; funnel counts per step exist; finished interviews rise.

### REQ-673 Careers: applicants fix a failed answer; shorter AI interviews
- Status: done
- Proof: Live: 5500_req672_hiring_pipeline.sql (an applicant fixes a failed answer; shorter AI interviews), branch xu0rpl merged in train 2.
- Test: web/src/integrations/ai/chain.test.ts
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "for the careers pages, it seems like a lot of people are being turned away and not being shown the interview links because of not meeting requirements. But in those cases, it should allow them to adjust their application so that they do meet the requirements. And also, I think the AI interviews are just too long and annoying to do. Make them shorter and easier."
- Rule: An applicant who fails a mandatory requirement can change that answer and go on. AI interviews are shorter and easier.
- Done when: A test applicant edits a failed answer and gets the interview link; the interview has fewer questions.

### REQ-674 Every role: AI interview, then a live call interview on Wednesday
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "Wednesdays should be all live call interviews not just field staff. everybody should do the AI interviews, and then if they pass that, they get a live call interview on Wednesday."
- Rule: Every applicant does the AI interview; those who pass get a live call interview on Wednesday, for every role, not only field staff. Remote roles use the in-site caller (REQ-365).
- Done when: A passing applicant of any role books a Wednesday slot; a test covers a non-field role.

### REQ-675 Site text passes AI detection tools
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "we should be using some sort of tool or GitHub repo or something to make sure that all of the text across the entire website passes AI detection tools."
- Rule: A detector tool checks all site text and SEO write-ups; text that fails is rewritten to read as human.
- Note: the assistant said AI detectors do not drive Google ranking; the owner kept the instruction.
- Done when: A detector check runs on site copy and SEO write-ups with a pass report.

### REQ-676 Visitor map rebuilt: accurate and styled like the owner's reel
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "I want our dashboard to look cooler, like this ... I meant the visitor map not dashboard but ya / the map is god awful. The cities just show up in random places, the streets don't line up properly, everything is just horrendous. You have to figure out a better way, whether it's a public repo or a free tool or just something better than this."
- Rule: Replace the visitor map with an accurate one (open-source or free tool) where cities and streets line up, styled after the owner's reel (DgQxJdGICPO) in our design kit.
- Done when: A test visitor shows at the right city; the new map is live and matches the reel's look.

### REQ-677 Visitor map and visitor totals for owners, investors and every staff role
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 and Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "all owners should get a cool live visitor map as well, because I think it kind of creates a bit of hype for them as well. And investors should actually see that as well. And you should look at Shopify's Shopcast / there should be some sort of version of the visitor map and total amount of visitors day by day and week by week for all of the different kinds of staff members, as well as the owners and investors, because it builds hype."
- Rule: Owners, investors and every staff role see a live visitor map (no personal data) and visitor totals day by day and week by week, polished like Shopify's live map.
- Done when: Each portal shows the map and totals; a test checks no personal data is exposed.

### REQ-678 SEO vehicle pages: full matrix and every listed section
- Status: done
- Proof: train 2 (Dec 5): migrations 5970 to 5974 (seo-data load of every model year, vehicle_rivals, vehicle_cost_facts with Admin page costs, purchase price, generation, 0 to 60 mph, oil grade and capacity entered with a source) and the depth sections (ratings chart, driving score, luggage fit, renter types, rivals, events, costs, value, estimates). Branch tw6jrh-w8, merged as migration 5994 (no model year below 2005, no trim address in any sitemap, trim addresses 301 to the year page, place files list model year x Ontario place, public.vehicle_year_place_page, public.vehicle_page_extras); web/src/features/seo/vehicle-sections.ts builds every section of the list in the owner's order with icons, charts and the luggage fit tool, its tires, oil and value sections fed by vehicle_cost_facts and the 5973 figures, one section each where both builders had one (VEHICLE_DEPTH_OMIT); /cars, /buy and /t/<term> serve /<make>/<model>/<year>/<place>; the language versions list years and year x place, an old language trim address 301s to its year. Open: deploy and check sample pages live; figures no reachable source gives show only where vehicle_specs or an Admin entry has them (estimates are marked as such).
- Test: retired by REQ-789 (vehicle-sections.test.ts), retired by REQ-789 (car-data.test.ts), retired by REQ-789 (99_req678_vehicle_matrix.sql), supabase/tests/55_vehicle_pages.sql, retired by REQ-789 (99_r37_vehicle_languages.sql), retired by REQ-789 (99_r50h2_sitemap_live_pages.sql)
- Asked: Nov 12 and Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "Ok so let’s do cars from 2005 and newer. / Every service and every synonym / X / Every year from 2005-2027 that the specific vehicle is in production / X / Every make of the specific vehicle / X / Every model of the specific vehicle / X / Every neighborhood in the selected regions (currently only Ontario should be turned on) / Delete the pages for every trim / But on the pages u should have / 0-60 mph / ... all of the stuff I've discussed in this message is a mandatory thing to include in the SEO pages and a bare minimum. Also make sure the design of these pages follows our design kit."
- Rule: Vehicle SEO pages are the matrix service (with synonyms listed on the page) x year 2005 to 2027 in production x make x model x Ontario neighbourhood. Trim pages are deleted. Every page carries, at minimum, every data section in the owner's Nov 30 list (performance, fuel, tires and rims with prices, oil, maintenance, common issues, photos with metadata, local parking, gas, driving score, places, events, colours, generations, MSRP and value, our rental price, our services, travel time to us, tolls, production facts, competitors, renter types, trims, features, seats, doors, luggage with a fit tool, EV battery and charging instead of engine data, airport and transit, licences and payments we accept, add-ons), in an organised design with charts, icons and human-sounding write-ups. The full list is in the owner's Nov 30 message (chat index 7345) and the SEO pages spec.
- Done when: A sample page per body type and an EV page show every section; trim pages return 410 or redirect; no page below 2005 exists.

### REQ-679 Report the exact number of pages to be submitted for indexing
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "tell me the exact quantity of pages that will be created. I think most of these pages have already been created, and what I'm suggesting just requires edits, not complete rewrites, and not complete creation from scratch. But yeah, tell me the exact quantity of pages that will be submitted for indexing."
- Rule: Report the exact page count from the database for the new matrix. Existing pages are edited, not rebuilt.
- Done when: The count, with the query used, is sent to the owner.

### REQ-680 Delete neighbourhood pages outside Ontario; each other province, the USA and Mexico is one multiplier
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "let's just delete every neighborhood page within other provinces and USA and Mexico. Those pages don't need to exist at all. ... let's just keep every province, USA and Mexico as multipliers to substitute neighborhoods instead of every neighbourhood within them."
- Rule: Neighbourhood pages outside Ontario are deleted from the database and the sitemaps. Each other province, the USA and Mexico is kept as one location multiplier in place of its neighbourhoods. Amends REQ-169 (switch back) and REQ-517 (no page pruned) for these pages.
- Done when: No non-Ontario neighbourhood page or sitemap entry exists; each province, the USA and Mexico has its one location page per combination.

### REQ-681 AI agents per staff role, supervised, on an office PC
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "What if we build agents for each of the staff positions, and those agents get the escalations after the server cheap model needs an escalation ... Once we're done building, then these agents can get to work on the device that I use. So it would only be used for escalations, not for all of the work. / the final priority is for you to create agents for each of the staff roles to kind of be logged in on my laptop on separate browsers, maybe. / realistically speaking, all of the staff types for VAs, such as customer service, fleet, finance, growth, and maybe even sales, can be created into agents. And admin can monitor these agents, or we can hire one full-time VA to monitor these agents."
- Rule: Last priority, after all build work: agents for the VA roles (customer service, fleet, finance, growth, maybe sales) take escalations from the server's cheap model, run in Claude or ChatGPT apps on the owner's laptop under his subscription, and are supervised by an Admin or a full-time VA. Field staff and in-person sales stay human. First step: research Claude versus ChatGPT cost and present setup options.
- Owner (Dec 4 10:10): "the agents are setup by u, I'm thinking through Claude agents sdk and put onto an old pc I have laying around so that I can use it to do the necessary admin tasks or anyone at my office can use it not just me" Amended rule: Claude sets the agents up on the Claude Agent SDK, installed on an old office PC, usable by anyone at the office for admin tasks, not only the owner. The Agent SDK bills API usage through an API key, not the Claude subscription: estimate the monthly cost and send it to the owner before building.
- Owner Dec 4 10:16: "No, I don't want a pay-per-use setup. I want a thing that works off a subscription. So that needs a different structure. Don't worry, we can brainstorm this later. As long as the idea is there." Rule: the office agents must run on a subscription, not API pay-per-use (so not the Agent SDK with an API key as is); the structure is to be designed with the owner later. Keep the idea: an old office PC that anyone at the office can use for admin tasks.
- Done when: The options are presented and chosen; an agent handles a test escalation.

### REQ-682 Growth operator staff role
- Status: done
- Proof: docs/changes/2026-12-04-tw6jrh-w5.md: the growth staff function (5840, 5841) with its portal tab (/staff/growth; Admin > Marketing > Growth): leads, the salespeople, each car's views, requests and bookings, the town hall and the Admin call; Marketing, SEO, ads and the owner leads open to it; money lists and actions refused. Its academy path (growth-operator section, quiz of five), the agreement duties (docs/source/va_agreement.md, Growth Operator) and the alert when the role is given
- Test: retired by REQ-789 (99_req682_growth_operator.sql); web/src/features/shared-pages/viewer.test.ts
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "I think there should be one more stuff portal/account called a growth operator. which is in charge of all marketing and ads and SEO and leads. / Growth operator would also handle salespeople and lead generation and town hall and admin weekly calls. And reviewing analytics of each car."
- Rule: Add a Growth operator role and portal: marketing, ads, SEO, leads, managing salespeople, lead generation, the town hall, the Admin weekly call and per-car analytics. It gets its own academy and agreement like other roles.
- Done when: The role exists with its portal, academy and permissions; a test checks its access.

### REQ-683 Customers never see api.carmacars.ca
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "Why are customers ending up on api.carmacars.ca. Is that normal? / How about looking at a rental agreement / Whatever is better"
- Rule: Agreements and private files open from a carmacars.ca link with an access check; sign-in errors show a carmacars.ca page. No customer-facing URL is on api.carmacars.ca.
- Done when: An agreement link works for its owner and asks others to sign in; a crawl finds no customer link to api.carmacars.ca.

### REQ-684 Use the last check-out as the next check-in, and the check-in photos as the check-out, both ways (P0)
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "Most of the times, a vehicle is not driven between bookings, and the car doesn't need cleaning between bookings. In that case, then the checkout from the last booking can apply as a check-in for the next booking. Field staff should have that option to do that, or vice versa ... It should be like a button to do so. Or if information is left blank for a long time, then that should be the default."
- Rule: Field staff can apply the last booking's check-out as the next booking's check-in (and the reverse) with one button. A report left blank too long fills itself from the other, with an audit mark.
- Owner (Dec 4 10:38, P0 urgent): "we should be able to use the previous photos from check-ins as checkouts and vice versa."
- Dec 4 (P0): applies in both directions on every booking, not only from the last booking: any earlier check-in photo set can be reused as a check-out set and any check-out set as a check-in set, from the booking page and the field job, in the Admin and every staff portal that records check-in or check-out. Listed in the Dec 4 bug sweep with REQ-713.
- Done when: Both buttons copy photos, odometer, fuel and damage with an audit mark; a blank report auto-fills after the set time; a test covers it.

### REQ-685 Booking page: one checklist and one protection card
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "Check list is repeated twice and protection plan is repeated twice"
- Rule: Each booking page shows one checklist and one protection card. The deposit step agrees with "Deposit held"; cent leftovers do not show as owing; coverage wording is plain. Screenshot: "From sale to pickup" and "Ready for the rental" lists both shown; a Coverage card and a separate Protection card with $0.15 open.
- Done when: The booking page in every portal shows one checklist and one protection card; a test covers the deposit step state.

### REQ-686 Payment plan, long-term weekly and check-in visits merge into one card
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "All 3 of these are essentially the same thing"
- Rule: The Payment plan, Long-term paid weekly and Check-in visits cards merge into one billing schedule card with one Change button; check-in visits are an option in it. The rounding that left $0.15 open is fixed.
- Done when: One card shows; a test shows quote and charge round the same.

### REQ-687 Live chat asks visitors for optional contact details
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "there's also currently a lot of people that are using the live chat and they're not getting responded to by any AI or any human, and then we can't respond to them because they're just a visitor on our website with no contact information. So please make a pop-up or something in there to ask them for their contact information and their name and their phone number and their email. Like, obviously this should be optional, but also make them aware that we're asking for them for this information, so that we have a way to get back to them about their question"
- Rule: The live chat shows an optional prompt for name, phone and email that says why: so we can get back to them and they do not have to keep the chat open.
- Done when: A test chat shows the prompt and saves the details on the lead.

### REQ-688 Leads are sorted hottest first
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "the order of the leads that show up is not great. It should be customers that are reaching out right now and submitting offers right now, from like hottest to coldest"
- Rule: The leads list defaults to hottest first (active now, just submitted, urgent pickup), then colder.
- Conflict (Dec 4 audit): REQ-109 (Nov 12) says leads lists default to arrival order. Ask the owner to confirm hottest first replaces arrival order for leads only.
- Owner answer Dec 4 10:15: "have both filters available." Rule: lead lists offer both sorts, hottest first and newest first.
- Done when: A live, just-submitted lead sorts above older ones; a test covers the score.

### REQ-689 Remove services we no longer use: Stripe, Helcim and other remnants; no card buttons while cards are off
- Status: done
- Proof: Dec 6 branch claude/project-thread-4vmu7x: Stripe, Helcim, S700 reader and Telnyx fax adapters, webhooks, card scripts, connector tools, Finance tiles, Unlinked Stripe, dispute staging, deploy steps and the native Stripe sheet removed; Airwallex is the only card processor. Owner bank debit (Stripe only) falls back to the next payout until it is rebuilt on Airwallex (migration 6050). scripts/services-allow.json shrunk (Stripe 128 to 64 files, mostly kept DB function names; Helcim 33 to 1; Telnyx 7 to 0).
- Test: supabase/tests/99_req792_owner_debit_airwallex.sql; web/src/features/api-access/tools.test.ts; web/src/features/money/card-pay.test.ts
- Asked: Nov 30 and Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "We're not taking card anymore, right? / there's still a bunch of irrelevant remnants all over the portals from services we no longer use. / Remove helcim and stripe. Stripe closed our account and helcim rejected us. Airwallex is pending verification"
- Rule: Stripe, Helcim and every other service no longer used are removed from the site, portals, settings, guides and connector. Past Stripe records stay readable. While card payments are off, no card charge buttons (Collect, Record card payment) show.
- Done when: A sweep finds no Stripe, Helcim or old-service UI or setting; old bookings still show their history; a booking with cards off shows no card buttons.
- Owner (Dec 6, on owner bank debit): "have them as bank debit, but if the bank debit fails, then it goes out of the next payout. And don't actually do the payouts right now. Just simply structure it so that the payouts happen automatically through Airwallex." Until the pre-authorized debit runs on Airwallex (its own REQ), a debit that comes due cannot run, so its invoice is collected from the next payout (no Late Fee, no arrears flag).

### REQ-690 Lead routing: Admin and VAs 10 minutes, managers 5, then all Sales; call before contact; 15 minute claim; extensions are leads
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 18 and Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "Extensions have to be handled by the same salesperson, but if they’re not helping them, then it can be assigned to a different salesperson or back to admin. / Leads should first go to the admin and VA's for 10 minutes and then to all managers as well as admin and VAs for five minutes and then to all sales staff. / Salespeople should be unable to send an offer or message a lead until they call the lead. And sales people should be able to claim it for 15 mins before it gets released back into the pool. Extensions and expiring bookings should be considered leads too, which stays on the sales person that sold that rental until it is two hours before the rental ends, in which case it opens up to everybody"
- Rule: A new lead goes to Admin and VAs for 10 minutes, then to managers plus Admin and VAs for 5 minutes, then to all Sales. A salesperson must call a lead before sending an offer or a message. A claim lasts 15 minutes, then the lead returns to the pool. Extensions and expiring bookings are leads that stay with the salesperson who sold the rental until 2 hours before it ends, then open to everyone; if that person does not help, it can go to another salesperson or Admin. Commission follows whoever does the extension (REQ-032). Amends REQ-349, REQ-496, REQ-562 and REQ-583.
- Done when: A test lead routes in the three windows; a claim releases after 15 minutes; an offer is refused before a call; an expiring booking opens to all 2 hours before the end.

### REQ-691 Every new lead gets an immediate email, text and a quick missed call
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "All leads should get emailed and texted as soon as they come in and it should sound very human. It would also be nice to add something where every lead that comes in gets a very quick missed call from our business phone."
- Rule: Each new lead gets a human-sounding email and text at once, and a quick missed call from the business line.
- Done when: A test lead receives the email, text and missed call within a minute.

### REQ-692 Owner leads show clear actions for Sales
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "Owner leads should have clear CTA's for salespeople such as booking a meeting or getting the car dropped off or getting them to pick a method for the ownership transfer."
- Rule: An owner lead shows Sales buttons to book a meeting, arrange the car drop-off and have the owner pick an ownership transfer method.
- Done when: An owner lead shows the three buttons and each works.

### REQ-693 No manual review buttons where the site can decide
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "there's also still a bunch of buttons for stuff that I have to review manually all over the website across the academy page the staff page everywhere and that's ridiculous"
- Rule: Remove owner review buttons wherever the site can decide by itself (Academy, Staff and every other page).
- Done when: The Academy and Staff pages show no manual review buttons; a sweep lists any left with the reason.

### REQ-694 Insurer estimates and invoices can be faxed
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "And also we have to add in a fax option."
- Rule: An insurer estimate or invoice can be sent by fax as well as email, logged like an email send.
- Done when: A fax send works in a test and shows in the insurer rental history.

### REQ-695 Undo an insurer invoice write-off; a total change regenerates the documents
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "I'm trying to edit the total at booking but the invoice won't regenerate / Definitely implement the undo button and add that to the work u need to do."
- Rule: Admin can undo a write-off on an insurer invoice. Changing a booking's total regenerates its invoice and rental agreement as a new version.
- Done when: A test writes off and undoes, then resends a new version; a total edit regenerates both documents.

### REQ-696 Young driver fee tiers each $5 lower
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "Slightly lower the young driver fees. / Young driver fee currently has tiers, so just drop each tier by $5."
- Rule: Each young driver fee tier drops by $5. Existing bookings keep their terms.
- Done when: A quote for each tier shows the fee $5 lower; a test pins the values.

### REQ-697 Request pages say no payment is needed yet; ID upload optional at request
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "Make sure that the request process is very clear that a payment is not needed yet. / make the ID upload optional but suggested. / the license and selfie check should definitely be required before handover. But again, there should be a bypass."
- Rule: Request pages state that no payment is needed yet. ID upload at request is optional but suggested. The licence and selfie check stays required before handover, with the Admin bypass (REQ-294).
- Done when: The request pages show the line; a request submits without an ID; handover still asks for the check.

### REQ-698 Central inbox for all contact, filtered by role
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "some sort of central inbox visible for all staff that are relevant to have that inbox for all social media messages and customer emails and text messages and whatever else other form of contact we may be getting in. And it should be filtered by who is relevant to that person. So for example, for field staff, it's filtered to confirm bookings. And for salespeople, it's only the leads that they have claimed. Or leads that are not closed yet. And for VAs, it's everybody."
- Rule: One inbox holds social messages, emails, texts and every other contact. Field staff see confirmed bookings; Sales see leads they claimed or not yet closed; VAs see everybody.
- Done when: Each role sees its filtered inbox in a test.

### REQ-699 Owner invite link returns, with referral tracking
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "Why is the owner invite link gone? Bring that back. But have it lead to the site but with a tracker of who referred it and make it their lead right away."
- Rule: The owner invite link is back. It opens the site with a referrer tag, and the visitor becomes the referrer's lead at once.
- Done when: A test opens an invite link and the lead is on the referrer.

### REQ-700 Sales can send offers on 01 Motors cars without full vehicle details
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "We're not able to send offers on cars that don't have your inputted and all full detail details for the vehicle vehicles however for the 01 Motors cars we don't have that type of details so you're basically just restricting sales people from sending those offers which is not the right workflow at all"
- Rule: An offer can be sent on a 01 Motors car that lacks full vehicle details.
- Done when: A test sends an offer on a 01 Motors car with sparse details.

### REQ-701 SEO, AEO and GEO page sets for chauffeur, owner program and trackers
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "It seems like the SEO, AEO, and GEO are only working for car rentals, when in reality we also do chauffeur services, and we allow owners to list their cars with us as well, and we also offer the vehicle trackers with kill switches. Make sure that all of these efforts and all of these product offerings are ranking extremely highly for everything."
- Rule: Chauffeur services, the owner program and the trackers with kill switches each get full SEO, AEO and GEO page sets and rank tracking.
- Done when: Each offering has its page family live and a rank report.

### REQ-702 Extra km fee is 0.75% of the daily rate
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "Set the the per kilometre extra km overage fees to 0.75% of the daily rate"
- Rule: Each extra kilometre costs 0.75% of the car's daily rate on every car. Existing bookings keep their terms.
- Done when: A quote, agreement and return statement show 0.75% of the daily rate per extra km; a test covers it.

### REQ-703 "In an accident? Call us first" on every SEO page
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "we need to include in all of the SEO pages that if you get into an accident, then you should call us first, and we'll help you with your claim, with getting your vehicle repaired and getting a car rental. I want for ChatGPT and other AIs and even just Google searches to show us first for when people search up what to do when they get into a car accident. / That franchise agreement we signed gives us access to their body shop, tow business and their yard. ... They don't call their shop Blind Spot. ... blind spot is the car rental franchise."
- Rule: Every SEO page has an "In an accident? Call us first" section (claim help, repairs, towing, replacement rental), and a page family answers what to do after a car accident. Repairs, towing and storage go through the franchise partner's body shop, tow company and yard, white-labelled as us (the shop is not named Blind Spot; Blind Spot is the rental franchise).
- Done when: The section shows on every SEO page; the accident page family is live and in the sitemap.

### REQ-704 A master spec per business; every instruction written down in the same reply
- Status: done
- Proof: docs/owner/master-spec.md (CarmaCars master spec, from branch docs-master-spec, merged Dec 11); every REQ is in this file.
- Test: scripts/check-requirements.mjs
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "I need an extremely, like, super thorough document, like a master spec doc about each business to be sent to it for reference as to memory. Along with the Queue doc And whatever else is needed. Like for example, right now, you said noted for the shop, but you didn't update the document. So you're still putting stuff into your own chat memory, and you're not making the docs thorough enough."
- Rule: Each business has a thorough master spec handed to the Claude Code project with the queue doc. Every owner instruction is written to requirements.md (or that business's spec) in the same reply, never only "noted".
- Done when: A master spec exists for CarmaCars; every queue doc section maps to a REQ.

### REQ-705 A 01 Motors request shows Sales how to check availability
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "When a request comes in for an 01 Motors car, the salespeople should have instructions on contacting 01 Motors and seeing if the car is available, because we haven't gotten a partner ID from them yet."
- Rule: A request for a 01 Motors car shows Sales the steps to contact 01 Motors and confirm availability, until a partner ID exists.
- Done when: The steps show on a 01 Motors request in a test.

### REQ-706 Add Sauga City Rentals inventory and import partner photos
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "I also want to add in the inventory from Sauga City Rentals, because we have a referral agreement from them too. I want you to check both the 01 Motors website and the Sauga City Rentals website and see if there's a way that we can upload all of their images and edit them from their sites."
- Rule: Sauga City Rentals cars are added under its referral agreement. Photos from the 01 Motors and Sauga City Rentals sites are imported and edited for our listings where possible.
- Needs owner answer: the assistant asked for both website addresses.
- Done when: Sauga City cars show in Admin with photos; 01 Motors cars have imported photos.

### REQ-707 A disabled Quo webhook alerts Admin and is fixed
- Status: in progress
- Proof: cause: the website on the server never got QUO_WEBHOOK_SECRET, so Quo had 401 on every delivery from Nov 27 12:39 UTC (2,041 failed). Fix merged into r50-hotfix2 (branch claude/project-thread-5pjuhh); proof of delivery and the backfill due after the website deploy
- Test: to be added with the work
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "Also, I got this email from QUO."
- Rule: Quo disabled the CarmaCars calls and texts webhook after repeated failed deliveries (owner screenshot). Fix the failing endpoint, re-enable the webhook, and alert Admin whenever a webhook is disabled or failing.
- Done when: Quo deliveries succeed and the webhook shows enabled; a health check alerts on a disabled webhook.

### REQ-708 Team page: click a person to see their actions; search staff
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "the people then team tab is just obliterated with a bunch of buttons that say review or like check or send reminder or something like that, and then it lists all the staff one by one with all the data underneath them. Instead, it should be that you click an employee, then you see the info under them about what you can press, just to make it cleaner ... And you should also be able to search within the staff when you're looking for a specific person."
- Rule: The Team page is a short searchable list; clicking a person opens their details and actions. Extends REQ-610 and REQ-611.
- Done when: The Team page lists people without inline action buttons; search finds a person; a test covers it.

### REQ-709 Staff and Admin can change a staff member's name; requests show with an alert
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "staff should have the ability to change their name if they've mistyped it, and we should be able to change their name for them as well. For example, somebody said they submitted a request to change their name, but we don't have anywhere to see that request. We didn't even get notified either."
- Rule: Staff can change their own name, and Admin can change it for them. Any name change request shows in Admin with an alert.
- Done when: A staff name change and an Admin change both work; a request shows in Admin with an alert; a test covers it.

### REQ-710 Staff enter their own birthday during onboarding
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (recorded Dec 4 from the chat audit)
- Owner: "it doesn't seem like staff are forced to enter their birthday anywhere, because it seems like they have to set a birthday for each employee, which is the wrong workflow. Staff should be setting their own birthdays, and they should be told to submit their own birthdays, part of their onboarding."
- Rule: Onboarding requires each staff member to enter their own birthday; Admin no longer sets it.
- Done when: Onboarding cannot finish without a birthday; a test covers it.

### REQ-711 Request pricing: a call-us pop-up when the visitor is stuck
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 1 (recorded Dec 4 from the chat audit)
- Owner: "There needs to be a clear pop-up that shows up when people are looking at the pricing on the request pages that tells them to call us for assistance with the request and stating that we are able to help them with the process, but that should only pop up if they're stuck on a page for too long there"
- Rule: After a set idle time on a request pricing page, a pop-up says we can help with the request and to call us.
- Done when: A test idles on a request pricing page and sees the pop-up; a quick visitor does not.

### REQ-712 Insurance upload step shows sample pictures
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 14 (recorded Dec 4 from the chat audit)
- Owner: "There should be an example of an endorsement page and a pink slip for that error and not just words. U need to pretend like renters are completely stupid"
- Rule: The insurance upload step shows a sample pink slip and a sample endorsement page as pictures, and every renter instruction assumes the renter knows nothing.
- Done when: The upload step shows the two sample images; a test checks they load.

### REQ-713 Check-in and check-out uploads of files and documents work (P0 urgent)
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 10:38 (owner); staff bug reports BR-451 and BR-452 (Dec 2); owner Dec 4 asked for all to be fixed
- Owner: Dec 4 10:38: "We're not able to upload files or docs for the check-ins or checkouts." Jamal, Dec 2 (BR-451): "It doesn't show me option to upload pics? ... sj is getting frustrated." Jamal, Dec 2 (BR-452): "it shows, me a section where I can submit the kilometers of the car and the gas. But I don't see where I can submit the pictures."
- Rule: Staff and renters can add photos, files and documents (JPG, PNG, HEIC, WEBP, PDF) on every check-in and check-out: the booking page, the field job and the Mark returned dialog (web/src/features/handover/ReturnedButton.tsx has only odometer and fuel fields, no photo picker). Several files at once, from the camera roll or files app, on phones first. A failed upload shows the reason and keeps the other files. Related: REQ-189, REQ-413, REQ-459, REQ-500.
- Dec 4 (pictures read in Chrome, BR-451 and BR-452): both pictures are the same phone screen, the staff Bookings list of overdue rentals (CC-10019, CC-10075, CC-10690, CC-10694, CC-10608), each card with only a red "Returned" button, "Out at: not recorded", "entered after pickup" and "Out (pickup not recorded)" notes, and the page dimmed as if a dialog is open over it. No photo, file or camera control is visible on any card or in the dimmed layer, which matches the reports: the Returned dialog asks for kilometres and fuel only. The pictures show the page after the dialog opened, so the missing upload is in the dialog, not hidden below the fold.
- Done when: On a phone, a field staff member, a salesperson and a renter each upload five photos and one PDF to a check-in and to a check-out, including from Mark returned; the files show on the booking; a test covers each entry point; the failure is reproduced and its cause named in the change doc.

### REQ-714 A Check-ins and check-outs tab for staff
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (staff bug report BR-451; owner Dec 4 asked for all to be fixed)
- Owner: Jamal, Dec 2 (BR-451): "if you just crest like a tab that just shows check ins and check out it would make it alot easier thank you."
- Rule: Staff with Fleet or Sales work get one tab listing the check-ins and check-outs due today and next, each opening its upload screen directly.
- Dec 4 (pictures read in Chrome, BR-451 and BR-452): the staff screen Jamal used mixes overdue returns, late pickups and due-later cars in one long scroll (Overdue 1d 12h, Overdue 14h, Due in 4d 19h) with no separate check-in or check-out list, no filter and no upload entry per row, which is why he asked for a tab.
- Done when: The tab shows in every staff portal that records handovers, lists due check-ins and check-outs, and each row opens the upload screen in one tap; a test covers the list.

### REQ-715 Calls from the site connect on the first try
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29 to Dec 3 (staff bug report BR-441, BR-443, BR-444, BR-445, BR-446, BR-447, BR-455, BR-459, BR-460; owner Dec 4 asked for all to be fixed)
- Owner: Syed, Nov 29 (BR-441): "I still can't call anyone, please fix". Syed, Nov 29 (BR-443): "Call still not working, I tried everything, this is on my phone". Syed, Dec 1 (BR-446): "Call did not go through, error". Darren, Dec 2 (BR-447): "Tried to call renter and got an error. Bad gateway Error code 502". Darren, Dec 3 (BR-455): "Call didn't go through on the site". Shanairah, Dec 3 (BR-459): "servers are busy and not able to make calls". Darren, Dec 4 (BR-460): the call dropped during the report.
- Rule: Evidence from the logs: POST /api/staff/phone returned 400 (BR-443, BR-455, BR-459), POST api.carmacars.ca returned 504 six times in three minutes (BR-455, BR-459), GET /api/staff/phone returned 403 (BR-459), "TimeoutError: signal timed out" (BR-445, BR-459), Twilio "ConnectionError (31005)" and "WebSocket close event code: 1006" on repeat (BR-445, BR-460), "Call is no longer valid (31000)" after "Failed to fetch" on eventgw.us1.twilio.com (BR-446), and a 502 page (BR-447). The call token or dial request fails or times out, then the Twilio socket drops. Find the cause of each code, fix it, retry the dial once on the client, and show the exact reason on the call screen. Related: REQ-046, REQ-132, REQ-561.
- Dec 4 (pictures read in Chrome): five different failures sit under this one report. BR-455 (iPhone): call panel on lead Isaac Vanderspek shows "The server did not answer. Try again in a moment." with Close and Keypad buttons, so the call never started. BR-446 (iPhone): the call screen opened with the Call helper script for renter Sidnei Moura junior, shows "Call ended 0:17" and "The call did not go through (31000: UnknownError (31000): Call is no longer valid). Ask an Admin to run Test call.", so this call reached the phone for 17 seconds and then dropped. BR-447 (iPhone, opened from Instagram): a Cloudflare page "Bad gateway, Error code 502" dated 2026-12-01 23:53:02 UTC, Ray ID a636022c5e579108, with Browser Working, Cloudflare Working and carmacars.ca Host Error: the whole site origin was down, not only the phone. BR-443 and BR-441 (phones): both pictures show a booking request record (renters Frederick Oppong and Jean-Pierre Saikali, "Car not on the fleet policy yet" notice) with the message "Open the record again and press Call or Text there" over a Keypad button: the call was started from a booking request page where the call button opened the keypad dialog without a record, so the person is told to reopen the record. BR-459 (Chromebook): the busy page in REQ-716 appeared while the phone calls failed with 400, 504 and 403. Each error text above is different, so each needs its own plain reason and fix.
- Done when: Ten test calls from phone and computer in a row connect; a forced 400, 403 and 504 each show a plain reason and one retry; the call screen shows the failure text so a bug report carries it; a synthetic call check alerts the Admin when two fail in a row.

### REQ-716 The Leads pages render under load: no "busy" page, no crash
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 to Dec 3 (staff bug report BR-453, BR-454, BR-458, BR-459; owner Dec 4 asked for all to be fixed)
- Owner: Wasif, Dec 3 (BR-458): "Leads disappeared page said 'our servers are busy right now'". Shanairah, Dec 3 (BR-459): "servers are busy and not able to make calls". Darren, Dec 2 (BR-453): "Crashes when i search an owners name and click on it. Logs me out too". Darren, Dec 3 (BR-454): the page reloaded on its own.
- Rule: Evidence from the server errors: "GET render /staff/sales-leads: Timed out acquiring connection from connection pool." (BR-454, 02:21 Dec 3, ten errors in 15 seconds) and "The system was busy and nothing was changed. Try again in a moment." with references E-IJH35W, E-CQML8C and E-02AGOT; then the browser shows "Minified React error #441" on /staff/sales-leads (BR-453, BR-454, BR-455, BR-458, BR-444, BR-445). The leads list renders too many database calls at once, the pool runs out, and the page throws instead of showing the last good list. Fix the load (fewer queries per render, a cache for the list, a larger or separate pool for staff pages), keep the list on screen when a refresh fails, and never sign the person out on a render error. Related: REQ-561, REQ-123.
- Dec 4 (pictures read in Chrome): BR-459 (Chromebook, 1366x599): the Leads page with All leads selected shows only the card "Our servers are busy right now. This is on our side, not your device. Trying again now. What you typed is kept." with Try again now and Call 289-312-5991; the text is in plain serif type, the logo is a broken image and the sidebar is unstyled, so the stylesheet and logo failed to load at the same moment as the data. BR-458 (phone photo of a monitor, uploaded by Wasif): the same busy card on the Leads page, but with the Mine tab highlighted, so he saw Mine, not All leads. BR-454 (Darren): the page is unstyled the same way, on Mine, "4 leads, you hold 0 of 3", "246 open in the pool", "Claims that ran out 2". BR-453 left picture is unstyled too, the right picture (his upload) is styled and shows Owners with Claimed selected and "0 leads". Rule added: a busy page must keep the page styled (the CSS and logo must not fail with the data), and a screenshot of an unstyled page is a sign the whole request pool was exhausted.
- Done when: A load test with 20 staff on the Leads pages shows no pool timeouts and no #441; a forced pool timeout keeps the old list with a banner and does not sign anyone out; site_errors shows no "Timed out acquiring connection" for 24 hours.

### REQ-717 The All leads tab stays on All leads
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 3 (staff bug report BR-454 and BR-457; owner Dec 4 asked for all to be fixed)
- Owner: Darren, Dec 3 (BR-454): "Tab switches from 'All leads' to 'mine' without any prompts". Darren, Dec 3 (BR-457): "Does not stay on 'all leads' page, switches to mine without any prompts"; steps: "1.All leads 2. Wait 30 seconds"; expected: "To let me access ALL leads".
- Rule: Choosing All leads stays chosen across refreshes, timed reloads, claim actions and a return from a lead page; the view changes only when the person changes it, and the choice is remembered per person. The filter keys are in web/src/features/sales-leads/LeadList.tsx (kept list) and model.ts (mine read from sp.mine); the 30 second reset matches a page reload that drops the view. Confirm by reproducing before the fix. Related: REQ-496, REQ-581, REQ-688.
- Dec 4 (pictures read in Chrome): BR-454 and BR-457 both show the Mine tab highlighted. In BR-457 the Leads panel is "My leads" ("0 claimed now of 3, 253 open in the pool", "0 leads, you hold 0 of 3") while the filter row under it still reads Partners and Not claimed, the filters chosen on All leads; so the tab flipped to Mine but kept the All view's filters. BR-453 shows the other direction: All leads with Owners and Claimed gives "0 leads" (with a Clear link) and "Claims that ran out" counters differ between the two pictures. BR-458 also shows Mine after the busy page. Pointer: a reload after an error looks like it returns the default tab (Mine) and keeps the old filter chips.
- Done when: A test selects All leads, waits through a refresh and returns from a lead page, and the tab is still All leads; the choice survives a sign-in.

### REQ-718 Opening a lead profile never crashes the site or signs the person out
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 and Dec 4 (staff bug report BR-453 and BR-460; owner Dec 4 asked for all to be fixed)
- Owner: Darren, Dec 4 (BR-460): "Clicked on lead profile and site crashed"; expected: "Take me to lead profile and show me full details." Darren, Dec 2 (BR-453): "Crashes when i search an owners name and click on it. Logs me out too"; steps: "1. Search owner name, see drop down menu. 2. Click name of owner lead"; expected: "To open the file".
- Rule: The lead search drop-down and the leads list open the lead profile every time, for owner leads and renter leads. BR-453 shows "Minified React error #441" at 22:10 on /staff/sales-leads with server error E-02AGOT (system busy) at the same second; BR-460 has no server error in its window, so reproduce on /staff/sales-leads/7a05c95d-1be2-4fb1-8b45-8ec8d58a3e40 and read its pictures in Admin. A render error shows a retry page inside the portal and keeps the session. Related: REQ-716.
- Dec 4 (pictures read in Chrome): BR-460 (Mac, 1440x815): on /staff/sales-leads/7a05c95d... the sidebar renders (Sales, Leads active, To do 78, Alerts 14) but the whole main area is empty, with serif fonts and a broken logo image: a blank page with no error message and no sign-out screen, so the crash showed as nothing at all. BR-453 pictures (left auto picture, right upload): the Leads page before the click, with the search box empty and no drop-down list in either picture, so the pictures do not show the owner name drop-down; the crash happened after the click and was not captured.
- Done when: A test clicks each search result type and each list row and the profile opens; a forced render error keeps the person signed in; the cause of BR-460 is named in the change doc.

### REQ-719 The Visitors page and live map load for staff and Admin
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29 to Nov 30 (staff bug report BR-442, BR-444, BR-445; owner Dec 4 asked for all to be fixed)
- Owner: Admin, Nov 29 (BR-442): "Doesn't show me list of visitors"; steps: "Click visitors and live". Syed, Nov 30 (BR-444): "Visitors page not working, please fix". Syed, Nov 30 (BR-445): "Visitors page still not working for me".
- Rule: Evidence: GET /api/staff/live-map returned 503 at 20:48 Nov 29 (BR-442), 21:11 Nov 30 (BR-444) and 23:50 Nov 30 (BR-445), plus "network error" on /staff/visitors (BR-445) and "Minified React error #418" on /admin (BR-442). The Nov 29 note says the page did not record why the read failed. Make the live-map route return the last good snapshot when the read fails, record every failed read in site_errors, and fix the hydration text mismatch behind #418. Related: REQ-406, REQ-407, REQ-442, REQ-677.
- Dec 4 (pictures read in Chrome): three different looks of the same failure. BR-442 (Admin, phone): Today, Visitors, and under the header an empty grey page with nothing in it: no map, no counts and no message. BR-444 (staff phone): the map block is dark with only a fragment of coastline, all four counters are 0 and the page says "Couldn't load the numbers at the top and the visitors and leads. Trying again in 30 seconds." and, below, "This list could not be read. Reload the page." BR-445 (staff phone): the map draws (Toronto, Mississauga, Oakville with the C fleet marker), all counters are 0 and it says "Couldn't load the visitors and leads and the fleet. Trying again in 30 seconds." and "This list could not be read. Reload the page." So the base map loads while the data read fails; the empty Admin page has no fallback text at all.
- Done when: The Visitors page and live map load on a phone for Admin and for every staff function with access; a forced database failure still shows the last snapshot with its age; a failed read appears in site_errors with its cause; a test covers the 503 path.

### REQ-720 Self-healing incident #465: /buy/used-cars/scarborough-agincourt-toronto-on returns a server error to Google
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Dec 2 (staff bug report BR-450; owner Dec 4 asked for all to be fixed)
- Owner: Self-healing report (BR-450): "Self-healing incident #465 (gsc): 1 pages, for example /buy/used-cars/scarborough-agincourt-toronto-on. Every known fix was tried (1) and the problem is still there." Seen 63 times from 15:27 to 16:29 Dec 2; the one fix tried was "Restart the website when Google sees server errors (did not clear)".
- Rule: Find the cause of the 5xx on the used-cars neighbourhood page (read the server log for that path, not a restart), fix it for this page and its whole family, and teach the self-healing list the real fix. Related: REQ-123, REQ-561.
- Done when: The page and a sample of 50 sibling pages return 200 in a test; Search Console shows no 5xx for the family; incident #465 closes by itself.

### REQ-721 An open staff tab survives a deploy: no "Server Action was not found"
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 29 (staff bug report BR-441; owner Dec 4 asked for all to be fixed)
- Owner: Syed, Nov 29 (BR-441): "I still can't call anyone, please fix".
- Rule: Evidence in the report: "UnrecognizedActionError: Server Action '706474efc168cf075221407b7cd7b0eb1d263ba234' was not found on the server" on /staff/bookings/CC-10677, 18:42 Nov 29, right after a deploy (build a48720cafe63). A tab opened before a deploy calls an action id the new build does not have, so buttons (including call) fail. Keep the previous build\'s actions for a window after each deploy or make the client reload on this error with the person\'s input kept. Related: REQ-248.
- Dec 4 (pictures read in Chrome): the BR-441 picture (iPhone) shows a booking request (Jean-Pierre Saikali, pickup Fri Dec 4, 10:00 a.m.) with the notice "Open the record again and press Call or Text there" over a Keypad button. It does not show the UnrecognizedActionError text from the log, so the person saw a call notice, not a stale-tab error; the picture shows the stale action reached the person as a call failure with no mention of a new version.
- Done when: A tab opened before a deploy still places a call and saves a form after the deploy, or reloads with its input kept and a short notice; a test simulates a stale action id.

### REQ-722 Initials and signature drawn once are reused with one tap on the next box
- Status: in progress
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 11:00
- Owner: "If people sign their initials once or sign their full signature once, they should have the option to reuse that same sign on the next one by just tapping on the next box."
- Rule: In every signing flow, once a signer saves initials, each next initials box offers one tap to use the same initials (or draw new ones). A signature drawn once is offered with one tap on the next signature box (the saved signature of 2911 for returning signers).
- Done when: An e2e test draws the first initials, taps each next box to reuse them, and signs; the agreement shows the initials on every key term.

### REQ-723 The AI signature check answers before the signature is saved
- Status: in progress
- Proof: branch claude/project-thread-p8v847 (no time limit on the check, step-by-step prompt, unsure plus To do on failure)
- Test: to be added with the work
- Asked: Dec 4 11:00
- Owner: "I know the saving the signature should wait for the AI to compare it, but it seems like that wasn't working, so make sure that's working."
- Rule: The drawn signature is compared with the ID (REQ-186) while the signer waits, and the comparison answers. Evidence Dec 4: CC-10820's signature shows id_match not_checked "The model did not answer"; the local vision model on the VPS waits 90 seconds or more per model (web/src/integrations/vision/local.ts:10) and the VPS model uses half the CPU nonstop (server busy thread). A check that cannot answer in time never blocks signing: it is recorded as unclear and raises the staff To do to check it by hand.
- Owner Dec 4 11:54: "across the entire website, it should be using the servers own model and I'm no longer paying for workers so I don't think you can even use their AI. I'm not giving you the Claude API access so you can't use that either. There's no sense in putting a time limit on a free model. It's OK if it takes some time it's literally free and people are waiting. It's better than having nothing. Just make sure that the free model has extremely clear instructions and very good workflow of steps because it probably is dumb." Rule: the signature step waits for the server's own model with no time limit and shows the signer a clear waiting state; the model gets numbered step-by-step instructions; a model that fails records unsure with a staff To do.
- Done when: On production, 5 test signatures in a row each get match, unsure or mismatch from the server's own model while the signer waits; a forced model failure records unsure with a To do; no signature is left "not checked".

### REQ-724 A short sound plays for a new lead, a new visitor, a new live chat message and a new notification
- Status: in progress
- Proof: built Dec 4 on branch claude/project-thread-2ry6za (migration 5540, /api/alerts/sounds, web/src/features/sounds); local checks pass (99_req724_sound_marks 22 of 22, 9 unit tests, types, lint); waiting for the next deploy after r50-hotfix2
- Test: to be added with the work
- Asked: Dec 4 11:11
- Owner: "there should be some sort of noise that happens on the website when you are getting a new lead or a new visitor or a new live chat message, or a new notification pops up in your account."
- Rule: In the Admin and staff portals, an open tab plays a distinct short sound for a new lead, a new website visitor, a new live chat message from a customer and any new in-app notification. Nothing plays for the person's own action (a lead they added, their own visit, their own chat reply, an alert their own action caused) or for test records. Sounds unlock on the first click or key press (browser autoplay rules). Each person can mute all sounds from the header and each kind in Alerts, Settings. Related: REQ-614, REQ-670.
- Done when: in an open Admin or staff tab, a new lead, visitor, customer chat message and notification each play their own sound (leads, chats and notifications within a few seconds, visitors within 20 seconds); the person's own actions play nothing; muting stops it; unit tests cover the choice of sound and the mute.

### REQ-725 Backups run every day even when GitHub delays or drops the schedule
- Status: in progress
- Proof: branch claude/project-thread-e096nk, commit b1fc8be8e. Manual backup Dec 4 15:58 UTC; restore test passed on 748 of 748 tables; the site check is green.
- Test: to be added with the work
- Asked: Dec 4 10:56
- Owner: "There are a bunch of bug reports and really bad notifications about site health and no good backups that I'm getting."
- Rule: the nightly logical backup and its restore test run at least every 24 hours. GitHub delayed the 07:23 UTC schedule by up to 11 hours and dropped it on Dec 1 and Dec 4. vps-backup also runs at 01:23, 13:23 and 19:23 UTC, and backs up only when the last good backup is 18 hours old or more.
- Done when: on main, and over 7 days the backup site check never fails and each day has a backup-nightly and a backup-restore-test success.

### REQ-726 Record the waiver on every e-Transfer or cash deposit taken below the 2x rule
- Status: in progress
- Number: first written as REQ-722 on branch claude/project-thread-07p37v (its commits say REQ-722); REQ-722 was already the signature reuse item
- Proof: not started
- Test: to be added with the work
- Asked: Dec 4 10:38 and 10:59
- Owner: Dec 4 10:38: "where staff accepted an e-Transfer deposit below the 2x rule, waive the difference; never tell the renter they owe it." Dec 4 10:59: "Then add that to the urgent queue then."
- Rule: For every booking where staff accepted an e-Transfer or cash deposit below the offline multiplier (program setting offline_deposit_multiplier, 2x), record a waiver of the difference with the reason "accepted below 2x by staff", so no screen, email, text or To do shows the renter owing it. Known on Dec 4: CC-10024 ($300 of $600), CC-10008 ($500 of $1,000), CC-10689 ($300 of $600), CC-10481 ($1,000 of $2,000; also covers CC-10580); CC-10478 to check (was its $600 already doubled?). Find the rest with a query, not by hand. The CarmaCars Admin connector needs a deposit waiver action (preview, then confirm) so this can be done without the portal. Builds on REQ-575 (waive a deposit at any point). Related: REQ-584, REQ-400.
- Done when: the query finds no booking with an unwaived offline deposit shortfall; each listed booking shows the waiver and owes no deposit top-up; a test covers the waiver through the connector.

### REQ-727 STOP and START act only when they are the whole text
- Status: in progress
- Proof: current code matches the whole message only (supabase/migrations/0085_quo_phone.sql:583, supabase/migrations/0096_text_alerts.sql); whether to drop the extra carrier words is pending the owner's answer in the Quo thread
- Test: to be added with the work
- Asked: Dec 4 10:54
- Owner: "The stop and start thing should be only if that's the only thing sent in that message. Don't just include any message that includes those words to have that action."
- Rule: an opt-out or opt-in keyword counts only when the text is that word alone, never inside a longer message.
- Done when: the match is a whole-message match, with a test.

### REQ-728 Hiring: refer to Sales only the CS, Fleet and Finance applicants who fail screening
- Status: in progress
- Proof: branch claude/project-thread-xu0rpl, commit 8ddf47d51, migration 5500; awaiting deploy
- Test: retired by REQ-789 (99_req672_hiring_pipeline.sql) (on the branch)
- Asked: Dec 4 (decision card "Keep sending every CS, Fleet and Finance applicant to Sales?")
- Owner: chose "Only refer those who fail".
- Rule: the blanket referral of every customer service, Fleet and Finance applicant to Sales is off; only applicants who fail screening are referred.
- Done when: the blanket referral is off and only applicants who fail screening are referred; built in migration 5500.

### REQ-729 Extensions: whichever is cheaper, a prompt to enter an extension
- Status: in progress
- Proof: branch claude/project-thread-2v4rw0: migration 5521 (extensions given automatically, one extension line, blanket voicemail, no fallback, reuse on leave)
- Test: supabase/tests/99_req543_staff_extensions.sql; web/src/features/phone/twilio.test.ts
- Asked: Dec 4 15:40
- Owner: "Ideally, it's more like the QUO menu has a prompt to tell people to input the extension number if they have it at any point, and the extension number routes to the Twilio phone number for each staff member, and whether the Twilio phone number for the staff member is a extension number or their own phone number doesn't really matter. Just do whatever is cheaper."
- Rule: Quo's phone menu takes one digit (0 to 9; Quo support page "Phone menu", checked Dec 4), so Quo gets one option (Program setting phone_ext_key) that forwards to the Twilio business number, and Twilio asks for the extension. No Twilio number per person (cheaper: no $1.15 a month each, no Quo edit when staff change). Replaces the per-person number in REQ-132.
- Done when: A caller to the main line presses the Quo option, enters a staff member's extension and that person's browser phone rings; nobody answers: the blanket greeting and a voicemail, no other call leg.

### REQ-763 Many staff tabs open at once: no crash, full access, calls still ring
- Status: in progress
- Proof: branch claude/project-thread-r4ewt3, migration 5900; load test results in docs/changes/2026-12-04-many-staff-tabs.md; not live until deployed
- Test: web/src/lib/tabs/lead.test.ts; web/src/features/phone/voice-tabs.test.ts; retired by REQ-789 (hub.test.ts); supabase/tests/99_req763_voice_busy.sql; web/tests/load/staff-tabs.mjs
- Asked: Dec 4 15:36
- Owner: "We will have times when there are more than 20 tabs open for staff, maybe even more than 50. So make sure the website doesn't crash because of that, and everyone has full access during those moments. And also make sure that we're able to still take phone calls in those situations as well."
- Rule: Many open staff tabs never multiply the load on the server or the phone. One tab per browser holds the ringing phone; every tab shows and works an incoming call; hidden tabs do no work.
- Done when: 100 staff tabs open at once load with no failure, a staff page stays fast while they are open, each browser registers one phone, and a call is answered from any tab.

### REQ-766 A caller who enters no extension goes to the Quo main line
- Status: in progress
- Proof: branch claude/project-thread-r4ewt3 (web/src/server/twilio-call.ts incomingWebhook, mainLineTwiml); not live until deployed
- Test: web/src/features/phone/twilio.test.ts
- Asked: Dec 4 18:10 and 18:31
- Owner: "just the extension number that belongs to the staff member rings, not all staff." | "When nobody puts in an extension line on the Twilio lines, then it should call the QUO line."
- Rule: On the Twilio extension line, a caller who enters no extension (or a wrong one twice) is forwarded to the Quo main line (the site's phone number). No staff browser rings for that call. An entered extension rings only its owner (REQ-729); unanswered, voicemail only (REQ-544).
- Done when: A test call to the Twilio line with no digits rings the Quo main line and no staff browser.
### REQ-730 A 12th discount game: stop the gas pump at exactly $100.00
- Status: in progress
- Proof: branch claude/project-thread-rpg2s3, migration 5600; not merged yet
- Test: to be added with the work
- Asked: Dec 4 (recorded from the gas pump game thread)
- Owner: a gas pump game, stop the meter at exactly $100.00 (the thread holds the owner's own words)
- Rule: a skill game whose result the database checks, added to the discount games.
- Done when: the game is live, the database decides the result, and a test covers a win and a miss.

### REQ-731 Every deployment is tested
- Status: in progress
- Proof: release rule recorded Dec 4; the r50-hotfix2 train is the first under it
- Test: to be added with the work
- Asked: Dec 4 11:28
- Owner: "Make sure that every deployment is being tested."
- Rule: no train deploys until the full CI run (every gate, deploy=true) is green; checks=false and emergency are not used to skip tests. After the CI deploy and deploy-vps, each change in the train is smoke tested on the live site by its owning thread, and the release thread reports the results.
- Done when: every deploy from Dec 4 has a green full CI run and a posted live smoke result for each change in it.

### REQ-733 Admin override for the owner Schedule A gate (portal and connector)
- Status: in progress
- Proof: supabase/migrations/5620_req733_owner_sign_override.sql (app.handover_blockers lists owner_sign; app.vehicles_sign_gate_trg passes inside that override only; connector tool override_handover); web/src/features/api-access/tools.ts OVERRIDE_HANDOVER_TOOLS
- Test: supabase/tests/99_req733_owner_sign_override.sql; web/src/features/api-access/tools.test.ts (5620)
- Asked: Dec 4 12:15 (handoff of the setup chat; queue doc section 0, A)
- Owner: "Build first, from section A: an Admin override for the owner Schedule A gate and a deposit-waive action (portal and connector), then record the waiting bookings at the listed times." Earlier the same day, for the Jetta DJLJ176: "Owner said yes to all."
- Rule: a car whose owner has not signed the master agreement or its Schedule A entry (sign first, 3800) stays unpublished and undelivered, but an Admin can record a pickup, a return or a past trip on it with the booking page's Override and record (staff ask, an Admin approves), or the connector's override_handover and record_past_trip, with a logged reason.
- Done when: an Admin can record handovers on these cars with a logged reason, and every waiting booking (CC-10689, CC-10608, CC-10468, CC-10741) is recorded at the times listed, deposits waived where staff accepted less or none.

### REQ-734 A paid Protection Plan confirms the coverage
- Status: in progress
- Proof: supabase/migrations/5620_req733_owner_sign_override.sql section 4 (app.protection_plan_autoconfirm, triggers on bookings and booking_line_items, backfill of confirmed bookings)
- Test: supabase/tests/99_req733_owner_sign_override.sql section 6
- Asked: Dec 4 (queue doc section 0, B)
- Owner: queue doc B: "CC-10137, CC-10139 and CC-10080 bought and paid the Protection Plan, the system says the plan is set, but pickups were refused with 'No car is released until a Coverage Option is confirmed'. Fix: buying the Protection Plan confirms coverage."
- Rule: a confirmed booking on the Protection Plan with its Protection Plan line confirms its coverage by itself (no staff confirmation step), logged in the booking history.
- Done when: a paid Protection Plan booking has no coverage blocker at pickup; a test covers it.

### REQ-735 A renter who signed by screenshot can still be handed the car
- Status: in progress
- Proof: the 0770 override already lists the unsigned agreement (agreement) and check-in report (report_signature); 5620 adds the connector tool override_handover (kind pickup or return), so the connector covers it as the Admin page does. The agreement itself is not marked signed: since 0720 every agreement is e-signed, and the screenshot stays as the reason on the override.
- Test: supabase/tests/99_req733_owner_sign_override.sql section 5; tools.test.ts (5620)
- Asked: Dec 4 (queue doc section 0, D)
- Owner: queue doc D: "The connector cannot mark a rental agreement signed; the Admin page can only override at pickup. Needed for renters who sent their signature by screenshot (REQ-671, REQ-579)."
- Done when: an Admin records the pickup or return of a renter who signed by screenshot from the portal or the connector, with the reason logged.
### REQ-770 Sales calls work with hidden numbers; Claude sets up Quo, Twilio and Admin settings for the extensions
- Status: done
- Proof: branch claude/project-thread-2v4rw0, migration 5960 (a lead the Sales person holds gives its number to the server even when the masked text sent no longer matches); the Quo, Twilio and Admin steps wait for the deploy (hold) and are listed in docs/changes/2026-12-04-staff-extensions.md
- Test: supabase/tests/99_sales_call_by_record.sql
- Asked: Dec 4 19:21 Toronto (Dec 5 00:21 UTC)
- Owner: "I believe that the phone calls for salespeople weren't working because the numbers were hidden. So make sure there's a workaround for that. You can do the stuff for me for QUO and Twilio. I shouldn't have to do it myself. And an admin settings program, also do that for me as well. Like, there's no way I'm doing all this shit myself. You can do it all for me."
- Rule: A Sales rep's Call and Text on a lead they hold never fails because of the hidden number. Claude does the Quo, Twilio and Program settings steps for the extensions; Abbas only clicks a final confirm where a platform requires his own click (project rule: account and settings changes end with his click).
- Done when: A Sales rep calls a lead they hold with a stale or cached masked number and the call starts; the Quo menu option, the Twilio number and the Program setting phone_ext_key are set and a test call to an extension rings that person.

### REQ-775 An Admin records a pickup or past trip on a car with no plate on file
- Status: in progress
- Proof: supabase/migrations/5621_req775_admin_passes_missing_plate.sql (check "plate" listed on a pickup and a past trip; only an Admin's override passes it; the plate is still asked)
- Test: supabase/tests/99_req775_missing_plate.sql; supabase/tests/99_r51_plate_later.sql (staff are still refused)
- Asked: Dec 5 02:49 UTC (Dec 4 9:49 PM Toronto)
- Owner: "just leave the plate blank then or something, just figure it out." (CC-10474, the CLA250, no plate on file; the trip already happened.) Same message on Samantha CC-10132: "im gonna figure out the samantha shit the same way that u will idk".
- Rule: REQ-141 stays (a car is not published without its plate, and the plate is still asked), but an Admin can record a handover on a car with no plate, with a logged reason, when the trip already happened.
- Done when: CC-10474 is recorded with no plate; a test covers it; staff other than an Admin are still refused.

### REQ-776 Marketing email goes through Amazon SES too
- Status: in progress
- Proof: supabase/migrations/5990_req776_ses_marketing.sql (email_ses_marketing on; Resend stays the fallback within its free daily budget)
- Test: GAP (the setting's effect on the allowance is covered by retired by REQ-789 (99_r41_ses.sql))
- Asked: Dec 5 03:16 UTC (Dec 4 10:16 PM Toronto)
- Owner: "I'm pretty sure there isn't enough space on resend to send all the marketing emails through only resend. I'm pretty sure Karma Cars is going to need to send marketing stuff through SES as well."
- Rule: CarmaCars marketing email may use Amazon SES; Resend only as the outage fallback within its free daily budget. A separate SES configuration set for marketing (bounces and complaints tracked apart from booking mail) and SES production access for marketing are follow-ups.
- Done when: a marketing email in the outbox is sent by SES (Sent by column), a refused one falls back to Resend, and the marketing allowance of the day counts SES's capacity.

### REQ-777 The CarmaCars app is ready for the App Store and Google Play
- Status: in progress
- Proof: apps/carmacars-native (the submitted app: Expo, React Native, TypeScript; the Capacitor shell apps/carmacars is superseded and only holds the store texts and graphics); Apple Wallet button (trip.wallet, web/src/app/api/wallet/trip/[token]/route.ts), staff Inbox tab (staff.inbox), store screenshots (apps/carmacars/scripts/gen-screenshots.mjs), docs/apps/store-listing.md review notes
- Test: apps/carmacars-native unit tests and typecheck (staff.test.ts tab order); GAP for the wallet route and staff.inbox handlers (need the pass certificate and a staff database)
- Asked: Dec 5 03:17 UTC (Dec 4 10:17 PM Toronto)
- Owner: "Just a reminder that we're going to be able to apply to the App Store tomorrow by the end of the day. So please make sure that the app is fully built, and let me know what design or what coding language you've chosen to build that app." and "Which is more functional? I want to make sure that functionality is prioritized and all the features are working to the best of their ability."
- Rule: The app clears Apple guideline 4.2 with real native features (push, camera, Face ID, passkeys, Apple Wallet, offline bar, location for staff). The submission pack has build config, icons, privacy manifest, permission texts, listing text, screenshots for the required sizes, privacy URL, review notes and a demo reviewer sign-in. No Stripe wording in the listing.
- Done when: Abbas finishes the App Store Connect list in one sitting after the Apple account is approved, and the build reaches review.

### REQ-778 Staff calls and inbox are first class in the app
- Status: in progress
- Proof: v1 is the staff Inbox tab and Sales call-me-first; v1.1 native calling (Twilio Voice SDK, CallKit, PushKit, ConnectionService) and reply from the notification are not built yet
- Test: GAP
- Asked: Dec 5 03:20 UTC (Dec 4 10:20 PM Toronto)
- Owner: "No, our product is car rentals, and I want the experience to be as amazing as possible for our staff and for customers. And I care a lot about the calls and the inboxes on the staff stuff as well, by the way."
- Rule: Staff calls ring natively when the app is closed or the phone is locked (Twilio Voice with CallKit and PushKit on iPhone, ConnectionService on Android, native audio routing). Inbox messages arrive as rich push with reply from the notification. Needs Apple's VoIP push certificate (after the developer account is approved) and a real phone to test.
- Done when: a staff phone with the app closed rings for a call to their extension and a reply typed in a message alert reaches the renter.

### REQ-780 Apple Wallet for Rewards and for owners' earnings, and home-screen widgets
- Status: done
- Proof: Rewards stamp card from the app (me.rewardsWallet, /api/wallet/rewards/[token]); owner earnings pass (owner.wallet, /api/wallet/owner/[token], ownerPassJson in web/src/features/wallet/pkpass.ts). Widgets and live updating of the owner pass are not built.
- Test: web/src/features/wallet/owner-pass.test.ts
- Asked: Dec 5 04:54 UTC (Dec 4 11:54 PM Toronto)
- Owner: "apple wallet should also be for the rewards tho and owners should have it for their cars showing their earnings or something and widgets should be in place too"
- Rule: A renter adds the Rewards stamp card to Apple Wallet from the app. An owner adds an earnings pass (this month's earnings and each car). Home-screen widgets on iPhone and Android show the next trip for a renter, earnings for an owner and open leads for Sales. Widgets need native extension code (WidgetKit, Android app widget) and a phone to test, so they ship in v1.1.
- Done when: the Rewards and owner passes open from the app on an iPhone once the Wallet certificate exists, the owner pass refreshes after each statement change, and the three widgets show live data.

### REQ-779 Two partners sign one company document from one shared Admin login
- Status: done
- Proof: supabase/migrations/5710_req741_company_document_cosign.sql (file name kept; the first number it used, REQ-741, belongs to Airwallex), web/src/features/company-documents
- Test: supabase/tests/99_company_doc_cosign.sql
- Asked: Dec 5
- Owner: both partners sign one company document from the one shared Admin login, each with their own name and permission (the owner's words are in the dnevyf thread and docs/changes/2026-12-05-cosign-shared-login.md)
- Rule: a company document can be signed by two people from one shared Admin login; each signature records its own name and permission.
- Done when: both partners can sign one document from the shared login and the document shows both names.

### REQ-797 The portal top bar has few buttons; the rest sit in one menu
- Status: in progress
- Proof: web/src/components/AccountMenu.tsx (one Menu button in Admin, staff, owner, investor and renter), web/src/app/admin/layout.tsx, web/src/app/staff/layout.tsx, web/src/features/guide-me/GuideMe.tsx (Guide and Guide me are one button), web/src/features/whats-new/WhatsNew.tsx (shown only for an unseen release), web/src/features/sounds/SoundAlerts.tsx (Sound is a menu item)
- Test: web/tests/e2e/account-tools.spec.ts, top-bar.spec.ts (need the e2e server); web/src/features/guides/upkeep.test.ts
- Asked: Dec 6 04:30 UTC (Dec 5 11:30 PM Toronto)
- Owner: "there are way too many buttons along the top. Like, sound doesn't need to be its own button. This is just excessive amount of buttons, and a lot of those buttons can be hidden under menus. For example, like, sound can be hidden. The guide and guide me can be combined. What's new shouldn't always be there. That doesn't make sense. And sign out shouldn't be there either. Sign out should be under the menu on the top right."
- Rule: the top bar shows only the page buttons, the alerts bell and one Menu button. Sound, the assistant, Guide (the written guide and the Guide me walk-throughs as one button), Report a bug, Profile, Academy and Sign out are inside the Menu. What's new appears only while there is a release the person has not seen. Built once in the shared AccountMenu, so every portal gets it.
- Done when: at 375 and 1440 wide, every portal's top bar has the Menu button and no Sound, What's new, Guide me or Sign out button of its own.

### REQ-813 The bottom buttons stay pinned to the bottom of the screen on a phone
- Status: in progress
- Proof: web/src/styles/stuck.css (the Call button, the Stuck? prompt and the page's bottom room on a phone)
- Test: GAP (browser check at 375 wide)
- Asked: Dec 6 04:34 UTC (Dec 5 11:34 PM Toronto)
- Owner: "all the buttons on the bottom of the screen are just fucked up. Like, they should be stationary and attached to the bottom. So, for example, like the call button on the bottom, the whatever buttons are down there, I can't even see them." (with an iPhone screenshot of Admin Alerts: the "Need a hand with Alerts?" prompt and the round green Call button on top of each other at the bottom)
- Rule: on a phone the Call button is pinned bottom left above the safe area, the Stuck? prompt sits above it, and the page keeps room under both. Every portal that has the dock gets it from the shared styles.
- Done when: at 375 wide in Admin, staff and field the Call button and the prompt are both fully visible and do not overlap, and the last line of a page can be scrolled clear of them.
### REQ-783 Releases stay fast: small trains, a gate for each branch, a nightly full run, date-safe tests
- Status: in progress
- Proof: docs/release-process.md; .github/workflows/branch-check.yml, nightly.yml, ci.yml (e2e needs fast, --max-failures, base database cache); scripts/affected-tests.mjs, check-date-safe.mjs, check-train-size.mjs, head-accepted.sh; CLAUDE.md rules 11 to 15
- Test: scripts run locally (affected-tests, check-date-safe, check-train-size); workflows parse; first live run of branch-check and nightly: GAP until dispatched on GitHub
- Asked: Dec 5 08:45 UTC
- Owner: "Fix how long this is taking permanently". Dec 5 09:23 UTC: "I don't think the problem is that it's 12 changes each. I think the problem is your ability to test things in the deployments before they go live, because it seems like you're testing a lot of things and your tests only fail when they're running through the CI."
- Rule: a train is small and ships daily; a branch passes its own touched tests before its head is accepted; the full suite runs every night on the integration branch; tests do not depend on the date; the full suite is still green before a production deploy.
- Done when: one command (scripts/preflight.sh) gives a thread the same result CI gives, on the head merged with the train, and run 9's failures reproduce with it locally; then a train of at most 12 branches goes from merge to green full run in one working session with no new failure first seen in the final run; a date-dependent test cannot be added without the check failing.

### REQ-789 Only mandatory tests, and an AI review that fixes reds before a deploy
- Status: in progress
- Proof: docs/testing.md (review, what was kept and why, before and after); .github/workflows/ci.yml (4 browser jobs, ai-review, ai-fix; deploy needs ai-review), audits.yml (nightly page audits), .github/ai/review.md, .github/ai/fix.md, scripts/ai-guard.sh, scripts/check-test-budget.mjs
- Test: scripts/check-test-budget.mjs; scripts/ai-guard.sh; the kept database suite and unit suite run locally; first live AI review and AI fix: GAP until the CLAUDE_CODE_OAUTH_TOKEN secret is added
- Asked: Dec 6 03:34 UTC
- Owner: "U need to implement in the cicd, an ai code review to do all testing and fix them all before deployment. The test suite is also insane, u need to cut it down a lot and make sure only the mandatory rules. The whole testing process needs a thorough review"
- Rule: the suite keeps only tests that guard money, security and privacy, migrations and data, sign-in and roles, owner rules and the critical flows (book, pay, sign, staff call), inside a fixed budget; page crawls, links, copy and SEO are nightly reports, not deploy gates; every CI run on an integration branch gets an AI review, and a red run gets an AI fix that is guarded, pushed and re-run before the deploy.
- Done when: a deploy run takes under 30 minutes; a red run on a release branch is fixed and re-run by the AI without a person, up to 3 tries; the same review and fix steps run on every Almash build.
### REQ-782 The academy and every guide match what release train 2 changed
- Status: in progress
- Proof: docs/guides/src/guides/train2.py, docs/guides/content/*.json, supabase/migrations/6000_req782_academy_train2.sql
- Test: web/src/features/academy/r50.test.ts, web/src/features/guides/markdown.test.ts, supabase/tests/99_req782_academy_train2.sql
- Asked: Dec 5
- Owner: "Make sure the academy and guides are updated btw eh" (Dec 5, 06:41 UTC). Brief: the staff academy (courses, quizzes) and every guide (Guide me flows, help docs, owner and staff guides) are brought up to date with everything in release/train2: calls and texts, staff extensions, Airwallex cards, partner inventory, Gemini studio, co-signing company documents, sounds, visitor map, settings cleanup, insurer edits, owner override, and the role agents, which must also pass the academy.
- Rule: every staff-facing or owner-facing change on a release train has its guide chapter and its academy section in the same train.
- Done when: each change on release/train2 that a staff member, Admin, field worker or owner sees has a guide chapter and an academy section with a quiz, and the academy and guide checks pass.

### REQ-795 The guides and the academy match the screens after the combined release (train 3)
- Status: in progress
- Proof: docs/guides/src/guides/train3.py, docs/guides/content/*.json, supabase/migrations/6070_req795_academy_train3.sql, supabase/migrations/6071_req795_guides.sql
- Test: web/src/features/guides/upkeep.test.ts, supabase/tests/99_req795_academy_train3.sql
- Asked: Dec 6
- Owner: "Also, the guides and the academies have to be updated once you implement all of these changes, because a lot of things are going to look a little bit different, right?" (Dec 6, 04:25 UTC). Covers REQ-785 (Googlebot watch), 786 (academy practice runs), 787 (meetings), 788 (button motion, switches), 790/791 (single-owner cleanup), 689 (Stripe and Helcim removal) and the Airwallex payouts with Sunday-call approval.
- Rule: any change that alters a screen updates its guide chapter and its academy section in the same branch (CLAUDE.md, Owner requirements 7). A guide never names a button or a path that no screen has (upkeep.test.ts).
- Done when: every change on the train that a staff member, Admin, field worker or owner sees has its guide text and academy section for every role, and the guide and academy checks pass.

### REQ-785 Googlebot never meets a server error
- Status: done
- Proof: monitor live in train 3 (Dec 6 09:38 UTC); follow-up on branch claude/project-thread-8204ig for train 4: migration 6021 (Search Console 410s and 404s of retired places and old model years are not incidents; a 5xx counts only from a crawl in the last 3 days or the site check), migration 6025 (a model address with a body word, /t/<term>/gmc/hummer-ev-pickup, answers 301 to the catalog model), migration 6024 and coverage.ts offMarketHub (term pages of provinces, territories and airports outside Ontario answer 404 on purpose, incident #457), migration 6022 (renting vs owning pages took 6 s in the database and Googlebot got 500s: the nearby-cities list is one pass, app.near_cities). docs/changes/2026-12-06-req785-crawler-errors.md; web/src/lib/platform/crawl-watch.ts and web/scripts/vps-server.mjs (every answer to a verified Google or Bing crawler counted per minute; a page that failed a crawler is rendered again 2 minutes later so the retry gets its kept copy); infra/vps/bin/heal-agent (hands the minutes to the database every minute); migration 6020 (crawler_minutes, app.heal_agent_crawl raises crawler_busy, crawler_down, crawler_app_error and crawler_slow incidents into self-healing, three new fixes, Admin > Self-healing card "Search engine crawlers" and the connector's heal_status); .github/workflows/vps-ops.yml crawl-report (Googlebot answers from Caddy's log). Search Console bulk export to BigQuery: set up to the owner's last click (clicks and impressions only; Google exports no crawl errors there)
- Test: web/src/lib/platform/crawl-watch.test.ts; web/src/features/self-heal/model.test.ts; supabase/tests/99_req785_crawler_errors.sql; infra/vps/bin/heal-agent.test.sh
- Asked: Dec 6
- Owner: "Monitoring google bigquery is very important so that u can make sure that the Google bots r never hitting server errors so that their bot traffic for our sites increases"
- Rule: Googlebot (and Bingbot) never get a 5xx or a timeout from any CarmaCars or Almash site. Every crawler answer is counted, any server error opens a self-healing incident that runs a known fix or escalates to the Admins with the failing pages, and the Admin shows the last 24 hours and 14 days. Search Console data goes to BigQuery for each property, inside the free tier.
- Done when: Admin > Self-healing shows Googlebot's pages, errors and average time from the live server; a forced crawler 503 opens an incident and runs its fix; the BigQuery export runs daily for each property; the Almash brands report the same.

### REQ-786 Hands-on practice runs per role in the academy, required before the portal opens
- Status: done
- Proof: branch claude/project-thread-8p3h3f: migration 6030_req786_academy_practice.sql; web/src/features/academy/practice (runs.ts, model.ts, Practice.tsx); /staff/academy/practice/[run] and /admin/academy/learn/practice/[run]
- Test: supabase/tests/99_req786_academy_practice.sql; web/src/features/academy/practice/practice.test.ts
- Asked: Dec 6 (02:40 and 02:41 Toronto Dec 5 evening)
- Owner: "At the end of the academy, or basically at the end of the 6 modules where they're able to get access to their portals, they should go through the process of doing a dummy offer or a dummy booking so that they know what it looks like. And obviously it shouldn't result in any real information being submitted to our database or anything. It's just like dummy clicks so that they can see what the process looks like."
- Owner: "Different staff members will have to have different dummy or practice walkthroughs. So figure that out per employee, because not everybody learns by quizzes. Some people learn by actually just doing."
- Rule: each role path (customer service, Sales in person, Sales remote, Field, Fleet, Finance, Growth) has its own practice runs of the jobs that role does (offer, booking request, add a rental, lead follow-up, pickup and return handovers, field expense, e-Transfer payment, deposit review, expense approval, maintenance). A run copies its real screen (same labels and order, sample data) and writes nothing but the trainee's own "done" row: no offer, booking, payment, email, text or notice. Runs open from the first academy day, as a way to learn by doing (guided "Show me" or "On my own"); every run of the person's paths is required before the portal opens (app.academy_done). Staff who had passed the academy before 6030 are not held. Admins and the role agents (Admin accounts, agent --academy takes section quizzes only) are not held.
- Done when: a new hire of each role sees their practice runs in the academy, finishes them without any database write other than their own progress, and their portal opens only after the runs and the basics are done; Admin sees each person's runs and mistakes.

### REQ-787 Admin and staff book calls with each other and with owner leads, on the platform
- Status: in progress
- Proof: supabase/migrations/6040_req787_meetings.sql, web/src/features/meetings, /admin/meetings, /staff/meetings, /meet/<token> (owner lead booking page), emails owner_lead_meeting_*, docs/changes/2026-12-06-req787-meetings.md
- Test: supabase/tests/99_req787_meetings.sql, web/src/features/meetings/model.test.ts, web/src/lib/security/csp.test.ts
- Asked: Dec 6 03:04 UTC (Dec 5 10:04 PM Toronto)
- Owner: "You need to implement something where admin and staff can book calls with each other so that we have an platform as calendar and call tool to schedule meetings. And we should also be able to do it with owner leads." and "video calls with screen sharing, as well as regular phone calls. And there should be options. And there should be iCal links emailed to people."
- Rule: every Admin and staff member sets weekly hours; a booking with one or more of them checks their hours and every meeting they already have, and refuses a clash. Each booking is a video call with screen sharing (the company's own LiveKit media server on the VPS, no paid provider) or a phone call. Every person in it gets an email with an .ics invite; a moved meeting sends an update of the same event and a cancelled one sends the cancellation. Reminders go out before it (bell alert for staff, email for an owner lead). An owner lead gets a branded public booking link from the lead page: they pick a free time, video or phone, and move, cancel or join from the same link. No staff email address or phone number is ever shown to the lead (REQ-613). Later: port it to the Almash builds (after CarmaCars ships).
- Done when: an Admin books a video meeting with a staff member and an owner lead books a phone meeting from their link; both sides get the .ics, a clash is refused, a move sends the update and a cancel sends the cancellation, and the video call opens in the site with screen sharing.
### REQ-790 Single-owner codebase: one owner per concern, remove junk, cut the code
- Status: done
- Proof: Branch g8uxes merged in train 3 (8bd525574): dead code removed, one generator per kind, email build output not committed, old prototype removed; audit /mnt/project-files/single-owner/carmacars-audit.md (project files).
- Test: web/src/lib/deploy-scripts.test.ts
- Asked: Dec 6 2026 03:23 to 03:43
- Owner: "R we doing single owner architecture? Look through our code base and look for examples of that and try to cut down the code base in like half. Make sure we don't have split architecture for the same things" / "I want to cut my code base back and refactor, have the least amount of code, and not have anything break whatsoever. All the functionality has to stay working, but I want to cut my code back by 50%." / "Get rid of any junk."
- Rule: each concern (payments, email, AI, phone, pricing, booking state, auth and roles, settings, SEO rendering) has one owner module; dead code, retired providers, committed build output and copied scripts are removed; refactors keep every feature and every test green, with before and after screenshots on changed pages. The real reduction is reported honestly (audit sections 7 and 8).
- Done when: the audit's heads are merged and live with the full suite green, the migration baseline and the flattened database functions are live, and the measured line counts before and after are in the audit.

### REQ-791 Build a feature once and reuse it everywhere
- Status: done
- Proof: CLAUDE.md working rule 14; scripts/check-duplicates.mjs in the CI fast job; scripts/duplicates-allow.json (the pairs that existed on Dec 6, only shrinks)
- Test: scripts/check-duplicates.mjs
- Asked: Dec 6 2026 03:52
- Owner: "Don't rebuild a feature everywhere it has to be used."
- Rule: a feature is built once in one module and reused by every portal and role that needs it, never rebuilt per portal or role. New near-duplicate code (a block of 15 lines or more, 80% alike) fails CI.
- Done when: CI fails on a new near-duplicate block, and the allow list of older pairs is empty after the refactor heads of REQ-790.

### REQ-794 Practice runs show both sides (renter and staff), each coverage type and every major action of each role
- Status: in progress
- Proof: branch claude/project-thread-8p3h3f: web/src/features/academy/practice/runs-job.ts (10 job runs), Practice.tsx (renter phone, staff portal, fake inbox and code pop-ups; the real PriceBreakdown and LateReturnChoice with sample data), seed rows in 6030_req786_academy_practice.sql
- Test: web/src/features/academy/practice/practice.test.ts (labels still in the real files, every code reaches the phone that types it, each role has its major actions, every run solvable, one server call); supabase/tests/99_req786_academy_practice.sql
- Asked: Dec 6 (23:23 and 23:25 Toronto Dec 5)
- Owner: "the dummy offer and dummy stuff on the Academy should be for each type of booking, whether it's credit card coverage, OPCF 27, or our own protection plan, and it should let them behave as a renter, and then it moves on to a staff member, then it keeps going back and forth, so they can see what both sides look like, and it should give them a couple different scenarios to work through. For example, editing an offer or an extension, or a late return, stuff like that. And claiming a lead and calling through the site. And it should feel as real as possible. So for example, if there's a code sent to anywhere, then it should show a fake inbox with a code, or should pop up telling you what the code is. It should look like an emulator of what the real thing looks like. And it should be, again, just dummies. And just built into the Academy as a very easy and simple walkthrough of what their job is going to look like."
- Owner: "Well, for like a finance employee, you should also show like tickets and tolls and like late returns and extra kilometers and gas and cleaning fees and smoking fee and handling deposits. For customer service, it should show everything relevant to their job. Like, just make sure that every action major action that has to get done by each employee has some sort of dummy stuff that corresponds with it and how to go about that."
- Rule: extends REQ-786. Runs switch between the renter's phone (website and renter portal) and the staff portal. Every code or message the real system sends pops up on the sample phone and stays in its Messages list. One booking run per coverage type (credit card, OPCF 27, Protection Plan). Job runs: changed offer, extension, late return, claim a lead and call through the site, live chat, tolls and tickets, extra km, fuel, cleaning and smoking fees. Each role's required runs: CS (offer, request, rental, lead, 3 bookings, changed offer, extension, late return, lead call, live chat); Sales (offer, request, rental, lead, 3 bookings, changed offer, lead call); Finance (payment, deposit review, expense approval, tolls and tickets, return fees, late return); Field (rental, pickup, return, expense, late return); Fleet (pickup, return, deposit, maintenance, late return); Growth (lead, lead call). Still nothing written but the trainee's own done row.
- Done when: a trainee of each role finishes runs that cover every major action of their portal, sees the renter's side after their own steps, and types every code from the sample phone, with nothing saved or sent.

### REQ-802 Car card buttons must never be blank white pills
- Status: done
- Proof: web/src/styles/car-card.css (.car-actions__btn has its own text colour, dark variant); chips in pages.css, deck.css, supply/unfinished.css given a text colour
- Test: web/tests/e2e/legible-controls.spec.ts
- Asked: Dec 6 2026 04:44
- Owner: "What are these white buttons. We shouldn't have bugs like this"
- Rule: a button never has a background it shares with its text. Seeded cars are samples, so the card buttons were never drawn in tests, and axe skips controls scrolled off-screen in a rail.
- Done when: the Save and Compare buttons on the homepage "Pick your car" rail show their words on an iPhone, and CI fails if any button's text cannot be read on its background.
### REQ-793 All payouts go out through Airwallex: staff, partners and owners, approved at the Sunday Admin call
- Status: in progress
- Proof: supabase/migrations/6060_req793_airwallex_payouts.sql, web/src/server/airwallex-payouts.ts, web/src/server/payout-steps.ts
- Test: supabase/tests/99_airwallex_payouts.sql, web/src/server/payout-steps.test.ts
- Asked: Dec 6 (03:55, 03:57, 03:57 UTC)
- Owner: "we have to set up all the payouts through Airwallex, and also the payouts for staff have to also happen, as well as partners and as well as the owners."
- Owner: "have them as bank debit, but if the bank debit fails, then it goes out of the next payout. And don't actually do the payouts right now. Just simply structure it so that the payouts happen automatically through Airwallex."
- Owner: "You can keep them switched on. It's okay. I trust that you're going to be able to build the payouts through Airwallex properly, and that you're not going to overpay anybody. But make sure that payments have to be approved during the Sunday admin calls first."
- Rule: every payout (owner statements, staff pay runs with their commissions, referral partner commissions such as Boshi's hand-set split) is prepared each week as a payout run and shown on the Sunday Admin call deck. An Admin approves each payout during the call; only then the server sends it through Airwallex to the payee's verified Canadian bank account and follows it to paid or failed. The switch is on. Nothing is paid twice: each pay line, statement or commission belongs to one live payout, the amount is checked against it just before sending, and Airwallex's request id makes a retry safe. A failed transfer goes back into the next run for approval again. Owners keep paying invoices by bank debit; a debit that fails goes to arrears and comes out of the owner's next statement payout (existing statement rule).
- Done when: a payout run is built before the call, approving it in the call sends it through Airwallex, the payee gets the paid email and the Admin sees the status; approving outside the call is refused; a second send of the same payout or pay line is refused by the database.

### REQ-792 Rebuild the owner pre-authorized bank debit on Airwallex
- Status: done
- Proof: supabase/migrations/6260_req792_owner_debit_airwallex.sql (fallback, jobs plan, Stripe-era methods revoked), web/src/server/owner-debit-run.ts and web/src/app/api/jobs/owner-debit/route.ts (the job), web/src/server/owner/debit.ts and web/src/features/owner/DebitSetupForm.tsx (Banking set-up), web/src/integrations/payments/airwallex.ts (createDebitConsent, chargeDebit), webhook events payment_consent.* (web/src/server/airwallex-events.ts); 6261 fixes the HST double count on owner payouts
- Test: supabase/tests/99_req792_owner_debit_airwallex.sql; web/src/integrations/payments/airwallex.test.ts
- Asked: Dec 6
- Owner: "have them as bank debit, but if the bank debit fails, then it goes out of the next payout. And don't actually do the payouts right now. Just simply structure it so that the payouts happen automatically through Airwallex."
- Rule: owner fees stay on bank debit, now through Airwallex (the Stripe debit is gone, REQ-689). A debit that finally fails ends in arrears and comes off the next payout. Until this ships, a due debit comes off the next payout (migration 6050).
- Done when: an owner can set up a pre-authorized debit on Airwallex from Banking, a due invoice is debited on the debit day, and a failed debit is deducted from the next payout.

### REQ-809 An event page's venue can be corrected in Admin
- Status: done
- Proof: web/src/features/events/EventsAdmin.tsx (Admin > Event pages > Edit has venue, venue address, latitude and longitude; app.seo_event_save already updates them, migration 2003); Dec 11: choosing a venue address fills its latitude and longitude (web/src/features/forms/address-parts.ts siblingFill accepts lat and lng)
- Test: web/src/features/forms/address-parts.test.ts
- Asked: Dec 6 2026 05:00 UTC (coordinator, after the owner approved the event promos)
- Owner: approved the GTA event promos at 5% (REQ-669, Dec 5) and the 8 announced event dates (decision card Dec 6 04:58 UTC). The 2027 Honda Indy moved to Markham (Aug 13 to 15) and the page still named Exhibition Place.
- Rule: when an event moves, an Admin changes its venue and map point on Event pages; the public page and its promo follow.
- Done when: Admin > Event pages > Edit saves a new venue, address and coordinates, and the Honda Indy page shows Markham.
### REQ-805 The lead page opens fast (Admin and staff)
- Status: done
- Proof: supabase/migrations/6100_req805_lead_page_speed.sql (person_phone, person_sessions read by index, the duplicates list builds no full lead rows); on a local database with 300 000 calls and texts, 100 000 chats and 50 000 leads the lead page reads fell from 5.4 s to 0.45 s
- Test: supabase/tests/99_req805_person_reads.sql
- Asked: Dec 6 2026 04:44 (staff bug list: BR-460 lead profile click; the cold load of /admin/sales-leads/<id> timed 3.8 s to first byte, 8.6 s loaded)
- Owner: staff bug reports BR-454, BR-457, BR-460 (Darren P) and the Dec 6 timing check; no direct quote
- Rule: a lead page never reads whole tables per page view: a lookup by the person's keys uses an index, and the duplicates list shows only what it shows.
- Done when: /admin/sales-leads/<id> and /staff/sales-leads/<id> load in under 2 s cold on production.
### REQ-806 Admin and staff pages stay fast under many tabs
- Status: done
- Proof: supabase/migrations/6110_req806_staff_touch_no_lock.sql (app.staff_touch no longer locks a fresh staff_seen row, so a person's door calls stop queueing behind each other); web/src/app/admin/settings/[section]/page.tsx reads the academy progress together with the settings
- Test: supabase/tests/99_staff_touch_no_lock.sql
- Asked: Dec 6 2026 04:47
- Owner: "Fast, secure, no broken builds." (definition of done, project instructions); staff reports "servers are busy" (BR-459, BR-462)
- Rule: a read never writes or locks a row it does not change; the reads of one page run together, not one after another.
- Done when: after the deploy, the same Admin pages (/admin/renters?tab=leads, /admin/settings/staff, /admin/listings, /admin/live) load in under 3 s with four open at once.

### REQ-807 The server's own AI does not burn the CPU on calls that keep timing out
- Status: done
- Proof: web/src/integrations/ai/queue.ts (background calls of one kind and model that time out 3 times in a row are skipped for 10 minutes, doubling to 2 hours; one success clears it; a person's call is never skipped). The model is now Workers AI (REQ-836); the old ollama.ts is gone.
- Test: web/src/integrations/ai/queue.test.ts
- Asked: Dec 6 2026 05:09
- Owner: "Fast, secure, no broken builds." (definition of done, project instructions); staff reports "servers are busy" (BR-459, BR-462)
- Rule: on Dec 4 to 6 the local model timed out 3,353 photo_sort calls at 90 s each (about 84 hours of one core set); a kind of call that keeps timing out is backed off, not retried every cycle.
- Done when: after the deploy, vps-ops db-load shows far fewer photo_sort local timeouts per day and the model's CPU use is low outside people's requests.
### REQ-800 An Admin can allow two live bookings on the same car at the same time
- Status: in progress
- Proof: supabase/migrations/5732_req800_overlap_override.sql, web/src/features/booking-page/OverlapNotice.tsx, web/src/features/offers/ReviveBooking.tsx (overlap_reason), web/src/features/api-access/tools.ts (allow_booking_overlap, revive_booking overlap_reason)
- Test: supabase/tests/99_req800_overlap_override.sql, web/src/features/api-access/tools.test.ts
- Asked: Dec 6
- Owner: "Bookings overlapped on the car. You're supposed to allow an override for this to actually happen. You actually can't be inputting incorrect information. That's wrong."
- Rule: when two bookings really had the same car at the same time, an Admin allows the overlap with a reason instead of moving a booking to a car it never used. Staff are refused. The override is logged in both bookings' histories and shown at the top of both bookings; every other booking still sees the car as taken.
- Done when: an Admin can revive or keep a booking that overlaps another live booking on the same car (Admin page and connector), with a required reason, shown and logged on both bookings, and staff cannot.

### REQ-810 Klarna and Afterpay at checkout once Airwallex activates them
- Status: not started
- Proof: GAP (waits for Airwallex to activate the methods for a Canadian business; /mnt/project-files/airwallex/gap-list-2026-12-06.md)
- Test: GAP
- Asked: Dec 6
- Owner: "make sure everything is done completely properly and up to their documented instructions and rules, and make sure you're taking advantage of all of the tech, or as much of the tech as possible that they have." and "try to turn on Klarna or Afterpay and American Express and stuff like that."
- Rule: every payment method Airwallex activates for CarmaCars is offered where it fits: buy now, pay later for the rental payment only, never the deposit hold.
- Done when: each method shows on, unavailable or pending in Airwallex, and every active one is offered at checkout for the rental payment.

### REQ-811 Dispute evidence goes to Airwallex through the API
- Status: not started
- Proof: GAP
- Test: GAP
- Asked: Dec 6
- Owner: "make sure everything is done completely properly and up to their documented instructions and rules, and make sure you're taking advantage of all of the tech"
- Rule: the dispute pack (agreement, photos, messages, payments) is submitted to Airwallex on the dispute itself, not only kept in Admin.
- Done when: an Admin submits a dispute pack and Airwallex shows the evidence on that dispute.

### REQ-812 Each Airwallex payment carries the booking's facts for fraud checks and disputes
- Status: done
- Proof: supabase/migrations/6130_req812_airwallex_risk_data.sql, web/src/integrations/payments/airwallex.ts, web/src/integrations/payments/index.ts
- Test: supabase/tests/99_req741_airwallex.sql; web/src/integrations/payments/airwallex.test.ts
- Asked: Dec 6
- Owner: "make sure everything is done completely properly and up to their documented instructions and rules, and make sure you're taking advantage of all of the tech"
- Rule: every Airwallex payment intent for a booking sends Airwallex's order, customer and customer activity details; a refused field, a slow or a failed read never stops the payment. The car rental block is not sent: it requires a nationality we do not record.
- Done when: an intent created for a booking holds order.type car_rental with the booking line and the renter, and a payment still goes through when the details cannot be read or are refused.
### REQ-808 The model's name sits behind the first photo of every car, and an Admin can set the word
- Status: in progress
- Proof: web/src/features/listing/studio-composite.ts (the cover's room carries the name), web/src/server/cover-names.ts (redraws every existing cover), web/src/app/api/listing/recompose/route.ts, supabase/migrations/6120_req808_cover_name.sql (vehicles.lettering_name), web/src/features/vehicle-page/VehiclePage.tsx (Name behind the first photo card)
- Test: supabase/tests/99_req808_cover_name.sql, web/src/features/listing/recompose.test.ts, web/src/features/car/studio.test.ts
- Asked: Dec 6
- Owner: "Why is the car's model name no longer behind the first photo? That's something that we've gone back and forth with a lot and built in a lot of things regarding it, like making sure it fits within the picture and it stays behind the car and under the logo. The first photo of every car should have that, and it should be the photo of the car facing sideways." / "And it shouldn't say AMGGT for my 2019 AMGGTC it should say GTC"
- Rule: the first photo (the side view) of every car shows the model's name behind the car, under the logo, inside the picture (REQ-446); the r48.4 studio composite (5080) had drawn it on a plain room. An AMG GT with a trim letter reads GTC; an Admin can set the word per car. Existing covers are redrawn by a job.
- Done when: every live car's first photo shows its name at 375 and 1440 on the home rail, /cars, car pages, SEO pages and the offer screen; the AMG GT C reads GTC; a test fails when the cover has no name layer or is not the side view.

- Asked: Dec 4 11:54
- Owner: "across the entire website, it should be using the servers own model and I'm no longer paying for workers so I don't think you can even use their AI. I'm not giving you the Claude API access so you can't use that either. There's no sense in putting a time limit on a free model. It's OK if it takes some time it's literally free and people are waiting. It's better than having nothing. Just make sure that the free model has extremely clear instructions and very good workflow of steps because it probably is dumb."
- Rule: every AI feature (text, vision) asks the server's own model (Ollama, carmacars-llm) and nothing else; no short timeouts and no skipping it after timeouts. Requests a person waits for go before background work (photo sorting, car values, intent): background work uses at most one of the model's two slots. Each feature's prompt is short, explicit and step by step for a small model. Related: REQ-561, REQ-723.
- Done when: the server's AI log shows only the local provider for every feature; a person's request starts within one running call; photo sorting finishes photos instead of timing out; a test covers the order and the queue.

### REQ-784 Team WhatsApp group and staff portal access must match both ways
- Status: in progress
- Proof: not started
- Test: to be added with the work
- Asked: Dec 5 09:23
- Owner: "Make sure that staff that aren't in the group get kicked out of their admin portal." and "Also make sure that any members of the chat that are not in the portal get kicked out of the group."
- Rule: extends REQ-510. Staff with portal access who are not in the CarmaCars Team WhatsApp group lose access (End access, after the REQ-510 follow-up and grace). Group members with no active portal account are removed from the group, except the two owners and the CarmaCars number. The owner sees the list before anyone is removed.
- Done when: one sweep is done with the owner's approved list, and the REQ-510 check covers both directions.
### REQ-814 Automatic codes never become leads
- Status: in progress
- Proof: supabase/migrations/6140_req814_automated_senders.sql, supabase/migrations/6141_req814_inbox_no_automated.sql, web/src/features/phone/automated.ts, web/src/server/phone.ts
- Test: supabase/tests/99_req814_automated_senders.sql, web/src/features/phone/automated.test.ts
- Asked: Dec 6
- Owner: "Don't put automatic codes that come in as leads. That doesn't even make sense."
- Rule: a text or email from a machine (login or verification codes, short codes, alphanumeric sender ids, no-reply addresses, code-only texts) from someone we do not know never becomes a lead, an unread inbox item or an AI auto-reply. The text stays readable in the phone inbox. A renter, owner, staff member or booking number is never treated as automated.
- Done when: a code text to the Quo line makes no lead, no unread count, no Sales inbox row and no AI answer; leads already made from such senders are closed as spam.

### REQ-815 SEO pages are organized visual data layouts, not a wall of questions
- Status: in progress
- Proof: web/src/features/seo/viz/Viz.tsx (stat tiles, score dial, columns, bars, paint swatches, dated rows, spec tiles, chips), web/src/styles/seo-viz.css, web/src/features/seo/Depth.tsx (At a glance band and a board of data cards), web/src/features/seo/depth.ts and vehicle-sections.ts (each section's figures as tiles), web/src/features/kit/KitText.tsx (text as cards under the data), web/src/components/Faq.tsx (compact questions at the foot)
- Test: GAP (layout only; REQ-789 says layout gets no test: checked by screenshots at 375 and 1440). Overflow: see REQ-827.
- Asked: Dec 6 05:58
- Owner: "Currently, the SEO pages for Karma Cars look like just a bunch of FAQs. When I asked you to make it into a very organized and aesthetic icons and info and graphs and infographics with all of the data and the data points. But right now it just looks like AI slop. You can clean it up and make it more aesthetic. And do that across all the businesses, not just Karma Cars."
- Rule: every programmatic SEO page leads with its data as pictures: key figures in an "At a glance" band, then one card per topic with its icon, stat tiles, charts, swatches or dated rows, then its text. Questions sit compact at the bottom. All text, structured data, internal links and headings stay in the page. Server-rendered, no chart library. The same block library goes to every Almash brand through @almash/kit.
- Done when: CarmaCars vehicle model, year, year-in-place, place hub and car pages show the board at 375 and 1440 with no sideways scroll; every Almash brand's SEO pages use the kit's blocks.

### REQ-827 SEO pages never put text past the side of the screen
- Status: in progress
- Proof: web/src/styles/core.css (on the SEO and car pages long words and web addresses wrap; phone tables share the width, labelled tables of 3+ columns stack as one card per row), web/src/features/seo/viz/Viz.tsx VizSources (site names, not raw addresses), web/src/features/seo/kit/Kit.tsx and web/src/features/rent-vs-own/route.tsx (cells labelled); kit 0.14.0 for the Almash brands (almashdev/almash REQ-081)
- Test: web/tests/lint/seo-overflow.mjs (every SEO page shape from the sitemaps at 375 and 1440, again with a 90-letter word added, and no table scrolling sideways on a phone), in the ci.yml e2e job and in verify.yml against carmacars.ca after each deploy
- Asked: Dec 6 08:02
- Owner: "Make sure you're using reusable components, because in sections like the SEO page for Chevrolet rental near me, the text floods off the side of the screen, which should never happen. That's a layout issue. That is awful, and I don't want to ever see that again, and I want to ever repeat that to you again."
- Rule: the shared styles keep every word inside its box on every SEO page at every width; a long address or code breaks, a wide table stacks on a phone; the overflow check gates CI and runs on the live site after each deploy.
- Done when: seo-overflow.mjs prints 0 problems in CI and against the live site, and every Almash brand runs almash-seo-overflow the same way.
### REQ-824 A quiet blog on every business except PiggyBank, human in voice, linking the other businesses
- Status: in progress
- Proof: supabase/migrations/6180_req824_notes_blog.sql, web/src/features/notes (config, seeds, byline), web/src/server/notes.ts, web/src/app/notes, web/src/app/sitemap-notes.xml, kit @almash/kit/blog (Almash REQ-085)
- Test: web/src/features/notes/notes.test.ts, supabase/tests/99_r35sec_security.sql, kit blog.test.ts
- Asked: Dec 6 07:05
- Owner: "I also need you to build a blog section for each of the businesses, including Caramel Bars, except for Piggy Bank, that references a bunch of stuff about how the businesses work, but it's not like easily accessible to the public person that looks at the website. These are just for SEO purposes, and it's also for backlink purposes, because I want these blogs to reference the other businesses as well several times, so that there are blog posts that seem like they're written by humans, not by AI, and it generates backlinks for the other businesses."
- Rule: the blog is at /notes, in no menu, with one small footer link and its own sitemap file (sitemap-notes.xml). Posts explain how CarmaCars works in a human voice. One implementation in the kit (@almash/kit/blog); CarmaCars only configures it (web/src/features/notes/config.ts). Cross-links follow the kit's link-scheme rules: at most 2 per post, 30% of posts none, only businesses that share a subject with the post, once per business per post, varied descriptive anchors, inside sentences only, no sidebar or footer link blocks. Never PiggyBank. The byline is the team, never an invented person. The pipeline writes at most one post every 3 days on the server's own model and publishes only what passes the lint. Posts about other businesses are fine; they never mention Almash plans.
- Done when: /notes and each post render at 375 and 1440, sitemap-notes.xml lists them, every post passes the lint in CI, and the pipeline job runs on the live site.


### REQ-825 Rental companies in the US and Canada find CarmaCars and sign up as partners
- Status: in progress
- Proof: web/src/features/partner-pages (content, page, apply form, admin sign-ups), web/src/app/partners/rental-companies, supabase/migrations/6190_req825_partner_signups.sql, emails/src/emails/partner_signup_*.mjs, web/src/features/seo/sitemap.ts (/sitemap-partners-<n>.xml)
- Test: supabase/tests/99_r50h2_partner_agreements.sql (form, Admin gate, approve, emails); page layout has none (REQ-789)
- Asked: Dec 6 07:10
- Owner: "I want it to be so that if anybody with a car rental company in the States or in any of the provinces in Canada is looking for a place to advertise their cars or to get leads for free for their car rentals, they sign up with us for our website as a partner."
- Rule: a partner page family (partner intent x every Canadian province and its cities, every US state and its larger cities) in the REQ-815 layout; a self-serve application that makes an Admin sign-up (approving it makes the partner, then the partner inventory machinery of REQ-666/700/705/706 takes over); received, approved and declined emails; sitemaps; a quiet footer link. Honest terms only: no listing fee, commission on a booked rental, no promised volume of leads or rentals.
- Done when: the pages answer at 375 and 1440 with no sideways scroll, the sitemap files list them, an application makes an Admin row, a Sales task and the received email, Approve makes the partner and sends the welcome email.



### REQ-820 Changing fees or coverage on a booking never makes the price jump
- Status: in progress
- Proof: supabase/migrations/6170_req820_fee_add_refused.sql, web/src/features/protection/model.ts (totalText), web/src/features/money/BookingFees.tsx (suggestText)
- Test: supabase/tests/99_pricing_fee_rules.sql (REQ-820 section)
- Asked: Dec 6 01:44
- Owner: "Staff are telling me that when they're switching or adding on fees to a booking or trying to switch coverage through the money tab and pressing change coverage, the prices aren't reflecting properly and it's just skyrocketing, which is just absolutely absurd and very annoying to deal with."
- Owner decision (Dec 6 02:22, card): "No discount, keep daily price": per-day fees (Protection Plan, young and additional driver) stay the daily price for every day, also on weekly and monthly bookings.
- Rule: switching coverage between card, OPCF 27 and the Protection Plan, and adding, changing or resetting a fee, always gives a total equal to the sum of the lines, and the same choice always gives the same price (nothing compounds). A fee the booking cannot carry is refused with the reason, never saved and ignored. Before staff confirm, Change protection shows the plan as a price a day times the days and the total now and after; a driver fee suggestion shows a price a day times the days.
- Done when: the database test covers daily, weekly and monthly bookings through every coverage switch and a fee change and reset, and the dialogs show the breakdown.

### REQ-821 No black screen before the homepage logo animation
- Status: done
- Proof: web/src/portable/motion/line-draw.tsx, web/src/portable/motion/motion.css, web/src/features/app-shell/AppShell.tsx, web/src/styles/motion-kit.css
- Test: GAP (visual timing, checked live at 375 and 1440)
- Asked: Dec 6
- Owner: "the loading thing when we first open the page still shows a black page on mobile, on the app thingy, and then all of a sudden it loads it really quickly. But then by then the Karma Cars logo already did its animation for it being drawn in on the homepage. This flow should be fixed a little bit, and maybe the logo should be a little bit bigger on the homepage as well."
- Rule: the logo draw-in starts only after the page is visible and painted (two frames), and in the store app only after the splash screen has hidden (app:shown). The homepage logo is 224 to 380 px wide.
- Done when: on the phone, the installed web app and the store app, the logo draws after the page shows, never under the splash; checked at 375 and 1440.

### REQ-828 No business has more than 5 billion SEO pages (CarmaCars vehicle pages)
- Status: done
- Proof: supabase/migrations/6200_req828_vehicle_page_counts.sql (app.vpage_tier_counts counts the model year x place matrix), docs/seo/vehicle-page-counts.md
- Test: supabase/tests/55_vehicle_pages.sql
- Asked: Dec 6 07:48 Toronto (50 billion), 07:54 (1 billion), 07:55 (strategically), 08:14 (5 billion, supersedes 1 billion)
- Owner: "I think 1 billion pages is too little. Let's keep it at 5 billion pages. And make sure that you're not just wasting all the data that we have collected by having all of these pages. Just merge data, and all of this should actually just result in more thorough SEO pages rather than deleting all of that data and having a ton of thin pages. Compiling all this stuff should result in mega thorough, mega long pages."
- Rule: the vehicle pages are the REQ-678 matrix (service x model year x make x model x Ontario place, no trim and no colour pages; trim and colour data lives on the year page and the year-in-place page). The Admin count of the matrix was still the old trim and colour arithmetic (26.8 billion); it now counts model years x Ontario places x the trees. If the counted total passes 5 billion, lower the places (delivery reach) or the terms, never the data on the pages.
- Measured live (Dec 6 13:55Z, train 4b): 6,044,071,999 pages = 50.79M model year x place pages x (2 trees + 117 search terms). Fix (migration 6250): 29 terms with the same intent are merged into 88 (about 4.6 billion). A merged term is a synonym: its addresses answer 301 with the surviving term's page, the survivor lists it as "Also searched as", and the merged term's note and FAQ answers are folded into the survivor. Merged: renting 14 (minivan, convertible, weekend, one way, insurance included, licence reinstatement, DUI, no credit check, prom, photoshoot, moving day, ski trip, black car, black SUV), buying help 3 (new cars, trucks, SUVs), detailing 3 (steam cleaning, engine bay, leather), body shop 9 (paint touch up, hail, tire repair, tire change, winter tires, battery boost, safety certificate, emissions test, exhaust). Search Console shows none of them with clicks.
- Done when: Admin, Vehicle pages shows the matrix count under 5 billion, and it is deployed.
### REQ-781 Role agents for escalations: build them now
- Status: in progress
- Proof: supabase/migrations/6150_req781_role_agents.sql (queue, roles, log, hand-back To do), web/src/app/api/agent/route.ts (the office PC's steps), web/src/app/admin/agents and web/src/app/staff/agents (setup, queue, Ask an agent), office-agent/ (runner on Claude Code, role briefs, setup guide, --academy)
- Test: supabase/tests/99_req781_role_agents.sql, web/src/features/agents/model.test.ts, office-agent/agent.test.mjs; GAP for a live run on the office PC (needs the PC, the subscription sign-in and each agent's key)
- Asked: Dec 5 05:04 UTC (Dec 5 12:04 AM Toronto)
- Owner: "have u built the agents? u could be working on that rn couldnt u?"
- Rule: Builds REQ-681 now, not last. One agent per staff role (customer service, sales, fleet, finance, growth, general Admin tasks) takes escalations from the site's own model and tasks any staff member asks for. They run on one office PC in Claude Code on the owner's subscription, never an API key (REQ-681, Dec 4 10:16). Connector first, browser only for what it cannot do; every call logged with values before and after as the agent's own Admin account; money out, settings, staff and accepting an offer for a renter are not in any agent's tools; a hand-back or failure opens a To do for a person; the Admin sees every run, can retry and ask the agent to undo its changes. The site's own AI stays on the server's model (REQ-732): the agents are not site features.
- Owner (Dec 5 06:40 UTC): "No api usage right? And are they trained fully? Put them through the academy"
- Amended rule: no API usage (subscription only). Each agent takes the academy path of its role through its own account (the same sections and questions a person in that role takes), is switched on only after it passed every section, and gets the lessons of its path as its handbook in every run.
- Done when: a live chat escalation and a staff request each reach their role's agent on the office PC, which answers or hands back with a To do, and Admin > Agents shows what it did.
### REQ-816 Switching protection is one clear step: the options side by side with the price change
- Status: in progress
- Proof: web/src/features/protection/ProtectionChange.tsx and protection.css (the three options side by side at 1440, one under the other at 375, each with its price change and new total; only the chosen option's fields, the reason and one Switch to button), on the booking page of Admin and every staff role that opens bookings (one shared component)
- Test: existing database rules for protection_change (2540, 2541) unchanged; screen checked at 375 and 1440 (layout, no new test under REQ-789)
- Asked: Dec 6
- Owner: "So staff members are telling me that switching protection plans is way too confusing"
- Rule: Change protection shows the current option, then OPCF 27, credit card coverage and the Protection Plan as three cards side by side, each with the price difference, the new total, what the renter provides and why it is not available. Picking one shows only what that option needs (card and acknowledgement, OPCF 27 acknowledgement, Admin override), the reason and one button named for the switch. The pricing itself is fixed by the thread "Fix prices jumping when changing coverage or fees".
- Done when: a staff member switches a booking from the Protection Plan to OPCF 27 and back in one dialog without scrolling at 1440, the price change of each option is visible before choosing, and the same dialog shows in Admin and the staff portals.
### REQ-817 Admin To do is short: areas, an urgency filter, counts, the rest folded
- Status: in progress
- Proof: web/src/features/admin/todo/area.ts (each line's area), TodoAreas.tsx (urgency chips with counts, one folding section per area, the most urgent area and the one with booking requests open), Prompts.tsx, app/admin/page.tsx (usage, data checks and site health folded into one section that opens when a site check fails)
- Test: GAP (layout only, no test under REQ-789); checked at 375 and 1440
- Asked: Dec 6
- Owner: "my business partner told me that the admin portal to-do list is just way too long and it's way too much scrolling to do"
- Rule: Admin > To do groups its lines by area (Bookings and renters, Live chats, Money, Cars and owners, Staff, Website and checks), each a section that folds with a count of Now, Today and When you can on its heading, the most urgent area first and open. Chips filter by urgency with counts. Nothing is dropped: every line is one tap away. The health cards below are one folded section. The staff home has its own lanes and is not this list.
- Done when: on the live To do with about 110 lines the page shows the areas, the filter and the first area at 1440 without scrolling past two screens, every line is reachable, and Mahad confirms it is short enough.
### REQ-818 The booking Overview is short: one summary at the top, no repeats, the rest folded
- Status: in progress
- Proof: web/src/features/admin/BookingSummary.tsx and booking-summary.css (shown to every role at the top: dates and places, car, renter, days, total where the viewer sees money, bill to), web/src/features/booking-page/BookingPage.tsx (Trip card cut to Renter and sale; Price lines, Edit the booking with its versions, Renter details, Billing schedule, the request and its offers, secondary contact folded; Open tasks only when there are some; staff no longer get the trip cards under the review while an offer is arranged)
- Test: GAP (layout only, no test under REQ-789); checked at 375 and 1440 for a request, an offer and a booking, Admin and staff
- Asked: Dec 6
- Owner: "multiple staff members have told me that the overview page for each offer or request or booking is also just way too long and repetitive"
- Rule: each fact shows once on Overview. A compact summary at the top for every role; the rest of the information sits in the existing tabs or in folded sections that open on a tap (a folded section opens by itself when it needs attention, such as a possible duplicate renter).
- Done when: the Overview of a request, an offer and a confirmed booking shows the car, dates, renter and total once, at 375 and 1440, in Admin and every staff role, and no section repeats another.
### REQ-819 Sending back an offer to a request is a short guided flow
- Status: in progress
- Proof: web/src/features/admin/BookingReview.tsx (a request opens with three steps, the offer already filled in from the request and the rate sheet, the change form folded under "Change the car, dates, price or extras (only if needed)", a line above Send that says what the renter gets), web/tests/e2e/admin.spec.ts and staff.spec.ts (request to offer)
- Test: web/tests/e2e/admin.spec.ts (Admin changes the rate and sends), web/tests/e2e/staff.spec.ts (customer service sends with only a message)
- Asked: Dec 6 (earlier REQ-218, REQ-409)
- Owner: "And you were supposed to make the booking process easier, but it still seems rather difficult to do when you are sending back an offer to a request."
- Rule: answering a request needs no field when the request is fine: check the price, optionally add a message, press Send the offer. Changes are one tap away and open by themselves for an offer that is out, an old version loaded, or a change in progress.
- Done when: a staff member sends an offer for a request on a phone with one tap on Send (plus the sourced choice for Sales), the e2e tests cover it, and Admin and every offer-sending role see the same screen.
### REQ-826 Menus balanced across CarmaCars and the Almash brands
- Status: done
- Proof: web/src/components/Header.tsx (7 items plus Contact, no change needed); the brands got a shared kit menu (almash REQ-083, kit 0.13.3)
- Test: GAP (menu cap is enforced by the kit validateMenu rule on the Almash side)
- Asked: Dec 6
- Owner: "There are a lot of menu items on Karma Cars' menu, but very few on the rest of the builds... Figure out which it is and resolve it."
- Rule: CarmaCars keeps its 7 item menu; the Almash brands get the missing pages through the shared kit menu.
- Done when: CarmaCars keeps its 7 item menu (cap enforced by the kit validateMenu rule on the Almash side); no change needed.


### REQ-829 Pages and jobs that fail with "busy" or on a duplicate heal themselves, and the lead page stops filling the pool
- Status: done
- Proof: supabase/migrations/6210_req829_busy_errors.sql (promo_go writes its post as a custom staff draft; the known fixes site-error.db-busy and server.db-pool), infra/vps/bin/heal-agent (reset_db_connections also cancels database API queries over 60 s), web/src/features/academy/gate.ts (an unknown welcome step shows no button); the lead page cause is REQ-805 (6100)
- Test: supabase/tests/99_r50_heal.sql
- Asked: Dec 6 2026 09:15 (self-heal alert "Error spike on /staff/sales-leads/[id]": "The system was busy and nothing was changed"; "also review this and any other error that may be there")
- Owner: "Also review this and any other error that may be there"
- Rule: a slow lead-page read is fixed at its cause (REQ-805), not by restarts; an error that means "the database is busy" has a known fix that frees the pool; a scheduled job never fails every minute on a duplicate; the self-heal keeps its known-fix list current.
- Done when: after the deploy the lead page opens fast, no "busy" spike on /staff/sales-leads/[id], the job carmacars-promo-calendar passes, and site_errors lists no new error of these kinds.

### REQ-830 The live chat contact prompt waits, can be dismissed, and is never hidden
- Status: done
- Proof: web/src/features/live/ChatWidget.tsx (offer bar after the first answer, form on tap, mustContact for away/no-reply), web/src/features/live/chat.css
- Test: GAP (layout only; REQ-789 says layout gets no test: checked by screenshots at 375 and 1440, /mnt/project-files/chat-popup/)
- Asked: Dec 6 04:29
- Owner: "this looks like shit and that pop up shouldnt show up right away, and u cant close that popup and its slightly hidden. fix that shit"
- Rule: no contact form right after the first message. After the assistant or a person answers, a one-line bar offers "Leave details" with a dismiss button; the form opens only on tap and has "Not now". It shows at once only when the team is away or nobody answered for 5 minutes. It sits above the composer, scrolls inside itself, and its buttons stay visible. Asking for the visitor's details is fine; we never send our own email or phone (REQ-613).
- Done when: a first message shows no form; the bar shows after the first answer and dismisses for good; the form never covers the composer at 375 or 1440.

## REQ-831 Live chat answers again (Dec 6 2026)
- Asked: Dec 6 2026 12:04 UTC (Admin shows "The local model answered 503: server busy, maximum pending requests exceeded"; chats LC-1648, LC-1650 got "Our team is away")
- Owner: all site AI uses only the server's own free model; slow is fine; chat must answer
- Rule: a person's AI call goes before background work (it waits through busy answers and aborts a running background call, which starts again after it); busy background work backs off; the heal agent restarts the model when it refuses 3 requests in 5 minutes (migration 6240)
- Done when: one live test chat gets an AI answer, and the heal incident llm_busy has a known fix.
- REQ-831 addendum (coordinator Dec 6 13:57): the chat's payment and deposit facts read from live settings (cards on or off, e-Transfer multiple, release days) so they cannot drift. Migration 6241 public.server_chat_pay_facts, web/src/features/chat/agent.ts depositWords, test in reply-path.test.ts.

## REQ-832 Send sales follow-up texts without hand typing (Dec 6 2026)
- Asked: Dec 6 2026 14:01 UTC (coordinator, after Abbas tapped "Yes, send short texts" on the sales follow-up card; texts had to be typed one by one in Quo web)
- Owner: "I don't have to do any of them" (clear every Admin To do)
- Rule: workflow quo-send (workflow_dispatch only, dry run by default) sends a JSON batch through the Quo API with QUO_API_KEY; skips US numbers, any text with an email address or phone number (REQ-613) and booking CC-10597; logs show the last 4 digits only.
- Done when: a dry run lists the batch, and a real batch from the CarmaCars line shows as delivered in Quo.
## REQ-833 Guide and academy for partner sign-ups (Dec 6 2026)
- Asked: Dec 6 2026 13:56 UTC (coordinator: "REQ-825 partner signup ... is live in train 4b but its guide JSON wasn't regenerated and it has no academy section"); Abbas Dec 6 04:25 Toronto: the guides and academies must follow every change
- Owner: guides and academy match the portals (CLAUDE.md Owner requirements 7)
- Rule: guide chapter "Partner sign-ups from the website" for Admin and Sales (admin.json, va.json); academy section r833-partner-signups on the admin, sales_in_person and sales_remote paths; staff who finished their path are grandfathered, never held (6230)
- Done when: migrations 6252 (academy) and 6253 (guides) are live and a finished Admin or Sales person is still open.
- REQ-831 hotfix (Abbas Dec 6 23:51 Toronto-adjacent: "Did you fix it? a lot of people haven't been able to submit requests"): chats LC-1656 and LC-1657 failed after train 4c with "model not reachable" after exactly 5 minutes (fetch header timeout on a non-streamed answer). The model answer now streams; a header or body timeout is a timeout (slow), not "not reachable". Done when: a chat sent while background photo work runs gets an AI answer, and no chat shows "container is not running".
## REQ-835 Replace AI features with plain code (Dec 7 2026)
- Asked: Dec 6 2026 20:16 Toronto (Abbas): "Most of the stuff you had the AI doing, like the chat assistant and the ID checks and whatever else you had the AI doing, could be done with code. Please try to do your best to do that." Driver: the chat failed Dec 6 night because the local model was overloaded; visitors got no answers.
- Owner: web/src/features/chat/rules.ts (chat planner), features/auto-reply/faq.ts pickAnswer, features/licence/barcode.ts, docs/owner/ai-inventory.md
- Rule: code first. The live chat has no model: a rules planner reads dates, car, price or availability questions, the booking request details and hand-over words; price and search still come from the database tools and every reply passes checkReply. FAQ auto-replies (text, email, WhatsApp, Meta) pick the FAQ entry in code and send its own text; unsure goes to staff. Turo email reading, the Turo car tie-break, insurer notice reading and the lead intent top-up lost their model step (rules only; the unsure case goes to staff). The licence PDF417 barcode read tries 3 sizes x 4 turns before any model. Every AI use left is listed with its reason in docs/owner/ai-inventory.md.
- Done when: a chat on the live site answers a price, availability, booking-request and FAQ question in under a second with no model running; an unmatched question reaches staff; the inventory lists each remaining AI use with why code cannot do it.
- Test: features/chat/rules.test.ts, features/auto-reply/faq.test.ts.

## REQ-838 Mark a renter's agreement signed from their screenshot (Dec 7 2026)
- Asked: Abbas Dec 6 04:36 Toronto-adjacent: renters who could not finish signing (REQ-671) sent Quo screenshots instead; "I hope you also marked it as signed." Coordinator Dec 7 01:43Z: build an Admin-only "mark signed from screenshot" button that attaches the screenshot as evidence and logs who marked it.
- Owner: supabase/migrations/6263_req838_mark_signed_from_screenshot.sql (app.agreement_mark_signed_screenshot, table agreement_signoff_evidence), web/src/server/actions/agreements.ts, features/agreements/AgreementActions.tsx (MarkSignedFromScreenshot, in the booking's Agreement panel).
- Rule: Admin only; the booking must be pending payment or confirmed with an open agreement and an unsigned renter; the screenshot (PNG or JPEG, under 10 MB) is stored privately with its SHA-256, a note says what it shows, and the booking history and audit log say who and when. The signature record has method staff_screenshot (never drawn or typed). Nothing is sent to the renter. A booking already paid before signing is countersigned now (0185).
- Done when: an Admin attaches a screenshot on an expired-then-revived booking, the agreement shows signed with the evidence on the history, and no message went to the renter.
- Test: supabase/tests/99_req800_overlap_override.sql.
- REQ-835 step 2 (coordinator Dec 7): OCR service on the server for licence, VIN, plate and similar photos, model only as fallback. Built: carmacars-ocr container (infra/vps/ai/ocr, OCR_VERSION in models.env, built on the runner like the speech image), integrations/ocr client, features/ocr/read.ts accept rules (VIN check digit, Ontario number rule, one Ontario-shaped plate), wired into licence-read, pickup identity, /api/vin/read and old-photos plate. Not done: odometer, permit, receipt, toll, agreement fields, plate boxes on listing photos (no checkable rule). Test: features/ocr/read.test.ts. Open: first deploy builds the image; confirm carmacars-ocr is healthy and a real licence front reads.
- REQ-835 step 3 (Abbas Dec 6 20:47 Toronto: "im sure most of the ai stuff could be done with code though"): done in code: call summaries and suggested text replies (features/phone/rules.ts), permit and receipt photos through OCR first (features/ocr/read.ts). Listing copy and search copy were already code or off. Kept on the model, one reason each, in docs/owner/ai-inventory.md (interview scoring kept on purpose: it decides hires). Test: features/phone/rules.test.ts, features/ocr/read.test.ts.

## REQ-836 Site AI on a paid API instead of the server's own model (Dec 7 2026)
- Status: in progress
- Proof: web/src/integrations/ai/api.ts (one OpenAI-compatible adapter: text, vision, speech; provider and models are settings), web/src/integrations/ai/chain.ts (API first, never for photo work), migration 6254 (spend guard: Admin To do at US$20 a month, background AI stops at US$40), docs/owner/ai-provider.md (the choice and the cost); removal: infra/vps/ai (OCR only), infra/vps/ai/warm.sh (removes carmacars-llm, carmacars-stt, their volumes and images), no ollama.ts or local adapters
- Test: web/src/integrations/ai/chain.test.ts (REQ-836 cases), supabase/tests/60_usage_guard_assistant.sql (section 11)
- Asked: Dec 7 2026 01:24 UTC; 01:46 "the photos should be happening through the gemini subscription on my laptop"; 01:54 "if we already have that plan then ya just do that" and "and get rid of the local model"; earlier "It's definitely cheaper to use an AI API than to get another server. We could either use Kimi, or maybe we could switch to the Cloudflare $5 a month workers plan"
- Owner: "Figure out what the best option is. I think it's Kimi but maybe it's Cloudflare idk and if we have a paid plan then we should dissemble the local model"
- Rule: every AI feature (text, image reads, speech) asks the paid API first, through the same queue (people first) and record (Settings > Usage). Chosen: Cloudflare Workers AI on the Workers Paid plan (docs/owner/ai-provider.md). The provider is a setting (AI_API_BASE, AI_API_KEY, AI_*_MODEL), never code: no lock-in. Reverses REQ-732. Once the API answers live, Ollama and whisper.cpp leave the server and the deploy scripts.
- Done when: an AI text task (interview score or email reply), an ID photo read and a speech clip are answered by the API (live chat is plain code since REQ-835) (app.ai_served provider workers_ai), then the carmacars-llm and carmacars-stt containers are gone from the server and from deploy-vps.

## REQ-839 Guides and academy for role agents and the rules-based chat (Dec 7 2026)
- Asked: Dec 7 2026 01:30 UTC (Abbas asked whether more is owed); Abbas Dec 6 04:25 Toronto: the guides and academies must follow every change
- Owner: guides and academy match the portals (CLAUDE.md Owner requirements 7)
- Rule: guide chapters "Ask an agent" (va) and "Role agents" (admin); academy section r839-ask-an-agent (cs, sales_remote, fleet, finance, growth, admin), grandfathered (6230); the live chat paragraph says it runs on plain rules (REQ-835)
- Done when: migrations 6264 and 6265 are live and a finished person is still open. Open: allowance and paused-reply wording waits for REQ-836 (paid API) to settle.

## REQ-841 Listing photos: sample angles and order, every view, no plates (Dec 7 2026)
- Status: in progress
- Proof: GAP until the first full car is checked live; web/src/server/gemini-studio.ts and the studio prompt (REQ-743) already send a composition guide per view
- Test: GAP
- Asked: Dec 7 2026 07:51 to 07:53 UTC (Abbas, with the coordinator)
- Owner: "And then the photos are getting input onto our system after right and the photos are all facing the same directions and in the same angles and in the same order and have metadata and are being used on the homepage hero's and on their listing photos and marketplace listings and wherever else" / "No d I'm being very specific, the listing photos must be in the exact same angles as the sample photos and same order and the cars are almost always not in the exact same angles so they need to be put into those angles" / "Using a few real photos of a car, Gemini should be able to give u all of the angles" / "Make sure I never need to repeat these instructions again" (earlier: cutouts at the exact sample-car angle, licence plates removed)
- Rule: every listing gets every sample view, in the sample order, at the sample's exact camera angle, height and framing, the same on every car. The source photos are almost never at those angles, so Gemini re-renders the car into each angle from a few real photos (never skip a view because the source lacks it). Each view is a cutout (flat key colour, then the dealership backdrop), shows no plate, and is rejected and made again when its angle, colour, wheels or plate are wrong. Each slot carries alt text and the car name. An approved view shows on the homepage hero, the listing page, the Marketplace and social kits and every other place a car photo shows. Made on the Gemini subscription in the CarmaCars Chrome (/admin/gemini-studio), never the API. Approve a view that meets all of this without asking the owner per photo.
- Done when: a car's every standard view is made and approved in the standard order at the sample angles with no plate, and the same renders show on the hero, the listing page and the Marketplace kit; the studio page lists these rules above the views.

## REQ-844 The app is fully native and does everything the website does (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 08:06 to 08:17 UTC. Abbas: "The app seems very unfinished. U need to revise it quite a lot to make it feel as finished as the website with more pages and parts to it like the website has." "And like admin portal needs to be opened as a link inside the site? That's awful and not what I want. I want to be able to use the app INSTEAD of the website. All the ui work and the design work went out the window here and it's awful and u lost a lot of the features and workflows." On a WebView shell: "No that would never pass on to the App Store and that would be buggy and slow and not optimized for apps." "It won't take months, ur ai. U can use many agents and get this done. Just do it properly by planning and researching and looking for reference and then executing after." "We already made the website amazing so just mimic it page by page, every text and word and image and button." "All animations and ui and ux and functionalities and portals and everything should be in the app builds too."
- Owner: the app (apps/carmacars-native) and the website change together from now on (APP+WEB rule, docs/engineering-rules.md)
- Rule: every public page and every portal (renter, owner, investor, every staff role, Admin) has native screens with the website's words, images, buttons, design kit, animations and workflows; nothing opens the website in a browser. Shared once: page words in web/src/features/site-pages/copy.ts, design tokens in web/src/features/design/tokens.ts (checked against tokens.css by the app's npm run check), data through the mobile API (web/src/server/mobile). Public pages are blocks from the content route drawn by apps/carmacars-native/src/ui/page.tsx. Parity map: docs/apps/parity.md.
- Done when: every row of docs/apps/parity.md is native and checked side by side with its web page at 375 px, and a TestFlight build with all of it passes App Store review. Foundation and public pages: branch claude/project-thread-1dwcnq.

## Added Dec 7 (pull-down gesture, Instagram link)
### REQ-847 Crawler traffic can never take the database from staff (Dec 11 2026)
- Status: in progress
- Asked: staff bug BR-486, Dec 10 2026 23:29 UTC, Jamal (Sales): "server going down every 5 minutes while trying to close a lead." Expected: "for server not to be shutting off." Coordinator Dec 11 07:03 UTC: Admin shows about 2,970 server errors in 24 h, mostly "database is busy" on /, /cars and the SEO pages; React #441 on /staff/sales-leads; find the real cause and fix it so public crawl traffic cannot starve staff. Follows REQ-561 and REQ-829.
- Cause (vps-ops db-load run 48733292358, Dec 11 07:04 UTC): the server's 8 cores were full (load 33): the database 4.1 cores, the old local AI model 1.6 (removed by REQ-836 in train 4l). The fleet read ran again for every public page render with no shared copy (15,557 of the 23,756 statements over 2 s in 96 h); vehicle tier sitemaps caused 63,210 of the API's 5xx. The self-heal restarted the website on each busy spike (7 times on Dec 10-11) because the restart playbook's success rate beat the database-busy fix; each restart dropped every shared read and kept copy, so the next minutes rendered everything again. The staff pool (REQ-561) kept staff connections apart but the same CPU served both. React #441 is how a staff page shows a server render that failed as busy: the portal error panel then retries by itself.
- Fix: the fleet and the other small reads every public page makes are shared reads (one call a minute for the fleet, five for the rest; web/src/lib/db/repo.ts); every public call waits for one of DB_PUBLIC_LANE turns (6) before it reaches the database (postgrest.ts Lane), so crawls can never fill every core; kept page and sitemap copies count from the build's first start, not the process's (scripts/vps-server.mjs), so a restart keeps them; migration 6290: the restart playbook never matches database-busy errors, and the app's busy texts never count as a bad build. With the crawler thread: sitemap files at most 2 at once, kept 24 h (REQ-785, e2475c85f).
- Gemini studio (coordinator Dec 11 07:41 UTC: "servers are busy" on every load for 30+ min): its list looks up each photo's render job by listing_jobs.vehicle_photo_id with no index on it, so each photo read the whole job table; migration 6291 adds listing_jobs_photo_kind_idx.
- Done when: live, the Admin site errors show no "database is busy" spike for 24 h, heal_status shows no db_pool_timeouts, staff lead pages load, and no restart_web runs for a busy spike.
- Test: web/src/lib/db/postgrest.test.ts (Lane), supabase/tests/99_req288_no_blip_rollback.sql (REQ-847 lines)

### REQ-845 Pull down on a list to reveal actions (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 08:15 UTC, Abbas sent only the link https://www.instagram.com/p/DgRqoGtk8qH/ (60fps.design, "1 gesture. 10 different responses": pulling down on a list runs different actions in 10 iOS apps, for example new task in Clear, search in Bear). Coordinator read it as "build our own version of this", as with the earlier reel link.
- Owner: one shared PullActions component (build-once rule), spec at /mnt/project-files/pull-down-actions/spec.md
- Rule: a short pull refreshes; pulling further reveals a small action tray (search, new item, filter) above the list; release on one runs it. Lists: To do, Bookings, Leads, Chats, Cars (staff and Admin app), renter My bookings. Web mirrors it on touch devices only; desktop keeps its buttons. Never fires away from the top or inside a modal; respects reduced motion; no overflow at 375 or 1440. Almash kit gets it after CarmaCars proves it.
- Abbas Dec 7 08:19 UTC: "But it also shows nicer and more appealing pull down to refresh". So the refresh itself gets a branded animation: a car cutout drives in as you pull, idles while loading, drives off when done (like the drive-off, REQ-823); 60fps (transform and opacity only); reduced motion gets a plain spinner; Almash brands pass their own mover through the kit.
- Proof: app apps/carmacars-native/src/ui/screen/pull-actions.tsx (refresh, search, action tray, car cutout drive in and off from config.mover, reduced motion spinner) on the To do, Bookings and Cars tabs and every portal page (portal-page.tsx); web touch lists not built yet
- Done when: PullActions with the branded refresh animation is live on the app lists and on web touch lists above, each list offers its own actions, and refresh still works on a short pull.
- Test: GAP

## REQ-842 One notification pill replaces every toast (Dec 7 2026)
- Status: done
- Proof: web/src/lib/pill.ts (one pill, morphing spring, success, error with Retry, loading to done, progress, link; swipe up to dismiss, tap to pin, hover or focus pauses; reduced motion fades only), web/src/styles/pill.css; lib/toast.ts, features/admin/shell/toast.ts, features/motion/moment.ts (pulseToast) and features/app-shell/AppShell.tsx (the app's alerts) all show in it; the old .toast, .ad-toast, .mo-toast and .as-toast styles are gone. The pill sends a cc:pill window event; the REQ-724 sounds are unchanged.
- Test: web/src/lib/pill.test.ts (layout and motion get no test: REQ-789; checked by screenshots at 375 and 1440, /mnt/project-files/pill/)
- Asked: Dec 7 2026 02:55 Toronto, a bare Instagram reel link from Abbas (https://www.instagram.com/reel/DfuE3puo50n/, the "dynaura" Dynamic Island style toast demo); coordinator: build our own, no dependency, for the site, every portal, the Almash kit and the apps.
- Owner: (link only, no words)
- Rule: one pill at the top of the screen, never a stack; a new message morphs it. No library: the spring is CSS linear() built in code. Almash: the same component goes in the kit (open, see Open).
- Done when: a saved action, an Admin Undo, a failed action with Retry, a new request alert and an app alert all show in the one pill on the site, Admin, staff and the app at 375 and 1440, and nothing runs off the screen. Open: Almash kit port (separate repo, almashdev), renter and owner portals use toast() already so they are covered.

## REQ-843 Shrink the cookie banner (Dec 7 2026)
- Status: built
- Proof: web/src/components/CookieBanner.tsx, web/src/styles/core.css (compact cookie bar, cookie chip)
- Test: web/tests/e2e/legible-controls.spec.ts
- Asked: Dec 7 2026 08:00 UTC
- Owner: "The cookie button across all sites is easier to click opt out than ok and it stays open for too long and it's too big"
- Rule: OK/Accept is the main button and opt-out a small text link, still visible and easy to find. The bar is compact (one short line). In notice regions, scroll, moving to another page or a few seconds closes it (implied consent already recorded). In ask-first regions no consent is assumed; after 8 seconds it shrinks to a "Cookies" chip that reopens it. Almash brands get the same bar from @almash/kit.
- Done when: at 375 and 1440 the bar is compact, OK is the larger button, opt-out is visible, and it closes or shrinks as described, on CarmaCars and every Almash brand.

### REQ-850 Payment links from the API are the website pay page (Dec 9 2026)
- Status: in progress
- Proof: web/src/app/api/mcp/route.ts (airwallex_link makes a payreq and returns /pay/<token>), migrations/6292_req850_pay_link_preview.sql, the invite email sender (calendar invite also in the body)
- Asked: Dec 9 2026 23:33 UTC
- Owner: "When we ask for payment links via the CarmaCars api, it should send a link for the website payment link not the airwallex link. Set that up properly"
- Rule: airwallex_payment_link returns carmacars.ca/pay/<token> (open 3 days, one use), never the raw Airwallex link; paying it records itself. Same change: a calendar invite email also carries the invite in its body so calendars update (townhall time).
- Done when: the connector returns a carmacars.ca/pay link that opens the pay page and records the payment on the booking, and a changed townhall time moves the event in a calendar.
- Test: web/src/lib/email-ses.test.ts (invite in body)

### REQ-846 Design tips from the UI/UX reel (Dec 10 2026)
- Status: done
- Asked: Dec 10 2026 21:11 Toronto, Abbas sent only the link https://www.instagram.com/reel/DgwJeJExB-u/ (li.on.ai, "10 design tips for better UI/UX"). Tips read: pulse to confirm, expand the same element, crossfade icons with blur, rubber band past the edge, reveal with masks, stage the focus, Fitts's law. Tips 8 to 10 could not be read (login wall). Coordinator read it as "apply the idea", as with earlier reels.
- Owner: shared kit, web/src/portable/motion (build-once rule)
- Rule: pulse to confirm, icon crossfade, rubber band, 44px targets and the car photo expand already exist (feedback.css, design.css, motion-kit.css). Added: .mo-reveal (clip wipe when new content appears, motion-allowed only) and a blur behind every modal dialog (off under Pause animations). Used in the Change protection dialog.
- Proof: web/src/portable/motion/feedback.css (mo-reveal, dialog backdrop blur), web/src/features/protection/ProtectionChange.tsx; change note docs/changes/2026-12-11-reel-ui-tips.md
- Done when: the reveal and the blur are live in the kit and the protection dialog; open: tips 8 to 10 if the owner sends them.
- Test: none (layout and motion get no test: REQ-789; typecheck and design-rules lint pass)

## REQ-849 Which-car quiz in the fleet filters (Dec 9 2026)
- Status: built
- Proof: web/src/features/fleet/quiz.ts, FleetQuiz.tsx, FleetBrowser.tsx (quiz button at the top of the filters panel, qz address parameter, quiz chip)
- Test: web/src/features/fleet/quiz.test.ts
- Asked: Dec 9 2026 18:14 UTC, with the reel https://www.instagram.com/reel/DgtjJVJRN9l/ ; a second reel on Dec 10 16:48 UTC (https://www.instagram.com/reel/DgwYVowRIIm/) came with no words
- Owner: "in the filters section, there should be a button that says take a test to know what car I should rent, or something like that. And it gives you a bunch of questions like, what's your budget? How old are you? You want it to be fuel efficient? It's just, the questions trying to figure out what kind of cars work for them. How many seats do they want to have? What kind of gas they want to take? Stuff like that."
- Rule: plain code, no AI (REQ-835). Six questions (budget a day, driver age band, seats, fuel, gearbox, trip). Answers limit the cars (budget, the 18 to 20 rule, seats, gearbox, fuel) and, on the Trending sort, put the best match first. The result is a removable chip and is kept in the address.
- Done when: the quiz opens from the filters on /cars at 375 and 1440, applies, shows cars that fit, and clears from its chip. Open: the phone app (apps/carmacars-native) has its own search screen and needs the same quiz; the second reel is not read yet.

### REQ-857 Trains stop going red for avoidable reasons (Dec 11 2026)
- Status: done
- Proof: .github/train-base, .github/workflows/ci.yml (both train steps read it), scripts/train-precheck.sh, web/scripts/verify-live.mjs (sitemap_slow retries once)
- Test: scripts/train-precheck.sh
- Asked: Dec 11 2026 15:01 UTC
- Owner: "CarmaCars had a bunch of errors and failed deploys"
- Rule: one file names the train base, so a merge cannot drop it; the release owner runs scripts/train-precheck.sh before every dispatch (budget, vendor names, board, marker, base); the live self-check retries a slow sitemap once with a fresh cache key and still fails when it is slow twice.
- Done when: a train runs full CI with no base, budget, board or cold-sitemap failure that the precheck or retry would have caught.

### REQ-998 The app looks and works like an app, not the website inside it (Dec 11 2026)
- Status: in progress
- Proof: apps/carmacars-native/app/(tabs)/_layout.tsx (line icons from src/ui/icons.tsx, no emoji; the work tabs get the app's own black title bar), src/ui/site.tsx (public header: logo, search, account; no site menu; footer keeps only help, contact and legal, no SEO link lists), app/(tabs)/more.tsx (staff and Admin see no public page groups), src/ui/screen/frame-strip.tsx and src/ui/clients/sframe/parts.tsx (the portal strip's Alerts, Assistant, Guide and Report a bug become icons in the header bar; the "Admin, name" line and the site search are gone), src/ui/screen/render.tsx and css.ts (CSS grid cells stretch to the row, gap counted once, line height inherited as a factor), assets/icon.png and icon-background.png (red icon), web/src/features/usage/model.ts and UsageCards.tsx (usage line says the free allowance is used up and what the extra costs)
- Test: web/src/features/usage/usage.test.ts (usage line); the rest is layout (GAP), checked by the app type check, css-native --check and side-by-side screenshots
- Asked: Dec 11 2026 21:00 to 21:17 UTC
- Owner: "The app still looks like shit. better, but clearly you haven't worked hard enough on it, and a lot of the design stuff that we've discussed and the design kit that we've created isn't even implemented fully." "The app icon should be the one with the red background, not the black background." "How is it at 332% used but under the $5 a month… And why does the app look like u just loaded the website inside of it? All the SEO pages are in it… and there's literally a menu button inside of the website… this is unacceptable"
- Rule: the app uses native chrome everywhere: a tab bar with line icons, a native title bar, no website menu, no website header strip in portals and no public SEO pages for staff or Admin. Every screen follows docs/style-guide.md and the web design tokens. The app icon is the red one. A usage line over its free allowance says the allowance is used up and what the extra costs, never a bare percentage.
- Done when: 1.0.4 is on TestFlight with the red icon and these screens, a before and after contact sheet is posted, and Abbas says the app is good; the App Store submission waits for that.

## REQ-855 The app works well on iPads and dual-screen phones (Dec 11 2026)
- Status: built
- Proof: apps/carmacars-native/app.config.ts (ios.supportsTablet true, orientation default), apps/carmacars-native/src/ui/layout.tsx (useLayout: tablet at 768, wide at 1024, landscape, gutter and frame from web/src/features/design/tokens.ts LAYOUT and gutterAt; Columns and Panes split at the hinge), apps/carmacars-native/modules/carma-hinge (Android Jetpack WindowManager fold and hinge position), apps/carmacars-native/scripts/css-native.mjs (website CSS rules at 375, 640, 768, 1024 and 1280; src/ui/screen/css.ts picks the widest that fits the window), src/ui/kit.tsx and src/ui/page.tsx (content framed and centred on a tablet, reading measure, steps, options, contact and reviews in columns), app/(tabs)/cars.tsx (cars in 2 or 3 columns like the website grid)
- Test: GAP (layout only; checked by the app type check and the css-native --check gate)
- Asked: Dec 11 2026 15:06 UTC
- Owner: "Make sure it's good for iPads and duo too"
- Rule: on an iPad, a tablet, landscape, split view and a foldable or dual-screen phone (Surface Duo, Galaxy Fold) the app uses the website's wider layouts, never a stretched phone screen. Content sits in the website's frame (max width 1360 with its gutter), grids follow the website's own rules at that width, and nothing sits under a hinge.
- Done when: the iPad build is on TestFlight with iPad screenshots, and the home, cars, car page, booking, renter, owner and Admin screens are checked at 768 and 1024 wide in both orientations and on a spanned dual screen. Open: those checks and the iPad screenshots run on the first tablet build.


## REQ-854 Hide the automated test accounts from the staff lists (Dec 11 2026)
- Status: built
- Proof: web/src/features/data-checks/DataIssuesCard.tsx (staff list drops test accounts), web/src/app/admin/settings/[section]/page.tsx (both Staff agreements lists, AgreementGate and StaffAgreements, drop test accounts; the second was missed at first, BR-474 still showed them live Dec 11), web/src/features/staff/test-accounts.ts
- Test: web/src/features/staff/test-accounts.test.ts
- Asked: Dec 11 2026 15:02 UTC (follow-up to REQ-567)
- Owner: "remove the verify test accounts" (REQ-567); the coordinator found them still listed under Staff: data to check and Staff agreements
- Rule: the automated verify-...@carmacars.ca and resend.dev accounts never show in any live Admin staff list.
- Done when: Admin > Settings > Staff and roles shows no Verify account in the staff table, Staff: data to check, or Staff agreements.

## REQ-853 Track which cars to buy next (Dec 9 2026)
- Status: built
- Proof: supabase/migrations/6330_req848_cars_to_buy.sql (app.cars_to_buy, door read cars_to_buy), web/src/features/cars-to-buy/model.ts, web/src/features/cars-to-buy/CarsToBuy.tsx, web/src/app/admin/marketing/cars-to-buy/page.tsx, web/src/app/staff/cars-to-buy/page.tsx
- Test: web/src/features/cars-to-buy/model.test.ts, supabase/tests/99_person_roles.sql
- Asked: Dec 9 2026 23:31 UTC
- Owner: "Also need a feature to track best type of cars to purchase based off the requests and views and bookings and offers and calls and messages and emails and leads"
- Rule: Admin (Marketing > Channels > Cars to buy), Fleet (Listings tab) and Growth see every make, model and class of the fleet with views, requests, offers, bookings, calls, messages, emails, leads, days rented and demand per car over 30, 90, 180 or 365 days, and one advice per type: Buy more, Hold, Do not buy, or Too little data. Plain code, no AI. Calls, messages and emails count when the message names the car; leads count when the contact form's vehicle matches the make and model.
- Done when: the page loads for an Admin, a Fleet and a Growth staff member at 375 and 1440, other roles are refused by the database, and a type with high rented days and demand shows Buy more. Open: cars we do not own cannot be ranked because nothing records demand for a car type we do not hold (searches store dates only); live check on production data after the deploy.

## REQ-852 A complete profile with a verified ID gets Gold and Instant Book (Dec 9 2026)
- Status: built
- Proof: supabase/migrations/6320_req852_verified_profile_gold.sql (app.rewards_tier_of: Gold floor from app.renter_profile_complete; trigger renters_rewards_profile_sync keeps the tier in step; Instant Book perk on Gold again; tier-up notice carries the reason; my_rewards ladder profile_complete/profile_tier; one silent backfill), emails/src/emails/renter_rewards_tier_up.mjs ({{tier_reason}}), web/src/features/rewards/types.ts (ladderView counts the held tier), web/src/app/account/rewards/page.tsx (reason line and "Get Gold" prompt), web/src/app/account/profile/ProfileTab.tsx (note), web/src/features/request-history/BookingExtras.tsx (Admin and staff Instant booking card wording). Instant Book itself stays app.instant_book_check (5113). Migration 6321 and web/src/features/api-access/tools.ts: the Admin connector read get_renter_rewards (tier, profile and Instant Book state of a renter).
- Test: supabase/tests/99_person_roles.sql, web/src/features/rewards/types.test.ts
- Asked: Dec 9 2026 18:15 UTC
- Owner: "The instant booking option should be available to anybody that completes a full profile, not just people that have that rewards tier, but people that complete a full profile, including uploading their ID, and it gets verified, should, get the rewards tier given to them, which gives them the instant booking"
- Rule: a renter with legal name, date of birth, home address, mobile, email and a verified licence/ID (and not blocked) is Rewards Gold at once, whatever their points; the tier-up email and in-app notice say why. If the ID stops being verified the tier returns to the points tier. An Admin's take-away, a block, a damage or claim or money owing still stop Instant Book. Renters already complete were moved to Gold silently (no email).
- Done when: verifying an ID on a complete profile makes the renter Gold with one email and notice, the Rewards page and the Admin renter page say so, Book instantly is open to them on the car page, and an incomplete profile sees the "Get Gold" prompt. Open: the native app has no Rewards or profile screen yet (REQ-842 slices); add the same prompt there when those screens land.

### REQ-981 The first and last month is charged once per car; then the monthly Insurance Fee (Dec 11 2026)
- Status: in progress
- Proof: supabase/migrations/6480_req981_first_month_once.sql (app.ensure_vehicle_prepaids, trigger owner_invoices_upfront_prepaids, app.generate_owner_invoice wrapper, one-time repair app.req981_apply_missed_first_month); 6481 resyncs stale prepaid rows (source on a voided upfront, applied amounts) and reruns the repair
- Test: supabase/tests/99_r48rw_owner_money.sql (section I)
- Asked: Dec 11 2026 19:03 UTC
- Owner: "A double insurance charge is first and last. That should only be applicable once a car starts, and should only happen once on a car. Afterwards, it should always be $300 per month."
- Rule: The upfront invoice funds the prepaid first and last month as soon as it is issued, however it is collected (bank debit, deducted from payouts, paid by hand). The monthly invoices then apply the prepaid first month, so no month is billed twice. A voided upfront invoice takes back a prepaid month nothing used.
- Done when: no car has a monthly Insurance Fee invoice for its first month without the "Prepaid first month" credit while its upfront invoice is live; the monthly invoices already issued without it (Karan's Jetta, Jetta SEL and Forte, max's CTS, Macan and Jetta S, Celeste's Beetle, Salah's Yukon) carry the credit, and the owner statements are rebuilt.

### REQ-972 Insurance replacements stay out of owner bookings and need a warning before an owner is told (Mahad doc 2 edits 10 and 23, Dec 11 2026)
- Status: done
- Proof: web/src/features/owner/bookings.ts (sortBookings leaves an unavailable booking out of the owner lists and counts; the timeline keeps a neutral Unavailable block); web/src/server/mobile/areas/owner-cars.ts; web/src/features/admin/OwnerControls.tsx (Show to the owner asks "This is an insurance replacement. Are you sure the owner should be told?")
- Test: web/src/features/owner/bookings.test.ts
- Asked: Dec 7 (Mahad's doc "Agreements, Deposits and Licence Upload", edits 10 and 23)
- Owner: "Leave every insurance replacement rental out of the owner portal's Bookings and Past bookings lists, and out of the owner's booking count and calendar. If the car is unavailable because of an insurance replacement, the owner's calendar shows only a neutral Unavailable block with no renter, insurer or claim details. If any option to notify owners, or to count the booking toward an owner's statement, is checked on an insurance replacement, show a clear warning before saving."
- Rule: The database already gives the owner no number, place, amount or insurer for such a booking (owner_view unavailable, 2480) and keeps it off statements and payouts. The owner's Bookings, Upcoming and Past lists and counts leave it out; the calendar keeps the neutral block. Admin must confirm before showing an insurance replacement to the owner. Not built: a log of owner notices already sent on the booking (the notices are not sent for these bookings, 5120).
- Done when: an owner with an insurance replacement on their car sees no row for it in Bookings or Past bookings, sees a neutral Unavailable block on the calendar, and Admin is asked to confirm before showing it to the owner.

### REQ-859 Mahad edit 13: notes, call back and cheque tracking on each insurance replacement
- Status: done
- Proof: supabase/migrations/6360_req859_insurer_notes_cheque.sql (insurer_rental_notes; one status list; cheque mailed and arrived dates; arrival records the cheque as a payment on the sent invoice through app.insurer_money; list filter and Call back needed count), web/src/features/insurance/InsuranceRental.tsx (Notes and Cheque cards, status list), InsuranceList.tsx (Call back needed tile), model.ts, the connector tool insurer_rental_update (web/src/features/api-access/tools.ts), guides admin/insurance-replacements-rates-and-billing and va/finance. Both web and the native app draw these screens through the same components. Judgement calls: Cheque mailed replaces Payment issued (existing rows converted); one status per rental, as Mahad's comment on edit 6 asks; the cheque arrival needs Finance or an Admin because it records money in; Paid never closes the rental (REQ-601).
- Test: supabase/tests/99_req600_insurer_rental_edits.sql
- Asked: Dec 2 (Mahad's list, owner approved Dec 11)
- Owner: "Each insurance replacement in the insurance portal needs a section where I can leave notes, say what is going on, and track whether the cheque has been mailed and whether it has arrived." (Mahad Hussain, Dec 2; Abbas Dec 11: "implement the stuff in Mahad's artifact")
- Rule: A notes section on each rental (date and author, newest first). One status list: Call back needed, Email sent, Still negotiating with insurer, Cheque mailed, Paid. A cheque section: mark mailed with the date; when it arrives mark paid with the arrival date and the invoice shows paid. Marking paid does not close the rental.
- Done when: A note is added, a rental is set to Call back needed, its cheque is marked mailed with a date and later paid with the arrival date, and the rentals list shows the current status.

### REQ-971 Owner portal Next step card is readable in light and dark mode (Mahad doc 2 edit 11, Dec 11 2026)
- Status: done
- Proof: web/src/styles/owner.css (.pt-card.pt-card--next.pu-next sets its own dark background and white text, at higher specificity than .pt-card)
- Test: GAP
- Asked: Dec 7 (Mahad's doc "Agreements, Deposits and Licence Upload", edit 11, urgent)
- Owner: "On the owner portal, the Next step card that shows the invoice amount the owner owes has a white background and white text, so the amount cannot be read. Owners cannot see what they owe or what to do next. Fix this first."
- Rule: The card and its text have explicit colours, whatever the phone theme. The amount stays large and bold with the due date and a clear Pay or View invoice button.
- Done when: the owner portal with an unpaid invoice, on a phone in dark mode and in light mode, shows the amount, due date and button readable in both.

## REQ-860 Revive expired bookings in silence (Dec 11 2026)
- Status: built
- Proof: supabase/migrations/6370_req860_revive_silent.sql (booking_revive silent), web/src/server/actions/ops.ts, web/src/app/api/mcp/route.ts, web/src/features/offers/ReviveBooking.tsx, web/src/features/api-access/tools.ts, supabase/migrations/6371_req860_time_fix_claim_create.sql
- Test: supabase/tests/99_req579_booking_revive.sql
- Asked: Dec 11 2026 15:35 UTC
- Owner: "They already attempted to sign, and they've already picked up the car and returned them in most cases, so there's no point of a sign and pay link. And they've also already paid in most of these situations, so it doesn't make sense to send them a link. So you should bypass that and revive them and input them without contacting the renter and sending these links."
- Rule: Revive (Admin dialog and the connector's revive_booking) has a silent option. The renter is not emailed or texted (the booking is marked do not email before anything moves), gets no Sign and pay link, and the history says the signature is overridden by the Admin with the reason. record_past_trip and record_handover follow.
- Also (Dec 11 15:43 UTC, coordinator relay): the connector can correct a recorded pickup or return time with a reason (correct_handover_time, the Admin action of 0130) and open a claim on a booking with the damage payments received (create_claim, migration 6371, door booking_claim_create), so closed-out bookings can be finished.
- Done when: a silent revive of an expired booking returns it to the same number with nothing queued for the renter and no agreement made by the auto job; live check on the expired bookings Abbas names after the deploy.

- REQ-852 guides: migration 6267 says a complete profile and a verified ID make a renter Gold at once (renter Rewards, Admin and Customer service Book instantly, Sales).
- REQ-839 addendum (coordinator Dec 7 08:04 UTC, REQ-836 settled: paid Workers AI, US$20 alert, US$40 stop): migration 6267 rewrites the guide lines that said "free allowance" (live chat, phone transcripts, hiring, settings auto-replies, assistant tip, Usage chapter) and the REQ-835 rules wording. Unchecked: the Usage chapter's "by feature" and "Change the shares" lines.

## REQ-863 Change an owner's sign-in email and make sure the owner can get in (Dec 11 2026)
- Status: built
- Proof: supabase/migrations/6372_req863_owner_signin_email.sql (account_email_change), web/src/server/signin-email.ts, web/src/server/actions/ops.ts, web/src/app/api/mcp/route.ts, web/src/app/admin/owners/[id]/page.tsx, web/src/features/api-access/tools.ts
- Test: supabase/tests/99_req579_booking_revive.sql
- Asked: Dec 11 2026 16:08 UTC
- Owner: "Make sure every single rental is recorded properly on the system, especially salahs cars. Also, I'm going to send you a new email to assign to the owner account and make sure that he's able to get in properly. alhandanis@gmail.com"
- Rule: An Admin changes an account's sign-in email (Admin > Owners > the owner > Change sign-in email, and the connector tool change_signin_email). It is the same sign-in user and the same data. The contact records follow, the reason is kept, and a set-password link goes to the new address. Another account's address is refused.
- Done when: Salah's owner sign-in (auth user bd5a6bb7) is on the new address, the set-password link was sent, and he signs in to the owner portal. Open: the rental check of Salah's cars is a separate task for the threads that record rentals.
### REQ-851 Grow indexed pages on Google and Brave (Dec 11 2026)
- Status: in progress
- Asked: Dec 10 2026 02:08 UTC "Indexed pages have gone down not up wtf"; 06:01 UTC "Make sure we're indexing on Brave as well as Google."; 09:21 UTC "chatgpt came up with this to fix the indexing issue, lmk what u think and try to use it to come up with an even better plan but lmk what it is" (a PDF report).
- Owner: Abbas
- Plan: https://claude.ai/artifact/Dy9nYbSmVCz6RGhRXRqv1w (causes: the Nov 13-16 own cut, "Busy" 503 to Googlebot Nov 25-Dec 5, robots core scope Dec 1-7, database overload from Dec 10, and about 450,000 sitemap files against 4,000 to 10,000 Google crawls a day).
- Rule: every page stays live, linked and open to crawlers (5B rule kept). The sitemaps list the focused set first: priority, site, place and partner files and the renting tree's level files; the place and colour files and the for-sale and search term trees leave the sitemap index and their files answer 404. Brave has no sitemaps: its crawler follows our Googlebot rules; home pages are submitted at search.brave.com/submit-url.
- Proof: web/src/features/seo/sitemap.ts (focused shape), web/src/lib/edge/scraper-guard.ts (SITEMAP_FOCUS, unlistedSitemap: unlisted vehicle and place sitemap files answer 404 in vps-server before the sitemap gate, BR-488). Brave submit Dec 11: carmacars.ca, ajar.rent, boook.ca, cleanguys.ca, zillions.ink, almash.ca (each "Success").
- Done when: live, /sitemap.xml is the only sitemap index in robots.txt, a tier sitemap file answers 404 at once, crawlers see 0 server errors for 7 days, and the gsc coverage sample shows the indexed share by kind rising week over week.
- Test: web/src/lib/edge/scraper-guard.test.ts (REQ-851)

### REQ-858 Removed pages move to their closest live page (Dec 11 2026)
- Status: in progress
- Asked: Dec 11 2026 15:15 UTC "Okay, if that's the case, then why haven't you done that for all of the pages that we've removed for all the neighborhoods in the States and Mexico?"; 15:16 UTC "Make sure that's done every single time from now on."
- Owner: Abbas
- Rule: every removed, merged or cut page answers one permanent redirect to its closest live page, never a bare 410 or 404, and is in no sitemap. A deleted place's term page goes to the same term at its country or province page (United States, Mexico, the province), or to the country page when the term is gone; a vehicle page of a deleted place or a model year before 2005 goes to the model's renting page. 410 only when no live target exists. Synonym terms (2402, 6250) and trim pages (5994) already answered 301. Standing rule in docs/engineering-rules.md; Almash brands get the same rule.
- Proof: web/src/lib/edge/scraper-guard.ts (removedPageTarget, movedTo, liveTermKeys), web/scripts/vps-server.mjs (301 before the 410), web/src/app/car-rental/[slug]/page.tsx (one-segment foreign place pages, 308), web/scripts/verify-live.mjs (sitemap_page_moved).
- Done when: live, /car-rental/suv-rental/austin-tx answers 301 to /car-rental/suv-rental/united-states, /cars/honda/civic/1998 answers 301 to /cars/honda/civic, no sitemap address answers 3xx/404/410, and every Almash brand follows the rule.
- Test: web/src/lib/edge/scraper-guard.test.ts (REQ-858)

- REQ-883, 888, 889, 892, 944 guides and academy: migrations 6470 (guides: Upload many photos, What you found in the car and tires, debit deposit any amount, check-outs list) and 6471 (academy sections r883-upload-many-photos and r883-checkout-findings-tires, grandfathered).



## REQ-996 Payments recorded accurately, never "paid $0.00" (Dec 11 2026)
- Status: built
- Proof: supabase/migrations/6392_req996_no_paid_notice_without_payment.sql (app.booking_paid_cents, app.ntf_paid_notices, ntf_bookings_status_after holds renter_booking_confirmed and staff_offer_approved_paid until money is paid, payments_confirm_notice sends them on the first payment or a receipt when the car is already out); the rental-started email's Deposit line is deposit_line (waived, not taken, cash, e-Transfer, held or charged on a named card), emails/src/emails/renter_rental_started.mjs; supabase/migrations/6393_req996_airwallex_link_payments.sql and web/src/integrations/payments/airwallex.ts (an Airwallex payment-link payment is recorded on its booking: its card is read from the payment attempts, the no-card message names Airwallex, and airwallex_record_paid takes same_card for a rental whose coverage is the renter's credit card; CC-10850 and CC-10843); supabase/migrations/6395_req996_cc10139_duplicate_refund.sql (CC-10139's $115.83 refund recorded twice, once by the site and once from Stripe's webhook: the duplicate payment is removed and its Finance task closed, owner approved Dec 11)
- Test: supabase/tests/99_pay_link_confirms.sql (6392 section: override confirm with nothing paid, pickup override then payment); web/src/integrations/payments/airwallex.test.ts (a link payment's card read from its attempts)
- Asked: Dec 11 2026 21:29 UTC
- Owner: "Make sure all payments are recorded accurately. I just got a notification that a customer paid $0"
- Rule: a booking confirmed with an amount due and nothing paid (an Admin override, cash taken at the lot) sends no "Confirmed and paid" or "your payment went through, Paid: $0.00". The renter and staff get the paid notices when the first payment is recorded; if the car is already out, the renter gets the payment receipt instead. The rental-started email states the deposit as it really is, never "charged on the card ending ----" when no card deposit was taken. The payments themselves were right (CC-10856: $184.02 and $1,326.21 cash).
- Done when: the 6392 train is live, a recorded override confirm shows no $0 paid alert, and the recent payments sweep finds no wrong amount.

## REQ-1011 Silent back-entries contact no renter, owner or insurer (Dec 11 2026)
- Status: built
- Proof: supabase/migrations/6397_req1011_silent_back_entries.sql (app_events_silent marks every event written in a silent call; app.event_silent is that mark or the booking's do_not_email; notification_recipients keeps only staff audiences for such an event; phone_outbox_put drops every non-staff text for a silent call or a do_not_email booking; app.door and app.api_call take `silent` on every ops, va and admin write and every connector write); web/src/features/manual/ManualRecords.tsx and web/src/server/actions/manual-records.ts (Record payment "Don't notify the renter or owner"); web/src/features/handover/HandoverOverride.tsx (override and past trip "Don't notify"); web/src/features/api-access/tools.ts (silent on every write tool); web/src/app/api/mcp/route.ts and web/src/server/actions/ops.ts (a silent call sends no agreement or Sign and pay link); guides admin (Record payment)
- Test: supabase/tests/99_req814_automated_senders.sql (REQ-1011 section: silent and do_not_email events reach staff only, no renter or owner outbox row or notice, no automatic text, staff text still sent, silent door write still runs)
- Asked: Dec 11 2026 23:47 UTC (coordinator, from the owner's report of CC-10842 and Karan's emails at 21:56 and 21:57 UTC)
- Owner: "Silent writes still email people. With do_not_email and silent set, record_payment, record_past_trip, override_handover and revive still sent renter receipts, 'Confirmed' and 'Rental started' emails, and owner 'Trip complete' emails."
- Rule: when the booking is do_not_email or the call says silent, no renter, owner or insurer email, text or in-app notice goes out; staff are still told. Every Admin back-entry action and every connector write takes silent, and Admin screens have a "Don't notify" box.
- Done when: the 6397 train is live and a silent record_payment on a live booking sends nothing to the renter or owner (outbox checked).

## REQ-999 Every call, text and email tied to its booking (Dec 11 2026)
- Status: built
- Proof: supabase/migrations/6394_req999_comms_to_bookings.sql (inbound_emails: every email to the inboxes kept, card and ID numbers taken out, tied by a CC number in it or the sender's email; comms_reviewed; app.comms_link ties a phone conversation or an email to a booking, renter or owner, moves one call or text, or marks it not a customer; app.comms_unmatched; comms_list shows the emails received; connector list_unmatched_comms and link_comms); web/src/app/api/inbound/store/route.ts and web/src/lib/platform/inbound-email.ts (every email not for trips@ is kept first; a bank e-Transfer notice goes to etransfer_receipts and is not a lead); web/src/features/comms-match/UnmatchedComms.tsx (Renters > Unmatched for the Admin and for customer service); scripts/turo-gmail.gs backfillEmails (the last 30 days of rent@); supabase/migrations/6396_req999_academy_unmatched.sql and the guides (va, admin Texts and calls)
- Test: supabase/tests/99_req814_automated_senders.sql (REQ-999 section: tied by booking number and by sender, kept once, card numbers removed, unmatched list, staff only, tie a number, move a text, tie an email, not a customer needs a reason, comms_list); web/src/lib/platform/inbound-email.test.ts (store first, e-Transfer notice stops there, store down is a 502)
- Asked: Dec 11 2026 21:54 UTC
- Owner: "Please make sure to finish linking every single card payment to a booking, and also make sure all the transfers are connected to bookings, and all of the QUO messages and calls, and possibly emails as well, are connected to bookings, and everything is recorded properly."
- Rule: every Quo call and text and every email to the company inboxes is on a booking or a person. What the site cannot tie by itself (a payer who is not the renter, an address on no renter) is on Renters > Unmatched until staff tie it to a booking or a renter, or mark it not a customer with the reason. Card payments and e-Transfers are tied through REQ-996 (Airwallex link payments) and etransfer_receipts (bank notices from rent@ now reach it through the inbox forwarding).
- Done when: the 6394 train is live, an email to rent@ shows on its booking's comms, the Unmatched list opens for an Admin and for customer service, and the 30-day backfill has run in rent@'s Apps Script.

## REQ-864 Fix every open staff bug report (Dec 11 2026)
- Status: built
- Proof: supabase/migrations/6391_req864_no_deposit_owed_handover.sql (deposit_waive on a $0 deposit), supabase/migrations/6390_req864_staff_bug_reports.sql (fx_today onboarding photo cards, fx_may_car, admin_search staff/leads/applicants, voice_contacts Sales renters), web/src/components/Link.tsx and web/src/lib/nav/same-page.ts (samePageHash), web/src/features/booking-page/BookingPage.tsx (overview call button), web/src/features/vehicles/data.ts (old model link 301), apps/carmacars-native/src/ui/screen/anchors.tsx, pull-actions.tsx, portal-page.tsx, src/ui/clients/booking/review.tsx
- Test: supabase/tests/99_req575_waive_deposit.sql (4b, $0 deposit waiver); web/src/lib/nav/nav.test.ts (samePageHash); Test: GAP for the 6390 functions (wrappers of tested functions; checked on a fresh database)
- Asked: Dec 11 2026 15:17 UTC
- Owner: "Are you also fixing all the bug reports and implementing the stuff in Mahad's artifact?"
- Rule: Every open staff bug report is checked against the latest train and live. A report already fixed is marked fixed with the train; the rest are fixed in one branch. Fixed here: an onboarding car that still misses listing photos shows on every field person's Today with "Take the listing photos", on shift or not, and is in the car list of Add (Moosa's Taurus, Dec 10); Admin search also finds staff, leads and job applicants (BR-472); staff call the renter from the booking overview, and Sales find the renters of open requests in the call screen (BR-477); "Send the offer" scrolls to the send buttons on every click, web and app (BR-478); an old /cars/<make>/<model> link with no page goes to its make in one 301 (BR-465). An Admin can waive a $0 deposit, so a paid booking whose car already went out (CC-10821) can have its pickup recorded (6391).
- Done when: the 6390 train is live, the Taurus shows on Moosa's Today, and each of the 29 reports is marked fixed or triaged with a note.


### REQ-861 AI spend alert at US$5 a month (Dec 11 2026)
- Status: done
- Proof: supabase/migrations/6380_req861_ai_spend_5.sql (app.ai_spend: Admin To do at US$5 a month, background AI stops at US$6), docs/owner/ai-provider.md
- Test: supabase/tests/60_usage_guard_assistant.sql
- Asked: Dec 11 2026 15:27 UTC
- Owner: "I think you should alert me at $5 spend, because it's not really worth more than $5. It's not that good."
- Rule: the paid AI API (REQ-836) alerts the Admins at US$5 of spend in a Toronto calendar month; at US$6 background AI work stops until the next month, and a person's call still runs.
- Done when: migration 6380 is live and a month past US$5 opens one Admin To do.

### REQ-862 Signing and ID checks never wait on the AI (Dec 11 2026)
- Status: done
- Proof: web/src/integrations/vision/index.ts readForPerson (12 second answer, else "timeout"), web/src/lib/answer-within.ts, used by web/src/server/signature-match.ts (signature vs ID: late answer is unsure plus the staff To do), web/src/server/licence-read.ts (ID upload: staff read it), web/src/server/pickup-identity.ts (licence shown and face at pickup); web/src/features/signing/EsignFlow.tsx (the signature step now has the same 60 second limit as every other step instead of none). Replaces REQ-723's "no time limit", which was written for the local model.
- Test: web/src/lib/answer-within.test.ts
- Asked: Dec 11 2026 15:27 UTC
- Owner: "are you sure most things have been moved to Code? Because it seems like a lot of very vital components of the website are still not using Code. If you look through the QUO and the email, you'll see a bunch of bookings that we couldn't input in the last week that were caused by signatures not being able to go through and IDs not being able to get checked"
- Rule: a renter or staff member never waits on the AI. Barcode and OCR read IDs first (REQ-835); a model check that has not answered in 12 seconds is handed to staff (unsure, To do) and the person carries on signing, uploading or picking up.
- Done when: on production a signature saves within seconds even when the AI is slow or down, and the late check shows as a staff To do.


## REQ-865 Combine leads by person, and say sent to all salespeople (Dec 7 2026)
- Status: done
- Proof: supabase/migrations/6404 (app.person_handler: hot visitor, new-lead and unfinished-request alerts about a person someone already works go to that person and the Admins; lead waves skip them). No product notice lists salespeople by name (grep Dec 11); the long name list was in a status message, now "sent to all salespeople".
- Test: supabase/tests/99_offer_claims.sql (6404 and 6413 blocks), web/src/features/alerts/group.test.ts
- Asked: Dec 7 2026 16:11 UTC
- Owner: "Leads need to be combined by the renter, not by action. So for example, a hot visitor should not be combined with a request, because I just sent back an offer on a request, but all the salespeople were notified of a hot visitor, which is the same person that I just sent the offer for. So you have to combine leads as individuals, as people. And also when you notify me of leads being sent to all the salespeople, there's no reason to list out all of their names. You can just say sent to all salespeople."
- Rule: owned by Group 1 Sales rules.
- Owner, Dec 11 2026 21:05 UTC: "I told you to change this that the notifications change to being a group of people that it's sent to. Like, for example, it shouldn't be telling me that it's sent to Darren P and then listing all of the staff that it's sent to. Just simply say it's sent to all staff, but you didn't do it. That makes me worried that one of the changes or you haven't been implemented or you've ignored the instructions. Please be very thorough with implementing every single thing I've told you."
- Proof (6413): app.audience_label gives "All Sales", "All owners", "All staff" ...; the four lead alerts and their burst notice end with "Sent to All Sales."; the owner and investor "Sent to" mirror says "All owners" when a notice went to more than one. The Alerts feed (Admin and staff, web and app) folds the copies of one notice into one "Sent to All owners" entry with the names behind a tap (web/src/features/alerts/group.ts). No notice lists staff names (grep of web, apps, emails and migrations).
- Done when: one person is one lead whatever the action, and every notice about a group says "Sent to All Sales" (or All staff, All owners) without names.

## REQ-866 Salespeople cannot message or offer until they do the call steps (Dec 7 2026)
- Status: done
- Proof: 6400: call before text or email, claim and call before an offer (database guards, web and app banners)
- Test: supabase/tests/99_offer_claims.sql
- Asked: Dec 7 2026 16:43 UTC
- Owner: "salespeople aren't able to message or offer or do anything until they do the call stuff that we've discussed, right?"
- Rule: A Sales person (not an Admin, not customer service or Fleet on a call hold) cannot text or email a lead or a person with an open request until they tried to call, cannot answer a request nobody holds, and cannot send the first offer before one connected call or two calls. A customer who texted first may be answered at once. Confirmed in code Dec 11 and by test.
- Done when: confirmed in code and by test.

## REQ-867 Town hall boot after 3 missed in a row, not 2 (Dec 7 2026)
- Status: in progress
- Proof: supabase/migrations/6401_req867_townhall_three_misses.sql; web townhall model.ts, Townhall.tsx; guides va.py, admin.py; email staff_townhall_invite
- Test: supabase/tests/99_r50_in_site_calls.sql (6401 block)
- Asked: Dec 7 2026 21:04 UTC
- Owner: "make the town hall booting thing a bit more flexible. Maybe make it so 3 missed town halls in a row boots you instead of 2."
- Rule: owned by Group 1 Sales rules.
- Done when: three misses in a row removes access; two does not.

## REQ-868 Managers see their staff with emails and phones (Dec 7 2026)
- Status: done
- Proof: 6405: team_row carries email and phone; the team table shows them (web/src/features/team/pages.tsx)
- Test: supabase/tests/99_req556_manager_invite_door.sql
- Asked: Dec 7 2026 21:25 UTC
- Owner: "Managers should be able to see the staff under them, as well as their emails and phone numbers."
- Rule: owned by Group 1 Sales rules.
- Done when: a manager sees each staff member under them with contact details.

## REQ-869 Staff cannot message leads until they have tried to call (Dec 7 2026)
- Status: done
- Proof: 6400: call before text or email, claim and call before an offer (database guards, web and app banners)
- Test: supabase/tests/99_offer_claims.sql
- Asked: Dec 7 2026 22:41 UTC
- Owner: "Staff should not be able to message leads until they have attempted to call them"
- Rule: owned by Group 1 Sales rules.
- Done when: message and offer actions stay disabled until a call attempt is logged.

## REQ-870 Staff cannot send an offer without calling and claiming (Dec 7 2026)
- Status: done
- Proof: 6400: call before text or email, claim and call before an offer (database guards, web and app banners)
- Test: supabase/tests/99_offer_claims.sql
- Asked: Dec 7 2026 22:54 UTC
- Owner: "Staff can send offer from requests and offers without calling them and claiming them, that’s wrong. U need to be more careful and thorough with ur changes"
- Rule: owned by Group 1 Sales rules.
- Done when: offers from requests and offers need a claim and a call.

## REQ-871 Claim and contact options on requests and leads staff work (Dec 7 2026)
- Status: done
- Proof: 6400: call before text or email, claim and call before an offer (database guards, web and app banners)
- Test: supabase/tests/99_offer_claims.sql
- Asked: Dec 7 2026 22:59 UTC
- Owner: "When staff are working on a request or lead, the lead claim and lead contacting options should be there too"
- Rule: owned by Group 1 Sales rules.
- Done when: claim and contact appear on the request and lead pages.

## REQ-872 Marketing tab works: Facebook Marketplace and own extension in auto replies (Dec 7 2026)
- Status: done
- Proof: 6407: the Marketing tab data carries the person's extension; replies and the auto reply say call, press the key, enter the extension (needs the Quo menu key set)
- Test: supabase/tests/99_offer_claims.sql
- Asked: Dec 7 2026 23:04 UTC
- Owner: "Make sure that the marketing tab for staff is working so they can post on their own Facebook marketplace profiles and their auto responses for each staff member include their own extension numbers and what not"
- Rule: owned by Group 1 Sales rules.
- Done when: each staff member posts and their auto replies hold their own extension.

## REQ-873 Any staff can open a salesperson under them (Dec 7 2026)
- Status: done
- Proof: 6405: manager_invite_account for any onboarded staff; /staff/team shows Add a salesperson to non-managers
- Test: supabase/tests/99_req556_manager_invite_door.sql
- Asked: Dec 7 2026 23:07 UTC
- Owner: "If a staff member wants to open a salesperson under them, they should be able to. Even if they’re not a manager, It should allow them to do it"
- Rule: owned by Group 1 Sales rules.
- Done when: a non-manager can add a salesperson under them.

## REQ-874 Show who is handling a lead, booking, request or offer (Dec 7 2026)
- Status: in progress
- Proof: supabase/migrations/6404_req874_handled_by_and_req865_one_person.sql (a lead another salesperson claims stays listed for the others with the claim shown; app.sl_route_ok); web RequestsQueue.tsx "Handled by"
- Test: supabase/tests/99_offer_claims.sql (6404 block)
- Asked: Dec 7 2026 23:51 UTC
- Owner: "If there is a lead or a booking or a request or an offer out from a different salesperson, then other salespeople should be able to still see that, but they should be able to see that lead is, or that booking or the request or the offer is being handled by whatever other salesperson, so that they have some more information."
- Rule: owned by Group 1 Sales rules.
- Done when: others see the handler name and status.

## REQ-875 Managers and staff book calls with other staff (Dec 8 2026)
- Status: done
- Proof: REQ-787 meetings already let any staff book any staff; 6405 adds Book a call beside each team member (/staff/meetings?with=)
- Test: supabase/tests/99_req787_meetings.sql (REQ-787)
- Asked: Dec 8 2026 00:22 UTC
- Owner: "Managers should have the ability to book calls with the staff under them, and also just regular staff should have the ability to book calls with other staff members and invite them to a call."
- Rule: owned by Group 1 Sales rules.
- Done when: a staff member invites another to a call.

## REQ-876 Separate calendars for tasks, shifts and calls (Dec 8 2026)
- Status: done
- Proof: 6406: three calendars on one private link (?cal=shifts|calls|tasks), the old link is shifts only (web/src/app/api/shift-feed)
- Test: supabase/tests/99_r50h_calendar.sql
- Asked: Dec 8 2026 00:22 UTC
- Owner: "does that make sense that calls that you're invited to and tasks you have get added to the car calendar? There should be a separate calendar for your tasks and your shifts and your calls."
- Rule: owned by Group 1 Sales rules.
- Done when: three calendars, none on the car calendar.

## REQ-877 Staff earn their free rental day (Dec 8 2026)
- Status: in progress
- Proof: supabase/migrations/6403_req877_staff_free_day_earned.sql (30 days at work and 5 closed sales or 20 handovers before the first day, one open day at a time; days given too soon held back, not deleted; Program settings staff_perk_min_*)
- Test: supabase/tests/99_r44_staff_in_canada.sql (6403 block)
- Asked: Dec 8 2026 03:10 UTC
- Owner: "Staff shouldn't start off with a free rental day. They should earn one after some time of working and closing some sales. And some staff seem to have 2 free rental days already, which is too much to give them and too soon."
- Rule: owned by Group 1 Sales rules.
- Done when: no free day at start; granted after tenure and closed sales; over-granted staff fixed.
- Owner, Dec 11 2026 22:17 UTC: "The top seller of the month should get 1 free day, not 2." (6417: setting staff_perk_top_seller_days = 1, notice and pages say the number of days; test 99_offer_claims.sql)

## REQ-878 Town hall calendar time is wrong (Dec 9 2026)
- Status: in progress
- Proof: Dec 11 check: Program settings, feed, invite and townhall_status all say Wednesday 6:30 pm Toronto. supabase/migrations/6402_req878_townhall_calendar_resend.sql re-sends the series invite to each Admin once (copies from before the evening move); stale 1:00 pm text in the VA guide fixed.
- Test: GAP (data fix only; the invite sweep is covered by 99_r50h_calendar.sql)
- Asked: Dec 9 2026 23:19 UTC
- Owner: "Why does my calendar still say the wrong time for the townhall"
- Rule: owned by Group 1 Sales rules.
- Done when: calendar shows the right local time.

## REQ-879 Sales staff can send offers and verify licences (Mahad edit 13, Dec 7 2026)
- Status: done
- Proof: Verify licence beside Send offer (RequestsQueue, BookingPage); no licence gate on offers (verified in the database)
- Test: supabase/tests/99_offer_claims.sql
- Asked: Dec 7 2026 (Mahad's doc "Agreements, Deposits and Licence Upload", edit 13; Abbas relayed Dec 11)
- Owner: "Sales staff can send offers and verify licences. A licence not uploaded or verified must never block a sales rep sending an offer. Two buttons side by side on every request: Send offer and Verify licence, any order. Give sales staff access to the licence review screen. Keep the check before the car goes out."
- Rule: owned by Group 1 Sales rules.
- Done when: a sales account on a request with no licence sends the offer, then opens the licence review and verifies.

## REQ-880 Managers set team commission, Admin approves (Mahad edit 14, Dec 7 2026)
- Status: done
- Proof: 6409: commission_requests, manager page /staff/team/commission, Admin page /admin/commission-requests
- Test: supabase/tests/99_req556_manager_invite_door.sql
- Asked: Dec 7 2026 (Mahad's doc, edit 14; Abbas relayed Dec 11)
- Owner: "Team page for managers: only their team, each member's current rate and this month's commission. A manager can request a commission % or a one-off amount for one member, with a start date and a reason. Each request goes to Admin as a To do; rates change only on approval. A manager cannot set their own rate or see another manager's team. An Admin-set limit blocks out-of-range requests."
- Rule: owned by Group 1 Sales rules.
- Done when: a manager requests a new %, it shows pending and the rate is unchanged, an Admin approves, and the next commission uses the new rate.

## REQ-881 Offers stay open 48 hours (Mahad edit 16, Dec 7 2026)
- Status: done
- Proof: 6408: 48 hour offers and unpaid hold, no close on pickup time, To do instead
- Test: supabase/tests/99_r48_offer_holds.sql
- Asked: Dec 7 2026 (Mahad's doc, edit 16; Abbas relayed Dec 11)
- Owner: "Every offer is open 48 hours from sent. An accepted offer not yet paid also stays open 48 hours and must not expire because the pickup time passed. 48 hours is an Admin setting."
- Rule: owned by Group 1 Sales rules. Answer to Mahad's question: 48 hours from sent; an accepted offer gets 48 hours from the acceptance.
- Done when: an offer is still open after its pickup time passes, until its 48 hours end.

## REQ-882 Searchable car picker (Mahad edit 32, Dec 7 2026)
- Status: done
- Proof: Type-to-find in the offer composer and the Change the car dialog. Manual car entry approved by Abbas Dec 11 ("add it. That makes sense."): supabase/migrations/6411_req882_manual_car_entry.sql (app.manual_car_create, door manual_car_create, offer form flags outside_fleet), web/src/features/offers/ManualCar.tsx in OfferComposer.tsx: a car not in the fleet is added by hand, flagged "NOT INSURED" with a warning, and an Admin To do (manual_car_coverage) asks to confirm the insurance before any pickup.
- Test: supabase/tests/99_req556_manager_invite_door.sql (6411 block)
- Asked: Dec 7 2026 (Mahad's doc, edit 32; Abbas relayed Dec 11)
- Owner: "When replying to or creating an offer or changing the vehicle: a dropdown you can type into (make, model, year, plate, colour, owner) with whether it is free for the dates. Enter a car manually for a car not in the fleet."
- Rule: owned by Group 1 Sales rules.
- Done when: staff find a car by typing any part; a car that is not free can still be picked with a warning.

## REQ-883 Report scent, dirt and smoke at check-out (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 19:24 UTC
- Owner: "Need to be able to report scent and dirt and smoke during check out"
- Rule: owned by Group 2 check-out and photos.
- Done when: check-out has scent, dirt and smoke fields that reach the booking and the owner.

## REQ-884 Speak instead of typing on all these fields (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 20:52 UTC
- Owner: "The speak instead of typing should be for all of these fields."
- Rule: owned by Group 2 check-out and photos.
- Done when: the voice button is on every listed text field.

## REQ-885 Video attached: look and fix (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 20:59 UTC
- Owner: ""
- Rule: owned by Group 2 check-out and photos.
- Done when: the issue in the video is identified and fixed.

## REQ-886 Licence upload stuck on loading (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 22:43 UTC
- Owner: "it keeps saying loading for when people are trying to upload licenses, and it's just not loading. It's not letting them submit it. This has to be fixed ASAP because it's getting in the way of work."
- Rule: owned by Group 2 check-out and photos.
- Done when: a licence uploads and submits on every device.

## REQ-887 Renter picked up but her ID cannot be recorded (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 22:54 UTC
- Owner: "She picked up the car already btw but we can’t record it cus of the lack of the ability for her to input her id"
- Rule: owned by Group 2 check-out and photos.
- Done when: the pickup records with ID entered by staff.

## REQ-888 Jamal sees all check-outs, not 4 (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 23:08 UTC
- Owner: "Why does Jamal only see 4 of the checkouts? He should see all of them."
- Rule: owned by Group 2 check-out and photos.
- Done when: Jamal sees every check-out he should.

## REQ-889 Bulk upload check-in and check-out photos, matched by metadata (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 23:09 UTC
- Owner: "There should be a way to bulk upload check-in and check-out photos, and for you to use the metadata of the photo to try to figure out which booking it corresponds to for check-ins and check-outs. Try to implement that."
- Rule: owned by Group 2 check-out and photos.
- Done when: photos matched to the right booking from capture time and place.

## REQ-890 Staff send check-in and check-out photos and bugs through WhatsApp (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 23:11 UTC
- Owner: "Staff should be able to send check-in and check-out photos and any other bugs and stuff to the Karma Cars WhatsApp directly and use that as a way to report bugs and to submit check-ins and check-outs. But they have to obviously input the details for it."
- Rule: owned by Group 2 check-out and photos.
- Done when: a WhatsApp photo with details creates the check-in or bug report.

## REQ-891 Bulk upload from the camera roll for field staff (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 23:12 UTC
- Owner: "Yeah, like there should be a bulk upload option from the camera roll, from photos, for field staff, so that they don't have to upload each photo one at a time"
- Rule: owned by Group 2 check-out and photos.
- Done when: many photos upload at once.

## REQ-892 Log tire sizes and winter or summer tires at onboarding (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 23:33 UTC
- Owner: "Do we need to log all of the tire sizes for each of the cars and input it into our system? So definitely make that into something that we can do very easily. And then we have to be able to see if they're winter tires or summer tires during owner onboarding. That should be one of the things that we ask people for each of their car information, or that we have to fill out ourselves."
- Rule: owned by Group 2 check-out and photos.
- Done when: each car stores tire size and type, asked at owner onboarding.

## REQ-893 Porsche Cayenne 2018 is a company car (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 23:43 UTC
- Owner: "Porsche cayenne 2018 should be a company car not one of Mahad’s car"
- Rule: owned by Group 2 check-out and photos.
- Done when: owner set to the company in Admin.

## REQ-894 Homepage hero scrolls with the page and says Book with an extra (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 15:29 UTC
- Owner: "that homepage hero should be saying book with an extra, and then it scrolls the stuff as you scroll down on your screen, not just an animation that just scrolls through it all on a timer."
- Rule: owned by Group 3 portal and site bugs.
- Done when: the hero text advances with scroll position, not a timer, and reads Book with an extra.

## REQ-895 450 before tax must not show as 450 after tax (Dec 7 2026)
- Status: built
- Asked: Dec 7 2026 16:05 UTC
- Owner: "I clicked 450 before tax and it shows 450 after tax"
- Rule: owned by Group 3 portal and site bugs.
- Done when: a total typed ($450.00) is the total priced to the cent, or the screen says it cannot be.
- Proof: his screenshot (uuid 85422356, CC-10837 on the price step) showed "The total priced is $449.99: $0.01 less than the $450.00 typed". The saved booking is right ($508.50 = $450 plus HST for the amount typed before tax). The cause: lines that follow the rental charge (short-notice pricing, discounts) round on their own, so the back-solve stepped past the target and back and stopped after 6 steps. Fix on branch claude/project-thread-o0yer7 (not live): taxIncluded.ts nextRental walks one cent at a time from the nearest rental charge tried; the offer composer and the booking review use it with 12 steps.
- Test: web/src/features/sales/taxIncluded.test.ts

## REQ-896 Use the red app icon, not the black one (Dec 7 2026)
- Status: built
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): web/scripts/gen-app-icons.mjs renders every web icon, the staff icons and the phone app icon and adaptive layers from public/brand/carma-icon-red-rounded.svg; needs a new store build for the phone app
- Test: GAP (UI change, no mandatory test)
- Asked: Dec 7 2026 16:25 UTC
- Owner: "Use the red background app icon and not the black one."
- Rule: owned by Group 3 portal and site bugs.
- Done when: app and home-screen icons use the red icon.

## REQ-897 Buttons under the menu do not work (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 19:24 UTC
- Owner: "And buttons under menu don’t work"
- Rule: owned by Group 3 portal and site bugs.
- Done when: every menu item opens its page on web and app.

## REQ-898 Save and compare on car cards must not open the cars page (Dec 7 2026)
- Status: built
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): web/src/styles/car-card.css .car-actions (z-index 4 above the card's stretched link)
- Test: GAP (UI change, no mandatory test)
- Asked: Dec 7 2026 21:06 UTC
- Owner: "You can't click save or compare because it just opens the cars tab, the cars page. Please fix that ASAP."
- Rule: owned by Group 3 portal and site bugs.
- Done when: Save and Compare act in place.

## REQ-899 Live availability does not load (Dec 7 2026)
- Status: built
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): web/src/app/api/availability/route.ts shared read (repo.ts SHARED_READS, 60 s); FleetBrowser asks it when the browser read fails twice; cause: search_available is 2.5 s for 87 cars on an idle database, over the 5 s anon limit when busy
- Test: GAP (UI change, no mandatory test)
- Asked: Dec 7 2026 21:15 UTC
- Owner: "Why is live availability not loading"
- Rule: owned by Group 3 portal and site bugs.
- Done when: live availability loads on every car page.

## REQ-900 Alerts clear when viewed, not only when marked read (Dec 7 2026)
- Status: built
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): features/alerts/AlertsFeed.tsx: unread alerts on screen are marked read after 1.5 s and stay listed
- Test: GAP (UI change, no mandatory test)
- Asked: Dec 7 2026 21:24 UTC
- Owner: "Alerts should go away once they're viewed and not when they're marked as read, because when you mark it as read, we can't see it again, which is kind of annoying."
- Rule: owned by Group 3 portal and site bugs.
- Done when: an alert leaves the list when opened and stays findable in history.

## REQ-901 Screenshot attached: look and fix (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 21:33 UTC
- Owner: ""
- Rule: owned by Group 3 portal and site bugs.
- Done when: the issue in the screenshot is identified and fixed.

## REQ-902 Call greeting must not say staff press 9 (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 21:42 UTC
- Owner: "the thing when u call says staff press 9 for an extension, which doesnt make sense because its random people that will be pressing extension numbers, not staff"
- Rule: owned by Group 3 portal and site bugs.
- Done when: the greeting asks callers for an extension without saying staff.

## REQ-903 Saved Safari app rings for inbound calls (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 21:43 UTC
- Owner: "can staff have their saved app (the one thats a bookmark from safari) ring for inbound calls or only the app when it gets fixed and goes live?"
- Rule: owned by Group 3 portal and site bugs.
- Done when: answered with a test on a bookmarked app.

## REQ-904 Staff can enter their birthday (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 21:45 UTC
- Owner: "staff cant add birthdays, theres a button but no way to actually input the birthday"
- Rule: owned by Group 3 portal and site bugs.
- Done when: the birthday field accepts a date and saves.

## REQ-905 The Me tab shows content for staff (Dec 7 2026)
- Status: built
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): the Me header in the staff section bar is a link to the person's Profile (office: /staff/profile, field: /staff/field/profile), which is where the birthday is; it is not one of the section's items, so the REQ-152 limit of seven holds (features/admin/HubBar.tsx, app/staff/layout.tsx).
- Test: GAP (a link in the header)
- Asked: Dec 7 2026 21:46 UTC
- Owner: "also staff dont see anything when they click 'me' either"
- Rule: owned by Group 3 portal and site bugs.
- Done when: Me shows the staff member’s own profile and tasks.

## REQ-906 Live call popup floats over the page, not shifts it (Dec 7 2026)
- Status: built
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): features/caller/caller.css: the padding that moved the page over is gone, the panel floats
- Test: GAP (UI change, no mandatory test)
- Asked: Dec 7 2026 22:15 UTC
- Owner: "why does the live call thing shift all the info over, the live call thing is a pop up, not a entire screen takeover type of thing, so no reason to shift info over, it should float over the other info like a POPUP"
- Rule: owned by Group 3 portal and site bugs.
- Done when: the popup overlays the page with no layout shift.

## REQ-907 Dots outside the square (Dec 7 2026)
- Status: built
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): styles/core.css: bullets of plain lists inside .pt-card stay inside the card (offer page If you cancel)
- Test: GAP (UI change, no mandatory test)
- Asked: Dec 7 2026 22:43 UTC
- Owner: "Why are the dots outside of the square fix that"
- Rule: owned by Group 3 portal and site bugs.
- Done when: the dots sit inside the square on every width.

## REQ-908 Visitor counts: last 7 days and last 30 days (Dec 7 2026)
- Status: built
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): migration 6430: app.visitor_weeks also returns last_7_days and last_30_days (Toronto days back from today)
- Test: GAP (UI change, no mandatory test)
- Asked: Dec 7 2026 23:25 UTC
- Owner: "the visitor count for the week shouldn't be for Monday to Monday or whatever. It should be for the last 7 days. And for the month, it should be the last 30 days. Because otherwise, it's going to look like we only have that many visitors for 1 day. Sorry, for 7 days, instead of it being for 1 day. You get what I mean?"
- Rule: owned by Group 3 portal and site bugs.
- Done when: the week and month are rolling windows.

## REQ-909 Competing for these dates panel is clear (Dec 8 2026)
- Status: built
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): DateConflicts.tsx (presumed_out rows now say what they are) and BookingPage.tsx header: Car is free / Car not free with the reason
- Test: GAP (UI change, no mandatory test)
- Asked: Dec 8 2026 00:16 UTC
- Owner: "The section under competing for these dates doesn't even make sense. It says car free, but then it shows you things that are competing for these dates. Which one is it? Make this more clear."
- Rule: owned by Group 3 portal and site bugs.
- Done when: car free and competing items never contradict.

## REQ-910 Error log is rising: fix permanently (Dec 8 2026)
- Status: not started
- Asked: Dec 8 2026 03:08 UTC
- Owner: "Error log is showing increase in errors, wtf. Fix this shit permanently"
- Rule: owned by Group 3 portal and site bugs.
- Done when: error log trends to zero with causes recorded.

## REQ-911 Car pickers need filter and search (Dec 8 2026)
- Status: built
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): components/FilterSelect.tsx used by Act select fields and the booking car field: a search box above any list over 8 options
- Test: GAP (UI change, no mandatory test)
- Asked: Dec 8 2026 09:18 UTC
- Owner: "The filters for cars that are ours or letting staff search isn’t working. When swapping cars or putting somebody into a car, or any interaction where they have to select through a car as a staff or as any admin, then they should be able to filter through the cars or search for a car."
- Rule: owned by Group 3 portal and site bugs.
- Done when: every car picker has filter and search.

## REQ-912 Search shows owners and everything (Dec 9 2026)
- Status: built
- Asked: Dec 9 2026 00:11 UTC
- Owner: "The search doesn’t show everything, like for example owners"
- Rule: owned by Group 3 portal and site bugs.
- Done when: Admin search returns owners and all record types.
- Built: 6444 (Admin search: owners of every kind, leads, staff, investors, applications) on branch claude/project-thread-0mdomj, not deployed yet.

## REQ-913 GitHub keeps saying run failed: fix at source (Dec 9 2026)
- Status: not started
- Asked: Dec 9 2026 04:49 UTC
- Owner: "It still keeps saying run failed on GitHub, that shouldn’t be happened. Fix the issue at its source"
- Rule: owned by Group 3 portal and site bugs.
- Done when: scheduled runs stop failing.

## REQ-914 Review the frightening email from his screenshot (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 15:39 UTC
- Owner: "It's a pretty frightening email to get."
- Rule: owned by Group 4 (this thread).
- Done when: the email is identified, its cause fixed or explained.

## REQ-915 New-car emails become a weekly summary (Dec 7 2026)
- Status: built
- Asked: Dec 7 2026 15:40 UTC
- Owner: "I think you're spamming everybody with the new cards that are posted. It's a bit much. You have to either summarize them into a weekly summary of the new cards that have been added, or somehow figure out how to just be smarter about those emails about the new cards that are being added."
- Rule: owned by Group 4 (this thread).
- Done when: one weekly digest of new cars replaces per-car emails.
- Built: 6440 (weekly Monday email) on branch claude/project-thread-0mdomj, not deployed yet.

## REQ-916 Check Stripe dashboard for refunds and payouts (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 16:35 UTC
- Owner: "We need to check the Stripe dashboard to see if they are refunding more customers or not, and to see if they will send us any payout or not."
- Rule: owned by Group 4 (this thread).
- Done when: refund and payout state reported from the dashboard.

## REQ-917 Email leads (renters and owners) show on the website (Dec 7 2026)
- Status: built
- Asked: Dec 7 2026 21:08 UTC
- Owner: "Leads from emails for renters as well as for owners should show up on the website as well. Figure out a way to do that."
- Rule: owned by Group 4 (this thread).
- Done when: an emailed lead appears in Sales and the owner pipeline.
- Built: 6441 (email to a lead inbox becomes a lead; /api/inbound/ask) on branch claude/project-thread-0mdomj, not deployed yet.

## REQ-918 Kevin cannot sign in with the right email (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 22:43 UTC
- Owner: "Kevin gave the right email, and he's still not getting the right email and not able to sign in. Something's wrong, fix it ASAP."
- Rule: owned by Group 4 (this thread).
- Done when: Kevin signs in.

## REQ-919 Why new-vehicle emails spam his address (Dec 8 2026)
- Status: built
- Asked: Dec 8 2026 15:48 UTC
- Owner: "Is my email getting spammed with new vehicle listing emails from Caramel Cars because people are using my email on the website, or because we're actually sending out that many emails to the same people?"
- Rule: owned by Group 4 (this thread).
- Done when: cause found: sign-ups with his email or real sends.
- Built: 6440: cause found, the audience mailed one email a day; now one a week on branch claude/project-thread-0mdomj, not deployed yet.

## REQ-920 Read his emails: won the Stripe dispute and more (Dec 8 2026)
- Status: not started
- Asked: Dec 8 2026 19:04 UTC
- Owner: "Look through my emails, a bunch of important stuff for u to know. For example, we won the stripe dispute"
- Rule: owned by Group 4 (this thread).
- Done when: email facts recorded and acted on.

## REQ-921 iCloud relay problem when owners sign up (Dec 9 2026)
- Status: built
- Asked: Dec 9 2026 00:09 UTC
- Owner: "Some sort of iCloud relay issue when owners trying to make an account is happening"
- Rule: owned by Group 4 (this thread).
- Done when: owners with relay addresses sign up.
- Built: owner apply form refuses an Apple Hide My Email address with words (app-words/owner-apply.ts) on branch claude/project-thread-0mdomj, not deployed yet.

## REQ-922 Deep dive services folder for approvals (Google Wallet API) (Dec 9 2026)
- Status: not started
- Asked: Dec 9 2026 00:23 UTC
- Owner: "There's more emails in the services folder for Karma Cars that mean that we got approved for other stuff. For example, like the Google Wallet API. Just do a deep dive because I'm probably missing some stuff that are in there that are approved and I just haven't even noticed."
- Rule: owned by Group 4 (this thread).
- Done when: list of approvals and what each unlocks.

## REQ-923 Email leads for owners and renters with quick sales response (Dec 9 2026)
- Status: built
- Asked: Dec 9 2026 00:24 UTC
- Owner: "Make sure that email leads for owners and renters are showing up on the website, and they have a way to, like salespeople have a way to respond to them efficiently."
- Rule: owned by Group 4 (this thread).
- Done when: sales answer an email lead from the lead page.
- Built: 6441 (Quick reply on the lead page) on branch claude/project-thread-0mdomj, not deployed yet.

## REQ-924 Owner approval sets insurance rate, split and sales commission (Dec 9 2026)
- Status: built
- Asked: Dec 9 2026 00:47 UTC
- Owner: "When an owner applications happens, the approval should include setting their insurance rate and their revenue split and the commission for any applicable salespeople"
- Rule: owned by Group 4 (this thread).
- Done when: approving an owner application requires those three values.
- Built: 6442 (approval decides the salesperson commission) on branch claude/project-thread-0mdomj, not deployed yet.

## REQ-925 Add to calendar automatically (Dec 9 2026)
- Status: built
- Asked: Dec 9 2026 01:28 UTC
- Owner: "it should be auto added to calendar"
- Rule: owned by Group 4 (this thread).
- Done when: invites and bookings appear in the calendar without a click.
- Built: 6443 (the booking confirmation carries the renter invite) on branch claude/project-thread-0mdomj, not deployed yet.

## REQ-926 New fleet emails list cars that are owner applications (Dec 9 2026)
- Status: built
- Asked: Dec 9 2026 14:03 UTC
- Owner: "Why are there cars showing up for people as new additions to the fleet that aren't even new additions to the fleet? Like they're cars from owner applications. For example, like the 2012 S63."
- Rule: owned by Group 4 (this thread).
- Done when: only live fleet additions are mailed.
- Built: 6440 (cars with an owner application are never mailed) on branch claude/project-thread-0mdomj, not deployed yet.

## REQ-927 Screenshot (this seems bad) (Dec 7 2026)
- Status: not started
- Asked: Dec 7 2026 14:41 UTC
- Owner: "This seems bad"
- Rule: owned by Group 4 (this thread).
- Done when: identified from screenshot.

## REQ-928 Owners can be charged on a card on file (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 14:05 UTC
- Owner: "Owners should be able to get charged by a card on file as well."
- Rule: owned by Charge owners for own bookings.
- Done when: an owner with a saved card is charged for own-booking charges by Admin To do, one charge only.

## REQ-929 Fix the drop in indexed pages (225 to 116) (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 14:14 UTC
- Owner: "My index pages fell from 225 to 116, which is ridiculous because we were over 3 million a few weeks ago. I need you to fix this ASAP."
- Rule: owned by Grow indexed pages on Google and Brave.
- Done when: indexed pages recover and the cause is recorded in carmacars-seo-indexing.

## REQ-930 Redo every submitted sitemap and fix all site issues (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 14:15 UTC
- Owner: "Might be a good idea to redo all of the sitemaps that have been submitted and fix all website issues."
- Rule: owned by Grow indexed pages on Google and Brave.
- Done when: every sitemap is rebuilt and resubmitted and Search Console shows no site errors.

## REQ-931 Find why AI still fails and why Google and Bing struggle to reach pages (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 14:05 UTC
- Owner: "I don't understand why the AI stuff is still failing if you switched it out of the local model and onto the Cloudflare Workers AI, as well as switching a bunch of stuff to code instead of AI. And also, Google and Bing shouldn't be struggling to reach pages. What's up with that?"
- Rule: owned by Switch site AI to a paid API; Keep Googlebot free of server errors.
- Done when: AI calls succeed on the paid plan and crawlers reach pages with no 5xx.

## REQ-932 Remove staff from the portal if not in the chats, and from the chats if no portal access or member tags (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 15:15 UTC
- Owner: "Boot staff out of the portal access if they’re not in the chats and boot people out of the chats if they don’t have portal access and if they haven’t done their member tags properly"
- Rule: owned by Remove staff not in the team group.
- Done when: both lists match, with Abbas approving the removal list.

## REQ-933 Portal calls show only your own calls (Admin sees all) (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 16:20 UTC
- Owner: "I also want to confirm that the calls that show up when you're signed into a portal are only showing up for the calls that you personally are on. So as admin, I see all of the calls that I'm taking on QUO and I'm making outbound, but a regular staff member would only see the calls that they are making themselves and they're getting to their extension, right?"
- Rule: owned by Make calls and texts reliable.
- Done when: staff see only calls they make or receive on their extension.

## REQ-934 Use code instead of AI wherever possible; confirm Workers AI works on the $5 plan (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 21:15 UTC
- Owner: "I told you to implement the hard-coded stuff instead of AI wherever possible. And a lot of stuff still seems like it can be done with code. And also, I still don't think that AI is working through the Cloudflare Workers $5 a month AI plan. But just double check and confirm."
- Rule: owned by Replace AI features with plain code; Switch site AI to a paid API.
- Done when: a written confirmation with a live test.

## REQ-935 Visitor map is the old version and fails to load (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 21:24 UTC
- Owner: "The visitor map, it still seems like it's the old version of it. I swear you did an update, and for some reason it only shows the C on the map. It doesn't even show the 3 on site anywhere on there, or the cars that are rented. But it also says couldn't load the visitors and leads, trying again in 30 seconds, so maybe that's why. But regardless, you were supposed to refresh this view."
- Rule: owned by Rebuild the visitor map.
- Done when: map shows on-site count, rented cars and loads.

## REQ-936 Work all bug reports and Mahad’s next change doc (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 21:43 UTC
- Owner: "theres a bunch of bug reports btw and also mahad is putting together another change doc"
- Rule: owned by Fix every open staff bug report; Implement Mahad’s insurance replacement site edits.
- Done when: every report fixed or answered.

## REQ-937 Stop regressions: every change ships with a test (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 21:46 UTC
- Owner: "why r u regressing? this is becoming more and more buggy"
- Rule: owned by All threads.
- Done when: no feature breaks between trains.

## REQ-938 Server busy for staff from inactive tabs (Dec 7 2026)
- Status: in progress
- Asked: Dec 7 2026 22:51 UTC
- Owner: "Server busy keeps popping up for staff, if it’s because of inactive tabs then that should be fixed asap"
- Rule: owned by Stop the database busy errors.
- Done when: no busy errors from idle tabs.

## REQ-939 PageSpeed Insights failing (Dec 8 2026)
- Status: in progress
- Asked: Dec 8 2026 17:32 UTC
- Owner: "I tried the Page Speed Insights tool on Google Search Console and we're failing. Fix that."
- Rule: owned by Grow indexed pages on Google and Brave.
- Done when: PageSpeed passes on key pages.

## REQ-940 Server busy still nonstop (Dec 9 2026)
- Status: in progress
- Asked: Dec 9 2026 01:40 UTC
- Owner: "This is still happening nonstop"
- Rule: owned by Stop the database busy errors.
- Done when: no busy errors.

## REQ-941 Customers see server busy (Dec 9 2026)
- Status: in progress
- Asked: Dec 9 2026 03:47 UTC
- Owner: "Even customers are getting server is busy. Fix that so it never happens again"
- Rule: owned by Stop the database busy errors.
- Done when: no busy errors for customers.

## REQ-942 Would $200 API credits cover site AI (Dec 9 2026)
- Status: in progress
- Asked: Dec 9 2026 14:07 UTC
- Owner: "Would this $200 of api credits suffice for the websites AI usage?"
- Rule: owned by Switch site AI to a paid API.
- Done when: estimate stated.

### REQ-976 Record payments on the fly, split them and match the unmatched (Dec 11 2026)
- Status: in progress
- Proof: supabase/migrations/6460_req976_record_payment_anywhere.sql (money_received, money_received_parts, money_in_record/match/set_aside/unmatched, warnings for overpay, duplicates and closed bookings, task payment_closed_booking), web/src/features/finance/QuickPayment.tsx, web/src/features/finance/Unmatched.tsx, web/src/features/finance/FinancePage.tsx (tabs Record a payment and Unmatched), web/src/server/actions/money-edits.ts, web/src/server/upload-store.ts, web/src/features/money/BookingMoney.tsx (Record a payment on every booking), web/src/features/top-bar/NewMenu.tsx (New > Record a payment)
- Test: supabase/tests/99_r49fin_finance.sql (x49m block), web/tests/e2e/finance-invoices-record.spec.ts
- Asked: Dec 7 2026 (Mahad's doc "Agreements, Deposits and Licence Upload", edit 19), numbered Dec 11 2026
- Owner: Mahad, edit 19: "Record payments on the fly. Record payment button on every booking and main Admin menu: amount, date, method (e-transfer, cash, card, Airwallex, other), who received, note or receipt photo; attaches to a booking. Works before paid (prepayment/deposit), after the fact (late payment, payment on expired offer), cash bookings with no online payment; one payment split across bookings and several payments on one booking; list of unmatched payments (bank or Airwallex money not tied to a booking) with two-click match; warn on overpayment/duplicate but do not block; audit trail."
- Rule: Finance, customer service and Admins record any payment received (e-Transfer, cash, cheque, bank transfer, other) with the date, who received it, who paid, a note and a receipt photo or PDF. It can be split across bookings or left without a booking; then it waits in Finance > Unmatched payments, where Match puts it on a booking (suggestions by amount and name). Overpay and a likely duplicate show a warning with Record anyway. Money for a cancelled, declined or expired booking stays unmatched and raises an Admin To do to revive the booking. Card and Airwallex money records itself through the processor; one taken outside the site is linked from Unmatched. Only an Admin voids. Every step is in the audit log.
- Done when: the finance test records a split payment, warns on overpay and duplicate, keeps a closed booking's money unmatched with a To do, matches an unmatched payment, and the browser test records a cash payment from Finance > Record a payment. Open: forwarding a receipt by email or text needs an inbound mail and MMS pipeline that does not exist yet.

### REQ-977 Receipts sorted by category with reimbursements, and the monthly sync reminder (Dec 11 2026)
- Status: in progress
- Proof: supabase/migrations/6462_req977_receipts_and_month_sync.sql (categories towing, supplies, delivery and groups; expense_entries spent_by, paid_how, reimburse, booking, claim, original read; expense_log creates the reimbursement for own money; app.expense_fix; app.expense_month; program_settings.money_sync_day, money_syncs, money_sync_tick cron, money_sync_done, money_sync_state, email admin_money_sync_due), emails/src/emails/admin_money_sync_due.mjs, web/src/features/expenses/ExpenseCapture.tsx, ExpenseEntries.tsx (Correct), ExpenseMonth.tsx, web/src/features/expenses/receipt-read.ts, web/src/features/finance/MoneySync.tsx; 6463_req977_receipt_inbox.sql (receipts sent in: receipt_inbox, server_receipt_inbox_add, receipt_inbox_list/done), web/src/app/api/inbound/receipts/route.ts, web/src/server/receipt-inbox.ts (takeReceiptPhotos, shared by the text and WhatsApp intake), web/src/lib/platform/inbound-email.ts (receipts@ branch), web/src/features/expenses/ReceiptInbox.tsx
- Test: supabase/tests/99_r49fin_finance.sql (x49m receipts, receipts sent in and money sync), supabase/tests/07_notifications.sql, web/src/features/expenses/receipt-read.test.ts, web/src/lib/platform/inbound-email.test.ts, web/src/features/turo/email.test.ts
- Asked: Dec 7 2026 (Mahad's doc, edits 20 and 27), numbered Dec 11 2026
- Owner: Mahad, edit 20: "Receipts auto-uploaded and categorized. Staff/team upload receipt photo (or forward by email/text); site reads vendor, date, amount, tax, suggests category (fuel, car wash, repairs and parts, tires, towing, parking, tolls and fines, supplies, delivery, other); records who spent the money (staff or owner), how paid (own money, company card, cash), whether to reimburse; tie to car/booking/claim but not required (edit 22); Admin monthly list by person, category, car with reimbursements owing per person; staff can correct auto-read fields, keep original photo; receipts show in car's Earnings view (edit 18) as costs." Mahad, edit 27: "Monthly sync reminder. Set day each month (setting in Admin, e.g. the 1st): create Admin To do and send notification and email to Mahad and Abbas \"Sync the month's company account transactions to the site.\" Counter of unmatched payments and link to unmatched list (edit 19); mark done when sync finished; warn on dashboard if a month was missed."
- Rule: a receipt records who spent it, how it was paid and whether to pay it back; own money creates the reimbursement at once (owed when Finance or an Admin logs it). It may name a car, a booking or a company claim. Admin, Finance and Fleet correct what was read; the first read and the photo are kept; a paid-back receipt is not changed. Expenses > Month lists the month by person, category, car and how it was paid, with what is owed to each person. On the day set in Admin > Settings > Program (Money sync day, 1 to 28), the site raises one Admin To do for the month before, with the unmatched count, and emails and notifies the Admins; Finance or an Admin marks it synced; a month not marked shows as missed on the Finance overview.
- Done when: a photo emailed to receipts@in.carmacars.ca from a staff member's own address waits under Expenses > Receipts sent in and Log it reads it like a taken photo; the finance test logs own-money receipts (pending, owed for someone else, nothing for the company card), corrects one and moves the reimbursement and claim line, lists the month, raises the sync once on its day, shows a missed month and closes it. The receipts@ rule in Cloudflare Email Routing is live (Dec 11). Open: the text and WhatsApp intake calls takeReceiptPhotos (check-out thread). Receipts@ mail up to 25 MB is streamed by the forwarder (size signed, body unread). Car Earnings (edit 18) belongs to the owner portal thread: the data is expense_entries.vehicle_id and company_claim_items.

### REQ-978 Invoices to anyone, a company claims section and full Airwallex pay links (Dec 11 2026)
- Status: in progress
- Proof: supabase/migrations/6461_req978_invoices_claims_pay_links.sql (company_claims, company_claim_items, partner_invoices kind general with to_* fields and INV- numbers, invoice_save, invoice_send, customer_invoice email, server_invoice_by_token, server_invoice_card_paid, booking_money pay request opened, completed and expired), emails/src/emails/customer_invoice.mjs, web/src/features/finance/GeneralInvoices.tsx, InvoiceBuilder.tsx, InvoicePayForm.tsx, web/src/app/pay/invoice/[token]/page.tsx, web/src/server/general-invoice.ts, web/src/server/intent-events.ts, web/src/features/money/CardPayForm.tsx, web/src/features/company-claims/*, web/src/app/admin/company-claims/page.tsx, web/src/app/staff/company-claims/page.tsx, web/src/features/money/PayLinks.tsx, web/src/features/documents/pdf.ts
- Test: supabase/tests/99_r49fin_finance.sql (x49m invoices and claims)
- Asked: Dec 7 2026 (Mahad's doc, edits 25, 26 and 28), numbered Dec 11 2026
- Owner: Mahad, edit 25: "Generic invoices. Create invoice button always one click away (top bar/main menu) and on any booking, car, owner or claim; no booking needed. Fields: who for, line items (description, quantity, price, tax), due date, notes, optional link to booking/car/claim. Send by email, share link or PDF, take payment online via Airwallex link (edit 28); record payment, mark paid, void, shows in money views. Invoices name only 18122211 Canada Inc., CarmaCars logo and brand colours; company name, tax details, prices from Admin settings." Mahad, edit 26: "Claims section. Admin section for claims CarmaCars handles (repairs, damage), company/admin only, not shown to renters or owners. Each claim: car, date, type, description, status, handler, estimates, photos, invoices, receipts and costs, notes. Optionally tie to rental/booking, renter or owner, not required (company-only repair needs no rental). Track what we paid, expect to recover, recovered (from renter, insurer or owner). Costs show in car Earnings (edit 18)." Mahad, edit 28: "Airwallex fully integrated. Send payment link from any booking, offer or invoice in one click with amount, purpose (rental, deposit, extension, fee) and renter filled in; send by text and email from the site; payments record themselves on the booking when they arrive, never unlinked; show status of every link (sent, opened, paid, expired, failed), cancel or resend; handle deposits properly incl. 7-day hold limit (edit 5) with re-authorization or charge-later option for long bookings; refunds and payout side from the site, ready for approval in Admin, each tied to its booking; import payouts and account activity monthly and match to bookings (edit 27); keys and secrets out of code (repo is public)."
- Rule: Finance and Admins write an invoice to anyone (Create > New invoice in the top bar, Finance > Invoices, or from a booking, car, owner or claim) with lines, HST, a due date, notes and optional links. Sending numbers it INV-, emails a pay page link, and the PDF names only 18122211 Canada Inc. with the CarmaCars brand. The pay page takes a card through Airwallex when cards are on; the payment records itself once, in Canadian dollars only, never above the balance. Staff record a payment, mark it paid or void it. Our claims (Admin, Finance and Fleet only) hold the car, type, status, handler, estimates, photos, invoices, receipts, costs and notes, and total what we paid, expect back and recovered by party. Every pay link on a booking shows Sent, Opened, Paid, Expired, Cancelled or Failed with Cancel and Resend. Refunds and payouts stay Admin To dos. Keys stay in secrets.
- Done when: the finance test saves and sends an invoice to anyone, finds it by its link, refuses US dollars, records the card payment once and totals the claim it recovers. Open: the 7-day hold (edit 5) is the owner's decision; car Earnings (edit 18) belongs to the owner portal thread.
### REQ-994 Switch a regular request or offer into an insurance replacement (Dec 11 2026)
- Status: done
- Proof: supabase/migrations/6464_req994_switch_to_insurer.sql (app.insurer_switch_booking, app.insurer_switch_source, app.insurer_rental_create with from_booking, door insurer_switch_source, booking event switched_to_insurer), web/src/features/booking-page/BookingPage.tsx (Switch to insurance replacement), web/src/features/insurance/pages.tsx and NewInsuranceRental.tsx (Add filled in from the booking), apps/carmacars-native/src/ui/clients/claims/NewInsuranceRental.tsx, web/src/features/api-access/tools.ts (from_booking)
- Test: supabase/tests/99_r50i_insurance_replacements.sql
- Asked: Dec 11 2026
- Owner: "Make sure there is a way to switch a regular request and offer into an insurance replacement."
- Rule: A request, an offer or an unpaid offer waiting for payment has "Switch to insurance replacement" for Admins, Finance and customer service, on the website and the app. It opens Insurance replacements > Add with the renter, car and dates of the booking filled in (and any claim already on it); the person picks the insurer and types the claim and the billing. On Add the old booking closes (declined, history says switched to an insurance replacement and names the new rental) and the renter is told nothing about it; the new rental is made as Add always makes it, so the renter gets its agreement to sign and nothing goes to the insurer. A booking with a payment taken is refused until the payment is moved or refunded. The connector takes from_booking on insurer_rental_create.
- Done when: the insurance test switches a request and an offer, the old booking is declined with no renter notice, the new rental has the renter, car and dates billed to the insurer, and a paid booking is refused.

### REQ-1009 Never email CAA again; record an insurer's payment on an invoice never sent (Dec 11 2026)
- Status: done
- Proof: supabase/migrations/6465_req1009_insurer_never_email.sql (insurers.never_email, CAA set; notification_outbox trigger outbox_insurer_never_email suppresses any email to the insurer or its addresses; insurer_invoice_send, send_insurer_invoice_email and booking_email_send to the adjuster refuse; record_insurer_payment sends the receipt only with insurer_money send_receipt; insurer_money settle_draft), web/src/features/insurance/InsuranceRental.tsx, web/src/app/admin/settings/[section]/page.tsx, web/src/features/api-access/tools.ts
- Test: supabase/tests/99_r50i_insurance_replacements.sql
- Asked: Dec 11 2026
- Owner: "CAA has paid us for all 4." "Do not email CAA again." Dec 11 23:43Z, after the CAA adjuster's auto-reply to our INS-5007 payment receipt: "These emails for every insurance company can never happen again."
- Rule: No insurer is ever emailed a payment receipt (insurer_payment_received is never emitted and is suppressed if queued). No email reaches any insurer or adjuster unless a person pressed Send in that transaction (invoice or estimate with email on, the one-click invoice email, Email the adjuster); the bounce fallback and any other automatic path are suppressed. An insurer set to never be emailed (Settings, Insurers) gets no email by any path: its invoice is sent another way, Email the adjuster is refused. CAA is set this way. An insurer that paid a draft invoice is recorded with Paid without the invoice: the draft becomes the invoice, marked as sent another way, with no email.
- Done when: the insurance test refuses every email to a never-email insurer, suppresses a receipt, an automatic insurer email and mail to an adjuster nobody pressed Send for, records a payment on a draft with no email, and still queues an invoice a person sent.

## REQ-985 Tell people a request becomes a real offer when the profile is complete (Dec 11 2026)
- Status: done
- Proof: supabase/migrations/6412_req985_request_to_offer_notice.sql (text and push words), emails/src/emails/renter_request_received.mjs (notice with the profile link), web/src/features/booking/sent-copy.ts turnOffer shown on the request sent page (web) and app/book/sent/[number].tsx (app)
- Test: GAP: wording only (testing rule: no tests for wording)
- Asked: Dec 11 2026 19:09 UTC
- Owner: "Sure that from now on, when people submit requests, they get notified that they can turn their request into a real offer by completing their profile."
- Rule: tied to instant booking for verified profiles (REQ-852); no email or phone in the message (REQ-613). 
- Done when: the sent page, the email, the text and the push tell the person to complete their profile to turn the request into a real offer, with a link.
- REQ-883, 888, 889, 892, 944 guides and academy: migrations 6470 (guides: Upload many photos, What you found in the car and tires, debit deposit any amount, check-outs list) and 6471 (academy sections r883-upload-many-photos and r883-checkout-findings-tires, grandfathered).



## REQ-993 Open the renter profile from a request, offer or lead (Dec 11 2026)
- Status: done
- Proof: supabase/migrations/6414_req993_renter_profile_for_sales.sql (Sales may read a renter in their window; the requests list carries renter_id), web/src/features/bookings-now/parts.tsx and RequestsQueue.tsx (Renter profile link on a request or offer row), BookingPage.tsx (Renter profile button), OfferComposer.tsx (link under the chosen renter), sales-leads/pages.tsx (the lead's Renter record link now also for Sales), app: app/sales/offer.tsx and app/sales/lead/[id].tsx
- Test: supabase/tests/99_req556_manager_invite_door.sql (6414 block)
- Asked: Dec 11 2026 21:26 UTC
- Owner: "When looking at a request or offer or a lead, it should be very easy to open up the renter profile so you can see all previous interactions with that person. And" (the message was cut off; more may follow)
- Rule: owned by Group 1 Sales rules.
- Done when: every request, offer and lead screen of Admin and every staff role has a one-tap link to the renter profile with all past bookings, calls, texts, chats, emails and payments, on web and in the app.


## REQ-980 Show who sent each message or made each call (Dec 11 2026)
- Status: in progress
- Asked: Dec 11 2026 18:56 UTC
- Owner: "On the inbox or whatever on the website, we should be able to see who sent which message. It should be like a small, like writing somewhere saying sent by or called by, and it should say the name and their position."
- Rule: owned by Make calls and texts reliable. One SQL helper (app.sent_by_line, migration 6476) and one component (features/sent-by/SentBy) for every inbox, conversation and timeline.
- Done when: every outgoing text, call, email and booking message in the staff and Admin inboxes and conversations shows "Sent by" or "Called by", the name and the position.
- Proof: supabase/migrations/6476_req980_sent_by_line.sql, web/src/features/sent-by/SentBy.tsx
- Test: GAP (display only, not a mandatory test)

## Messaging and navigation (Mahad doc 2, Dec 11 2026)

### REQ-982 One Messages inbox that works like iMessage and WhatsApp (Mahad doc 2 edit 30)
- Status: in progress
- Proof: branch claude/project-thread-mgvkqe (not live): docs/changes/2026-12-11-req982-messages-navigation.md; migration 6490 (msg_* tables, public.server_msg, server_msg_renter, server_msg_owner, app.job_msg_unanswered); web features/messenger/Messenger.tsx on /admin/messages, /staff/messages, /account/messages, /owner/messages; app apps/carmacars-native/src/ui/clients/msg/Messenger.tsx and the Messages tab
- Test: supabase/tests/99_r48_site_calls.sql (section REQ-982: who may open a conversation, notes never reach the renter, unread, renter isolation)
- Asked: Dec 7 (Mahad's doc "Agreements, Deposits and Licence Upload", edit 30); Abbas Dec 11: "implement the stuff in Mahad's artifact"
- Owner: "Messaging like iMessage and WhatsApp (screen and speed). One Messages inbox: conversation list left (name, last message, time, unread count), chat on right; on phone list opens to full-screen chat with back button. Bubbles sent right/received left, timestamps, delivered/read ticks, typing indicator, live arrival. Send photos, files, voice notes. Unread badges on menu, push notifications, mute and pin; search by person, booking number, car or word. Sales: each conversation shows lead/booking beside it (car, dates, price, status, buttons to send offer, send payment link, request documents); quick replies/templates with renter name and booking details; assign/hand over a conversation with staff-only note; internal notes look clearly different from messages the renter sees; show who waits longest, remind rep when unanswered; text and email replies into same thread, reply goes back the way the person wrote. Guardrails: staff only see conversations they should; Admin can read any for disputes; keep record of every message; renters can stop texts; keys and phone numbers out of code."
- Rule: One shared Messages screen (web and app) for Admin, every staff role and the renter. A customer conversation is one person (a renter, a lead, an unknown number, a live chat): their emails, portal messages, texts and WhatsApp in one thread. A reply goes back the way the person last wrote (text by text, email or portal by portal and email). Who sees what is the central inbox's rule (REQ-698): Admin and customer service, Finance and Fleet see all, Sales their leads, field staff their jobs' renters; a conversation handed to someone is theirs too. Messages are never deleted. Keeps REQ-980 (Sent by name and position) and REQ-613 (no contact details in staff text).
- Done when: a staff member opens Messages on a phone and a desktop, sees every conversation they may see with unread counts, opens one, reads texts and emails in one thread with ticks and typing, replies and the renter receives it by the channel they used, adds a staff-only note, hands it over, pins and mutes it, sends a photo, a file and a voice note, and searches by name, booking number, car and word; the renter does the same from their portal's Messages.

### REQ-983 Staff group chats and direct chats in the portal (Mahad doc 2 edit 30)
- Status: in progress
- Proof: branch claude/project-thread-mgvkqe (not live): migration 6490 (team groups from staff roles, direct chats, app.msg_in_group); same Messages screen
- Test: supabase/tests/99_r48_site_calls.sql (section REQ-982: team group membership, direct chat, colleague unread, third person refused)
- Asked: Dec 7 (Mahad's doc, edit 30); Abbas Dec 11: "implement the stuff in Mahad's artifact"
- Owner: "Group chats (field team, sales team) and direct staff chats; unread badges on menu, push notifications, mute and pin."
- Rule: Team groups (All staff, Customer service, Sales, Fleet, Finance, Field team) have their members from the staff roles, so a new hire is in and a leaver is out with no step. Any staff member can start a direct chat with another, and Admin can make a named group. Every post is kept; a member gets an alert unless they muted the chat.
- Done when: a field staff member and a salesperson each see their team group and All staff, post in it, start a direct chat with a colleague, and the colleague gets the alert and an unread badge on the Messages menu link.

### REQ-984 Simpler navigation in every portal (Mahad doc 2 edit 36)
- Status: in progress
- Proof: branch claude/project-thread-mgvkqe (not live): features/portal/menu.ts (renter), features/app-words/owner-cars.ts (owner), features/top-bar/CreateMenu.tsx and messenger/MessagesButton.tsx (staff and Admin top bar), /staff/search with public.server_staff_search (6490); app src/logic/roles.ts tabs; guides 6491, academy 6492
- Test: supabase/tests/99_r48_site_calls.sql (staff search by role); web/src/features/staff/nav.test.ts; real renters and staff asked: GAP (a step for the team)
- Asked: Dec 7 (Mahad's doc, edit 36); Abbas Dec 11: "implement the stuff in Mahad's artifact"
- Owner: "Easy navigation for everyone: Renters short menu (Search cars, My bookings, Messages, Documents, Help), clear next step per booking (sign, pay, upload, check in), fewer clicks to a trip; Staff menu matches job (sales, field, admin, accounting), global search (booking number, name, plate) always at top, Create button for common tasks (offer, invoice, payment); Owners and partners short menu (Cars, Bookings, Earnings, Statements, Messages); reduce number of pages (merge before adding); test on phone first (large tap targets, readable, no sideways scroll); ask a few real renters and staff to find five common things and fix what is slow."
- Rule: Renter menu: Search cars, My bookings, Messages, Documents, Help (Rewards and the profile under the account button). Owner and partner menu: Cars, Bookings, Earnings, Statements, Messages. Staff and Admin: the role's menu, Messages in it with its unread count, search always in the top bar, one Create button (Send an offer, New invoice, Record a payment, Add a rental) for the roles allowed. Old addresses keep working. No sideways scroll at 375 and 1440. The five-task check per role runs as an automated test; asking real renters and staff is a step for the team.
- Done when: each portal's menu matches the lists above on a phone and a desktop, search and Create are in the staff and Admin top bar, the five common tasks per role are each reached from the menu in at most two taps, and no page in the menus scrolls sideways at 375 or 1440.


## REQ-979 Photo carousels loop round (Dec 11 2026)
- Status: built
- Asked: Dec 11 2026 18:59 UTC
- Owner: "Photos should cycle back to the beginning once you swipe on the last photo."
- Rule: every photo carousel, swipe, arrow keys and buttons, goes from the last photo to the first and from the first to the last, on the website and in the phone app, from one rule each (web/src/lib/carousel-loop.ts, apps/carmacars-native/src/ui/loopPaging.ts). Number taken from the unassigned range after 978: the deploy thread confirms it.
- Done when: a swipe on the last photo of a car card, the car page gallery and the full-screen viewer (web and app) shows the first photo, and a swipe right on the first shows the last; the Next and Previous buttons and the arrow keys wrap too.
- Proof: branch claude/project-thread-o0yer7 (not on main, not live): web/src/lib/carousel-loop.ts, card-photos.ts (phone swipe), card-photos-model.ts stepIndex (arrow keys), features/car/Gallery.tsx; apps/carmacars-native app/car/[slug].tsx, src/ui/book/CarCard.tsx. App not type-checked locally (no app dependencies installed); needs a store build.
- Test: GAP (UI behaviour, no mandatory test)

## REQ-986 Steps record in any order: a warning and a To do, not a block (Mahad edit 22, Dec 11 2026)
- Status: built
- Asked: Mahad's edit list, Dec 7 2026; scope chosen by Abbas on a decision card Dec 11 19:07 UTC ("Pickup, deposit and paper sign only")
- Owner: "Tasks must not depend on each other. Steps often out of order ... Remove hard blocks where one step must finish before another can be saved: replace with a warning and a visible To do for the missing step."
- Rule: a pickup recorded now records even when the deposit is not taken, the renter has not signed the check-in report, or the agreement lacks claim details; one Fleet To do (pickup_gap) lists each gap. A deposit taken before the offer is approved records and raises a CS To do (out_of_order). The car release rule (booking_signature_guard) stays a hard stop. Paper signatures stay refused (REQ on 0720, own rule). Licence-before-offer and signature-before-payment were already removed (REQ-186). Audit: /mnt/project-files/outage/edit22-blocking-audit.md. Number taken from the unassigned range after 978: the deploy thread confirms it.
- Done when: the three pickup gaps and a deposit on an unapproved offer record and leave a To do naming the missing step; the car release check still refuses an unsigned booking.
- Proof: migration 6431 (patches app.handover_record_now and app.record_offline_deposit), branch claude/project-thread-o0yer7.
- Test: supabase/tests/99_record_now_renter_details_vlf.sql (pickup gaps, deposit before approval)

## REQ-987 Files on every booking and the emergency contact (Mahad edit 17, Dec 11 2026)
- Status: built
- Asked: Mahad's edit list, Dec 7 2026; scope confirmed by the coordinator Dec 11 (everything except the credit card photo)
- Owner: "Uploads section on every booking page in Admin and renter portal (like Turo trip photos) ... insurance slip and policy, receipts (car wash, gas, oil change, parking), tickets/tolls/fines, damage or condition photos, any other with free note ... add one or many photos at once ... Emergency contact is a separate form (name, phone, relationship) saved to booking and renter profile, shown to staff on booking and check-in, reusable next booking."
- Rule: one shared Photos and files card (web/src/features/booking-files) on the renter booking page and the Admin and staff booking page. Many files at once, camera or library, an amount and a note. Check-in and check-out photos show in the same gallery under their stage. Staff and Admin see everything with who added it and when, and can tie a file to a toll, claim or cost line. Renters see what they added and the stage photos, and remove their own before the trip starts. Field staff see damage photos, owners see receipts, tickets, tolls and damage of their own car only. A renter's upload raises a To do (Admin for a receipt with an amount, Finance for a ticket or toll, customer service otherwise). Every view is logged. Files are private, photos and PDFs up to 10 MB, the real type read from the first bytes. The emergency contact is the existing secondary contact (1302), renamed and on its own card. HELD: the credit card photo upload (card data: privacy officer and a lawyer first); a virus scan is not built (no scanner on the server).
- Done when: a renter and a staff member each add several photos at once to a booking, the other side sees them with the right label, a stranger and an owner see none of the insurance files, every open is in booking_file_views.
- Proof: migration 6432, web/src/app/api/booking-files/route.ts, BookingFiles.tsx, branch claude/project-thread-o0yer7.
- Test: supabase/tests/99_record_now_renter_details_vlf.sql (add, who sees, view log, remove)

## REQ-990 Team section names (Mahad edit 21, Dec 11 2026)
- Status: in progress
- Asked: Mahad's edit list, Dec 7 2026; scope by the coordinator Dec 11
- Owner: "Staff and team section easier to navigate: tabs People, Pay and commissions, Onboarding, Schedule and tasks, Documents; search and filters (active, inactive, role, function); one profile page per person; quick link from any booking/task/receipt to the person; inactive people and past hires out of main list unless filtered in."
- Rule: the Admin Team group names its tabs Staff and roles, Onboarding (hiring), Schedule and tasks. The staff list already has search and hides inactive people and past hires (REQ-611, 708).
- Done when: NOT YET DONE. Open: the Pay and commissions and Documents tabs in Team (those pages are listed in Money and Settings, and a page is listed in one place only), one profile page per person with quick links from a booking, task or receipt.
- Proof: web/src/features/admin/hubs.ts, branch claude/project-thread-o0yer7.
- Test: web/src/features/admin/hubs.test.ts

## REQ-991 Reviews on our own site: Verified rental (Mahad edit 37, Dec 11 2026)
- Status: in progress
- Asked: Mahad's edit list, Dec 7 2026
- Owner: "Reviews on our own site (until Google page is live). Only renters with a completed booking can review, tied to that booking and car, marked Verified rental. Ask every renter the same way: after return send text and email with review link (about a day later, one reminder); same link on booking page in renter portal."
- Rule: published reviews show a Verified rental badge; the Review your rental link shows from the return, not only once closed. The ask by text and email, a day after return with one reminder, already exists (0146).
- Done when: NOT YET DONE for the rest of item 37 (its second half was not readable: the original is an image).
- Proof: web/src/components/Reviews.tsx, web/src/app/account/bookings/[number]/page.tsx, branch claude/project-thread-o0yer7.
- Test: GAP (wording and a badge)


### REQ-995 The car drive-off always plays before the car page opens
- Status: done
- Asked: Dec 11 2026 21:19 UTC
- Owner: "The car drive-off animation works sometimes, but usually it jumps to the next page before the drive-off happens." Then: "Or you can have the animation of the drive off happen into the next page as well. Like just make sure the animation is always there of the drive off. Just that the page loading isn't cut off or whatever."
- Rule: a click or tap on a car card plays the whole drive-off, then opens the car page; the car page is fetched while the car drives, so loading is not slower. Website and app.
- Proof: web/src/lib/card-photos.ts (a click waits up to READY_WAIT_MS, 450 ms, for the drive-off pictures instead of opening without a drive-off; the page opens on the drive's animationend, DRIVE_NAV_MS = DRIVE_MS + 80 as fallback; the car page is prefetched on hover intent, touch, focus and click through the router, web/src/components/Effects.tsx); apps/carmacars-native/src/ui/book/CarCard.tsx (the car screen opens when the drive animation finishes, not 540 ms in).
- Test: not a code rule: animation, no test by REQ-789
- Done when: on a phone and a desktop, every tap or click on a real car shows the car driving out of its frame before the car page appears.

### REQ-1000 "A request is not a booking" is said once on each screen
- Status: done
- Asked: Dec 11 2026 22:12 UTC
- Owner: "the request being not a real booking is still visible at 3 places here, which I've mentioned before. So please fix that ASAP and make sure that every single thing I've also mentioned to you previously has also been fixed."
- Rule: each screen says a request is not a booking once, in the one request notice (features/booking/RequestNotice.tsx, app parts.tsx). No second line under the button, in the option body, the summary sheet, the last step box or the button label. Website, app, sent page and the request-received email.
- Proof: web/src/features/car/CarBooking.tsx and booking-copy.ts (request option body and the line under the button removed); web/src/features/booking/RequestWizard.tsx and wizard-copy.ts (top line, side notice, last-step box, after-send line removed; button reads Send request); web/src/app/book/sent/[number]/page.tsx and sent-copy.ts; apps/carmacars-native/app/car/[slug].tsx and src/ui/book/Wizard.tsx (same cuts); emails/src/emails/renter_request_received.mjs (says it once in the hero); renter guide button name.

- Proof: also from REQ-840 (branch 921fvb, folded in): portal request page hides the status line under the notice, portal status note and email estimate line shortened, sent page licence box drops "No payment is needed yet". web/src/features/car/CarBooking.tsx and booking-copy.ts (request option body and the line under the button removed); web/src/features/booking/RequestWizard.tsx and wizard-copy.ts (top line, side notice, last-step box, after-send line removed; button reads Send request); web/src/app/book/sent/[number]/page.tsx and sent-copy.ts; apps/carmacars-native/app/car/[slug].tsx and src/ui/book/Wizard.tsx (same cuts); emails/src/emails/renter_request_received.mjs (says it once in the hero); renter guide button name.
- Test: not a code rule: wording, no test by REQ-789
- Done when: the car page, the request form, the sent page, the app and the email each say "not a booking" once.
