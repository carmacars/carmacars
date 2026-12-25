# Referral credits: only new referrals, 6 months for owners, after the first insurance invoice for lead generators (5250)

The owner, Nov 28 11:25: "The $100 for refer an owner shouldn't apply for previous referrals, only for future referrals and for [person 14]. Also, make it so that the owner has to be active with us for 6 months, not just one." And 11:27: "[person 14] should be paid probably like a week after signing, like once we collect the first invoice for insurance or something." REQ-153 in `docs/owner/requirements.md`.

- Program settings: `owner_reward_refer_from` (Nov 28, 2026) is the cutoff for both $100 credits. `owner_reward_refer_live_days` is 180 (6 months), as default and live value. `lead_gen_wait_days` is 7.
- Owner refers owner: `app.owner_reward_sync` gives the $100 only for owners referred on or after the cutoff, still active, with a car still listed and live 180 days. The owner Rewards tab and Admin owner rewards say "6 months" and the cutoff; each referred owner shows why there is or is not a credit.
- Lead generator: an owner found on or after the cutoff who signs gets a credit in the new status Waiting. It goes to the Admins to approve once the owner's first insurance invoice is collected and 7 days have passed since signing. My owner leads and Admin lead generators show it.
- Credits already approved or paid stay as they are. A credit waiting for approval on a lead found before the cutoff is voided with the reason; one on a later lead goes back to Waiting until it is due.

Tests: `supabase/tests/99_r50h2_referral_credits.sql`; `supabase/tests/99_r50s_sales.sql`; `supabase/tests/99_r48rw_rewards_calendar_notify.sql`; `web/src/features/owner-rewards/model.test.ts`.

## Guides

`admin/owners-and-onboarding`, `admin/leads-and-sales-claims`, `owner/rewards`, `va/sales` (the referral credit and the lead generator credit; edited in 5250).
