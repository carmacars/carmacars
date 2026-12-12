### REQ-944 Debit deposit of any amount (Mahad doc 2 edit 2)
- Status: done
- Proof: supabase/migrations/6416_req944_debit_deposit_any_amount.sql
- Test: supabase/tests/99_debit_deposit.sql
- Asked: Dec 7 (Mahad doc 2)
- Owner: Mahad, doc 2 edit 2
- Rule: a debit deposit may be any amount of 0 or more; a reason is required.
- Done when: a debit deposit of any amount saves with no error.

### REQ-946 Change the deposit on the booking page (edit 4)
- Status: in progress
- Proof: web/src/features/money/DepositChange.tsx, web/src/features/booking-page/BookingPage.tsx
- Test: GAP
- Asked: Dec 7 (Mahad doc 2)
- Owner: Mahad, doc 2 edit 4
- Rule: the deposit amount is editable whichever way it is paid, with a reason; a card hold needs a confirm because the hold is not released by the change.
- Done when: the hold is re-placed for the new amount (waits on Abbas's edit 5 decision).

### REQ-950 Report a bug opens in the field portal (edit 6)
- Status: in progress
- Proof: web/src/features/bug-report/BugReport.tsx (page picture is bounded to 3 seconds so the dialog always opens)
- Test: GAP
- Asked: Dec 7 (Mahad doc 2)
- Owner: Mahad, doc 2 edit 6
- Rule: the Report a bug panel always opens, even if the page picture fails.
- Done when: checked on iPhone Safari in the field portal.

### REQ-953 Camera tab on the field portal (edit 9)
- Status: in progress
- Proof: web/src/features/field-portal/CameraTab.tsx, web/src/features/field-portal/model.ts, web/src/app/staff/field/camera/page.tsx
- Test: web/src/features/field-portal/model.test.ts
- Asked: Dec 7 (Mahad doc 2)
- Owner: Mahad, doc 2 edit 9
- Rule: a Camera tab keeps the rear camera open for many shots, uploads each in the background with retry.
- Done when: also an Unsorted tray and offline queue.

### REQ-954 Catch-up mode (edit 29)
- Status: in progress
- Proof: web/src/features/handover/BulkPhotos.tsx (bulk match by capture time only)
- Test: GAP
- Asked: Dec 7 (Mahad doc 2)
- Owner: Mahad, doc 2 edit 29
- Rule: one private staff screen clears the check-in and check-out backlog.
- Done when: overdue and missing-photo list, odometer and fuel read from the dashboard photo.

### REQ-955 Guided check-in for guests (edit 35)
- Status: in progress
- Proof: web/src/features/handover/GuidedShots.tsx, web/src/features/handover/HandoverOneScreen.tsx
- Test: GAP
- Asked: Dec 7 (Mahad doc 2)
- Owner: Mahad, doc 2 edit 35
- Rule: a step-by-step photo flow for the renter with instructions, skip with a reason.
- Done when: the trunk list is editable in Admin and angle outlines show.
