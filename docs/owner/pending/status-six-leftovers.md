# Status lines to fold into docs/owner/requirements.md (branch claude/project-thread-3slhnr, Dec 4 2026)

Fold each block into its REQ when docs-reqs-dec4 is merged, then delete this file. Details: docs/changes/2026-12-04-six-leftover-items.md.

### REQ-011
- Status: done
- Proof: web/src/lib/car-placeholder.ts, web/src/components/Effects.tsx (a photo that fails to load shows the sample photo, then the car outline), web/src/components/portal-ui/PhotoHero.tsx
- Test: web/src/lib/car-placeholder.test.ts; web/tests/e2e/req294-pay-box.spec.ts (photo fallback)

### REQ-190
- Status: done
- Proof: supabase/migrations/5920_req190_today_board.sql; web/src/features/handover/BookedBoard.tsx on /staff/today and /admin
- Test: supabase/tests/99_six_leftovers.sql; web/src/features/handover/board.test.ts

### REQ-294
- Status: done
- Proof: web/src/features/portal/sign-pay.ts (payBoxPlan), web/src/app/account/bookings/[number]/checkout/page.tsx; handover override with a reason: migration 0770
- Test: web/src/features/portal/sign-pay.test.ts; supabase/tests/99_six_leftovers.sql; web/tests/e2e/req294-pay-box.spec.ts

### REQ-360
- Status: done
- Proof: web/src/server/actions/portal.ts (signAgreement stops while a required blank is open); migration 5921 (staff and Admin override with a reason, public.renter_sign_stop)
- Test: web/src/features/portal/renter-details.test.ts (one test per field); supabase/tests/99_six_leftovers.sql

### REQ-514
- Status: done
- Proof: migrations 1200 (longer never cheaper), 1110 (renter edits name and date of birth), 1203 (what we still need)
- Test: supabase/tests/99_r35h_longer_never_cheaper.sql, 99_r35x_ux_renter_profile.sql, 99_r35h_still_needed.sql

### REQ-515
- Status: done
- Proof: migration 0844 (self check-in before, at and after pickup), web/src/app/account/bookings/[number]/pickup/page.tsx
- Test: supabase/tests/99_six_leftovers.sql
