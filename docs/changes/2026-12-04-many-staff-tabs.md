# REQ-763: 50 to 100 staff tabs open, the site stays up and calls still ring (Dec 4 2026)

## REQ-763 (for docs/owner/requirements.md, next to REQ-561)

### REQ-763 Many staff tabs open at once: no crash, full access, calls still ring
- Status: done on branch claude/project-thread-r4ewt3 (migration 5900), waiting for the release train
- Proof: tests/load/staff-tabs.mjs before and after (below); unit tests lead.test.ts, voice-tabs.test.ts, hub.test.ts; supabase/tests/99_req763_voice_busy.sql
- Test: web/src/lib/tabs/lead.test.ts, web/src/features/phone/voice-tabs.test.ts, web/src/features/live/realtime/hub.test.ts, supabase/tests/99_req763_voice_busy.sql
- Asked: Dec 4 2026, project thread "Keep the site up with 50+ staff tabs"
- Owner: "We will have times when there are more than 20 tabs open for staff, maybe even more than 50. So make sure the website doesn't crash because of that, and everyone has full access during those moments. And also make sure that we're able to still take phone calls in those situations as well."
- Rule: Many open staff tabs never multiply the load on the server or the phone. One tab per browser holds the ringing phone; every tab shows and works an incoming call; hidden tabs do no work.
- Done when: 100 staff tabs open at once on the local stack load with no failure, a staff page stays fast while they are open, each browser registers one phone, and a call rung in any browser is answered from another tab.
- Related: REQ-561, REQ-715, REQ-729.

## What was wrong (before)

- Every staff tab made its own Twilio phone: a voice token request (a database write), a Twilio registration and a presence beat every minute. 20 tabs of one person were 20 registrations and 20 ringing phones. Twilio documents a limit of 10 registrations for one SIP address (the "11th registration rejected"); a person with more tabs than that may not ring everywhere.
- Closing any one tab posted "offline" for the person. With other tabs still open, calls did not ring that person until the next beat of another tab (up to a minute).
- With Realtime on, every change broadcast made every open tab, hidden ones included, re-render the whole page on the server (router.refresh): with 50 tabs, one change was 50 page renders and their database reads.
- Every hidden tab kept its own Realtime connection.
- A call to the business number rings at most 10 browsers (Twilio Dial). They were the 10 seen last, even when they were on a call.

## What changed

- web/src/lib/tabs/lead.ts: one tab per browser leads (Web Locks); when it closes, a waiting tab takes over at once. Without Web Locks, every tab works as before.
- web/src/features/phone/voice.ts: only the lead tab gets the token, registers and beats presence. Its call shows in every tab of the browser; Answer, Decline, End, Mute, Hold and the keypad work from any tab (the microphone permission is asked in the tab pressed). A visible tab plays a ring while the lead tab is hidden. A call placed in any tab stays in that tab and marks the person busy: the lead turns away incoming calls (the others online take them) and tells the database. Closing a tab marks the person offline only when no other tab of the browser is open.
- web/src/features/live/realtime/hub.ts: a hidden tab acts on no change; the read when it is shown tells what changed. A tab hidden for a minute closes its Realtime connection and opens it again when shown.
- supabase/migrations/5900_req763_voice_busy.sql: voice_presence.busy; a call rings free people first, then the most recently seen.
- Pools: not changed. The staff pool (30, REQ-561) and the public pool (20) carry this load (probe below); a bigger pool does not add CPU.

## Load test (local stack, 4 cores, 5 staff browsers x 20 tabs = 100 tabs, 1 visible per browser)

`node tests/load/staff-tabs.mjs --staff 5 --tabs 20 --minutes 2` (Twilio stood in by a fake SDK; a change on each person's alerts every 10 s)

| | Before | After |
| --- | --- | --- |
| Open 100 tabs at once | 116 s, 0 failures | 89 s, 0 failures |
| Twilio registrations | 90 | 5 (one per browser) |
| Presence beats a minute | 91 | 5 |
| Phone API calls a minute | 97.5 | 11 |
| Staff page (/staff/leads) while 100 tabs are open, p50 / p95 | 296 / 779 ms | 332 / 576 ms |
| Tabs showing an incoming call | 1 of 20 | 20 of 20 |
| Call answered from a tab that does not hold the phone | no | yes, 5 of 5 |

Not shown by this test: the local stack has no Realtime server, so the hidden-tab fix (no page re-renders on broadcasts) is proven by hub.test.ts, not by the counts above. Opening 100 tabs at once is slow here because one 4-core container renders every page and runs the database tests at the same time.

## Still open

- The 10-browser limit of one Twilio Dial stays. With more than 10 people free and online, 10 of them ring.
- Whether Realtime runs in production (compose profile realtime) was not checked here.

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
