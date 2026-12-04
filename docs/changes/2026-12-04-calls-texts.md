# Calls and texts reliability (Dec 4)

Branch claude/project-thread-1bleyq, based on r50-hotfix2. REQ text lives on docs-reqs-dec4; the deploy thread sets status and Proof when it merges both.

## Done in this change (client only, no migration)
- REQ-638 mobile call screen minimises: a Minimize button on the call screen turns it into a bar (name, timer, Mute, End); tap the bar to open it again. On a phone an outbound call starts as the bar. Proof: web/src/features/phone/VoiceDock.tsx, voice.ts (setMinimized), phone.css (.vc-bar). Test: web/src/features/phone/voice.test.ts.
- REQ-638 hold music: Hold sends a soft looping tune made in the browser (hold-music.ts, Web Audio, no file to license) into the call in place of the microphone through the SDK's input stream; Resume restores the chosen microphone and the earlier mute. Where the browser has no Web Audio, hold mutes (silence). Test: hold-music.test.ts, voice.test.ts. Not yet heard on a real call: the live smoke test is a phone-to-phone call with Hold pressed.
- REQ-563 call helper on outbound calls: the call screen covered the caller pop-up (which holds the Call helper) on phones, and the pop-up waited for its 10-second read. The bar shows the pop-up, and starting a call asks it to read at once (event cc-call-started, CallerPopup.tsx).
- REQ-715: one more connect when Twilio's socket drops while connecting (31005, 31009, 53000, 53001). The earlier lane (REQ-561) already retries a busy server once and shows the reason.

## REQ-691 every new lead and booking request gets a text and a missed call; leads also an email (migration 5650)
- public.leads kind contact and owner_program: trigger app.lead_first_touch queues the email lead_welcome (notification_outbox, direct like the owner outreach), the text (phone_outbox, thread linked to the lead, quiet hours respected, no number or address in it) and a lead_first_calls row. Insurer leads get nothing: they must never hear from CarmaCars.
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

## Checked, not changed
- REQ-548: site calls already keep the recording on our storage, delete it at Twilio, transcribe and summarise (twilio-call.ts copyRecording, runCallTranscripts; migration 2995). The business-number and extension-line calls use the same recording path (ring.record). Open: transcription still tries Workers AI first (src/integrations/transcribe/index.ts); the REQ-732 lane owns that routing. No live call was inspected.
