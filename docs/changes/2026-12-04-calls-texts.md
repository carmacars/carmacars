# Calls and texts reliability (Dec 4)

Branch claude/project-thread-1bleyq, based on r50-hotfix2. REQ text lives on docs-reqs-dec4; the deploy thread sets status and Proof when it merges both.

## Done in this change (client only, no migration)
- REQ-638 mobile call screen minimises: a Minimize button on the call screen turns it into a bar (name, timer, Mute, End); tap the bar to open it again. On a phone an outbound call starts as the bar. Proof: web/src/features/phone/VoiceDock.tsx, voice.ts (setMinimized), phone.css (.vc-bar). Test: web/src/features/phone/voice.test.ts.
- REQ-638 hold music: Hold sends a soft looping tune made in the browser (hold-music.ts, Web Audio, no file to license) into the call in place of the microphone through the SDK's input stream; Resume restores the chosen microphone and the earlier mute. Where the browser has no Web Audio, hold mutes (silence). Test: hold-music.test.ts, voice.test.ts. Not yet heard on a real call: the live smoke test is a phone-to-phone call with Hold pressed.
- REQ-563 call helper on outbound calls: the call screen covered the caller pop-up (which holds the Call helper) on phones, and the pop-up waited for its 10-second read. The bar shows the pop-up, and starting a call asks it to read at once (event cc-call-started, CallerPopup.tsx).
- REQ-715: one more connect when Twilio's socket drops while connecting (31005, 31009, 53000, 53001). The earlier lane (REQ-561) already retries a busy server once and shows the reason.

## REQ-691 every new lead gets an email, a text and a missed call (migration 5650)
- public.leads kind contact: trigger app.lead_first_touch queues the email lead_welcome (notification_outbox, direct like the owner outreach), the text (phone_outbox, thread linked to the lead, quiet hours respected, no number or address in it) and a lead_first_calls row. Program settings lead_first_touch_enabled turns all three off.
- The missed call: runLeadFirstCalls (web/src/server/twilio-call.ts) rings from the business number with Timeout 8 and a hangup TwiML. It runs with the texts job (which the server starts the moment a text is queued) and in the five-minute job.
- Test: supabase/tests/99_req691_lead_first_touch.sql (passes on a database built from every migration); catalogue counts in 07 and 71 updated. Live check after deploy: submit a test lead from a team phone number and email; the owner decides which. Never use a real customer.
- Not covered: booking requests and other lead kinds (owner_program, insurer): only contact leads, as the request names "leads" without a kind. Say so if others are wanted.

## Not done yet
REQ-548 gaps, REQ-549, REQ-564 check.
