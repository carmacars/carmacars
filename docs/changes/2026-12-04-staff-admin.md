# Staff admin (Dec 4): REQ-554, 555, 556, 559, 560, 567

Migration 5670. The REQ texts live on docs-reqs-dec4; the deploy thread sets their status when it merges.

- REQ-556: End access asks why (required). Admin sees "Access ended" with the date and reason; locked accounts say which rule locked them and since when.
  Proof: supabase/tests/99_req556_559_staff_admin.sql. Open: the staff member's own sign-in notice still names both lock rules, not the one that applied.
- REQ-559: setting `townhall_min_attendees` (default 4). A held townhall with fewer staff is recorded as not held: nobody absent, nobody locked out.
- REQ-560: submitting dispute evidence (pack or the Admin button) or a decided dispute closes the "answer in Stripe" To do; open ones close once at migration.
- REQ-567: the verify and resend.dev test accounts no longer show in Settings > Staff (they still exist; the live verification needs them). Unit test: test-accounts.test.ts.
- REQ-554: the staff invitation keeps phone, city (Canada) and start date; no application or interview.
- REQ-555: a manager adds a salesperson on My team (sales only, joins their team). Stats were already on My team (5201, 5206).
- Not done here: REQ-552 ([person 75] partner at 60%, [person 68] 10% sourcer: no sourcer model exists, a money design is needed), REQ-710 (birthday step: shares the onboarding files with the hiring thread), REQ-597 (data: [person 63] T is at the agreement step; [person 68] must be marked a manager and [person 63] assigned on Settings > Staff).

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
