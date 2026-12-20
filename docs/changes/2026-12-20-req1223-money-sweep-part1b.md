# REQ-1223 money sweep, part 1b (Dec 20)

Why payouts were not going out, found live and fixed where code can fix it.

- REQ-1080: an approved payout that cannot be sent because what it pays for changed (staff pay of $365.90 approved Dec 12) was skipped every 5 minutes with no word. Now the Admins get one urgent To do and alert naming the fix (7316).
- REQ-1061: owner payouts refused by Airwallex recorded only "This field is required". The refusal now names the field Airwallex points to, so the next try says what to fill in.
- REQ-326: the native app's style table was stale again, so the Android emulator job failed. It is regenerated, and CI's fast job and preflight now fail on a stale table.

## Guides
No guide change: no screen, button or path changed; the new To do names its own fix.

## For admins
- A payout that was approved but can no longer be sent now raises an urgent To do: cancel it on Owner money, Payouts, and build the run again.
- A payout Airwallex refuses names the missing field in its reason.
