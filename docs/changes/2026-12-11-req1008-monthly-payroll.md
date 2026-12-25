# Staff pay monthly on the 10th (Dec 11)

Migrations 6680 to 6682. REQ-1008 (supersedes the biweekly cadence of REQ-219).

## What it does
- **6680 monthly payroll.** A pay period is a calendar month. `app.payroll_month_tick` (cron `carmacars-payroll-monthly`, daily 14:00 UTC) builds last month's run on or after `program_settings.payroll_pay_day` (default 10): field hours, salaried VAs, approved commissions and owed reimbursements, one line per person and currency (a USD salary and CAD extras are two lines). It alerts Admin (`payroll_ready`) and raises the To do `payroll_approve`. An empty month makes no run.
- **One tap.** With `payroll_approval_sends` on (Abbas, Dec 11 card), approving the run call-approves its Airwallex payouts (CAD lines, verified Canadian bank account). Every other line goes on one To do `payroll_pay_by_hand` with name, amount, method and statement. A line on Airwallex cannot be marked paid by hand.
- **Guards.** A commission or reimbursement on a pending line of an approved run can only become paid through that line (`payroll_line_guard`). A later run never takes an item again.
- **Statements.** The pay statement PDF lists reimbursements and adjustments. Staff agreement defaults say monthly on the 10th.
- **6682 insurer-paid commissions.** A booking billed to an insurer counts as paid in full once its live insurer invoice is paid (`app.insurer_paid_in_full`), so commissions and sourcer commissions become earned. [person 68]'s four CAA sourcer commissions are set to pending approval with an override note (Abbas: "All payments are in.").

- **6683 staff paid now, no verify gate (REQ-1080).** Staff are paid to the bank account they entered, with no Admin verify step (as owners). The monthly run is approved by itself once built (setting payroll_auto_approve), so its Airwallex transfers go out at once. Once, at deploy: earned commissions pending approval (months already ended) and own-money field spending waiting for approval (as our own expense) are approved, so November's run pays everything owed. Staff without a Canadian bank account (e-Transfer too) are asked for one by email and a portal card; saving it sends their pay at once (trigger staff_payout_release).

## Not code
- Airwallex pays every staff line with a Canadian bank account on file; no verify step (REQ-1080). Nothing is paid by hand: staff without a Canadian bank account (e-Transfer too) get an email (no amount) and a portal card asking for one, and their pay goes out the moment they save it. The CAD wallet must hold enough to cover the run.
- Current staff signed agreements that say every two weeks; they should be told about the monthly date.

## Tests
`supabase/tests/99_r35c_payroll.sql` (month run, tick on the 10th, approve, reimbursement guard), `99_field_pay_rules_mode.sql` (month periods), `99_airwallex_payouts.sql`, `99_r50_field_reimbursements.sql`, `web/src/features/field-pay/model.test.ts`.

## Guides
`admin/people-and-access`, `admin/owner-money`, `admin/settings`, `field/my-hours-and-pay`, `va/finance`, `va/fleet`, `va/your-workday`

## For admin
- Payroll is monthly and pays itself: on the 10th last month's pay is worked out and approved, Airwallex sends it to each bank account; staff without one are asked for it and paid when they add it.

## For va
- You are paid monthly, on the 10th for the month before. Add your bank account in your profile and your pay goes to it by itself.

## For field
- You are paid monthly, on the 10th for the month before. Add your bank account in your profile and your pay goes to it by itself.
