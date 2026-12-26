# Fleet checks a car in or out for a field person (REQ-804, migration 6090)

The owner, Dec 6: "fleet staff, like a VA or an agent, should be able to upload the check-in or check-out photos and do the
check-in, check-out process for a field staff member for them."

Pickup (car handed to the renter) is the check-in. Return is the check-out.

Migration `6090_fleet_handover_on_behalf.sql`, one-screen form `web/src/features/handover/HandoverOneScreen.tsx` (the
picker "Entering this for a field person"), `DashReading.tsx` (`onBehalf`), action `web/src/server/actions/self-handover.ts`
(`handoverFieldPeople`, `on_behalf_of`), test `supabase/tests/99_fleet_on_behalf_handover.sql`.

## What it does

- `app.handover_one_screen` takes `on_behalf_of`. Only an Admin or a Fleet VA (`app.user_runs_fleet`) may use it, for an
  active field person who is not themselves. A job of this booking assigned to another field person refuses it.
- The work runs as the caller, so every gate stays the caller's own: deposit, renter signature, tracker, Admin reason.
- Credit: `condition_reports.performed_by` and the photos' `uploaded_by` become the field person (field pay counts
  `performed_by`). Audit: `condition_reports.entered_by`, `handover_readings.on_behalf_of` and `recorded_by`, a
  `handover_taken` booking event naming both, and the report note "Entered by X for Y".
- The selfie is the one the field person sent: any photo is accepted (no live camera), and the reading says "Selfie sent
  by Y, uploaded by X" instead of "no fresh capture time". The dashboard photo, odometer and fuel are still required.
- The field person gets a staff alert (`handover_on_behalf`). A report already recorded only gets more photos; its credit
  does not move.

## Guides

`va/fleet` gets the task "Check in or out for a field person". The academy's Fleet section links the same chapter.
