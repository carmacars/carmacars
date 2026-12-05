# Calls and texts reliability (Dec 4)

Branch claude/project-thread-1bleyq, based on r50-hotfix2. REQ text lives on docs-reqs-dec4; the deploy thread sets status and Proof when it merges both.

## Done in this change (client only, no migration)
- REQ-638 mobile call screen minimises: a Minimize button on the call screen turns it into a bar (name, timer, Mute, End); tap the bar to open it again. On a phone an outbound call starts as the bar. Proof: web/src/features/phone/VoiceDock.tsx, voice.ts (setMinimized), phone.css (.vc-bar). Test: web/src/features/phone/voice.test.ts.
- REQ-638 hold music: Hold sends a soft looping tune made in the browser (hold-music.ts, Web Audio, no file to license) into the call in place of the microphone through the SDK's input stream; Resume restores the chosen microphone and the earlier mute. Where the browser has no Web Audio, hold mutes (silence). Test: hold-music.test.ts, voice.test.ts. Not yet heard on a real call: the live smoke test is a phone-to-phone call with Hold pressed.
- REQ-563 call helper on outbound calls: the call screen covered the caller pop-up (which holds the Call helper) on phones, and the pop-up waited for its 10-second read. The bar shows the pop-up, and starting a call asks it to read at once (event cc-call-started, CallerPopup.tsx).
- REQ-715: one more connect when Twilio's socket drops while connecting (31005, 31009, 53000, 53001). The earlier lane (REQ-561) already retries a busy server once and shows the reason.

## REQ-691 every new lead and booking request gets a text and a missed call; leads also an email (migration 5650)
- public.leads kind contact and owner_program: trigger app.lead_first_touch queues the email lead_welcome (notification_outbox, direct like the owner outreach), the text (phone_outbox, thread linked to the lead, no quiet hours (owner Dec 4), no number or address in it) and a lead_first_calls row. Insurer leads get nothing: they must never hear from CarmaCars.
- A renter's own booking request (booking_events kind requested, actor renter): trigger app.request_first_touch queues the text and the missed call (the email already exists: renter_request_received). A refused text (an insurer's renter, 2310) means no call either. A request typed by staff gets nothing.
- Program settings lead_first_touch_enabled turns all of it off.
- The missed call: runLeadFirstCalls (web/src/server/twilio-call.ts) rings from the business number with Timeout 8 and a hangup TwiML. It runs with the texts job (which the server starts the moment a text is queued) and in the five-minute job.
- Test: supabase/tests/99_req691_lead_first_touch.sql (passes on a database built from every migration); catalogue counts in 07 and 71 updated. Live check after deploy: submit a test lead from a team phone number and email. Never use a real customer.

## REQ-549 the CarmaCars contact card (no migration)
- https://carmacars.ca/carmacars.vcf (web/src/app/carmacars.vcf/route.ts, features/phone/contact-card.ts): a vCard named CarmaCars.ca with the logo on the red background (the brand red icon, 320 px PNG) and the public number of Site settings. The first text to a lead or booking requester links it ("Save us as a contact"). A phone that saves it shows the logo and the name on every later text and call from that number. No carrier or app lets a sender set that on the recipient's phone by itself; this is the route that works on every phone. Test: contact-card.test.ts. Not tested on a real phone: open the link on a team phone and save it.

## REQ-564 every event also on the CarmaCars admin Google Calendar (migration 5651)
- Built up to the connect click. admin_calendar_events lists every calendar invite UID (town hall, Admin call, interview, shift) with the state of its copy; a UID is cancelled there only when every attendee's last word is CANCEL. runAdminCalendar (web/src/server/meet/google.ts, run by /api/jobs/meet; the jobs tick runs it while an event waits, app.server_jobs_due wrapped) inserts, rewrites (409) or cancels each event with sendUpdates none, so nobody gets a second invite. Nothing runs while Google Calendar is not connected.
- Owner step (his one click): Admin > Hiring > Connect Google Calendar. Everything then syncs by itself within a few minutes, past 2 days excluded.
- Test: supabase/tests/99_req564_admin_calendar.sql (passes), features/meet/admin-event.test.ts. Not run against Google: the first connect is the live test.
- Interview calls still make their own Meet event until the REQ-322 in-site caller change lands; this sync adds the same events (one extra, without a Meet link) when both run. Say if the Meet calls should be turned off.

## REQ-250 texts: company number, Canada and US only, one reminder of a kind (migration 5652)
- Texts already go only through Quo: Twilio is calls only (no Messages API call in web/src). app.text_drop_reason now drops an automated text to a number that is not +1 and ten digits (a staff member's own reply is left alone), and a reminder text when one of that kind was already sent for the booking. "One reminder" is read as one of each reminder kind a booking: say if the owner meant one reminder text in all. The first-touch texts and calls of 5650 also skip international numbers.
- Test: supabase/tests/99_req691_lead_first_touch.sql (last section).

## REQ-715 calls: BR-455, BR-446, BR-443 coverage and the alert (5652)
- BR-455 and BR-459 (server did not answer, 504, 400): the staff database pool (REQ-561) and the busy-server retry, plus the connect retry here. BR-443 and BR-441 (masked number, "Open the record again"): app.phone_unmask_for (4700) takes the record or booking behind the button; not provable offline. BR-446 (31000 after 17 seconds, "Failed to fetch" at Twilio): the phone's own network dropped the call; a call that was connected is never redialled by itself (it would ring the customer twice), the screen shows the code.
- New: two calls from the site in a row that failed to connect raise one Admin To do an hour (calls_failing). Test: 99_req715_calls_failing.sql.

## Apple and Google contact cards (owner steps, not verified for Canada)
- Apple Business Connect (businessconnect.apple.com) and Google's verified business calls show a logo and name on calls from a registered number. Registration is an account action for the owner; the contact card link (REQ-549) works without it.

## Checked, not changed
- REQ-548: site calls already keep the recording on our storage, delete it at Twilio, transcribe and summarise (twilio-call.ts copyRecording, runCallTranscripts; migration 2995). The business-number and extension-line calls use the same recording path (ring.record). Open: transcription still tries Workers AI first (src/integrations/transcribe/index.ts); the REQ-732 lane owns that routing. No live call was inspected.

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
