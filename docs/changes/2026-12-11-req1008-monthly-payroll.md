# Staff pay monthly on the 10th (Dec 11)

Migrations 6630 to 6632. REQ-1008 (supersedes the biweekly cadence of REQ-219).

## What it does
- **6630 monthly payroll.** A pay period is a calendar month. `app.payroll_month_tick` (cron `carmacars-payroll-monthly`, daily 14:00 UTC) builds last month's run on or after `program_settings.payroll_pay_day` (default 10): field hours, salaried VAs, approved commissions and owed reimbursements, one line per person and currency (a USD salary and CAD extras are two lines). It alerts Admin (`payroll_ready`) and raises the To do `payroll_approve`. An empty month makes no run.
- **One tap.** With `payroll_approval_sends` on (Abbas, Dec 11 card), approving the run call-approves its Airwallex payouts (CAD lines, verified Canadian bank account). Every other line goes on one To do `payroll_pay_by_hand` with name, amount, method and statement. A line on Airwallex cannot be marked paid by hand.
- **Guards.** A commission or reimbursement on a pending line of an approved run can only become paid through that line (`payroll_line_guard`). A later run never takes an item again.
- **Statements.** The pay statement PDF lists reimbursements and adjustments. Staff agreement defaults say monthly on the 10th.
- **6632 insurer-paid commissions.** A booking billed to an insurer counts as paid in full once its live insurer invoice is paid (`app.insurer_paid_in_full`), so commissions and sourcer commissions become earned. Darren's four CAA sourcer commissions are set to pending approval with an override note (Abbas: "All payments are in.").

- **6633 void cheques.** Airwallex pays only a verified Canadian bank account, and the proof is the void cheque. Each active staff member whose bank account is not verified and has no cheque gets their own To do to upload one (My pay, or Profile for office staff). The cheque closes it and updates the Admin verify To do. A daily job (`carmacars-pay-cheques`) keeps it current. Nothing is verified by itself.

## Not code
- Staff pay details are unverified, so the first run is paid by hand until each person's bank account is verified.
- Current staff signed agreements that say every two weeks; they should be told about the monthly date.

## Tests
`supabase/tests/99_r35c_payroll.sql` (month run, tick on the 10th, approve, reimbursement guard), `99_field_pay_rules_mode.sql` (month periods), `99_airwallex_payouts.sql`, `99_r50_field_reimbursements.sql`, `web/src/features/field-pay/model.test.ts`.

## Guides
`admin/people-and-access`, `admin/owner-money`, `admin/settings`, `field/my-hours-and-pay`, `va/finance`, `va/fleet`, `va/your-workday`

## For admin
- Payroll is monthly: on the 10th last month's pay is ready with one Approve To do; approving sends Airwallex to verified bank accounts and lists the rest to pay by hand.

## For va
- You are paid monthly, on the 10th for the month before. If you are paid by direct deposit, upload a void cheque on Profile.

## For field
- You are paid monthly, on the 10th for the month before. If you are paid by direct deposit, upload a void cheque on My pay.
