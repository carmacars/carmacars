# Staff who left can still get paid (REQ-1114)

- **6684 My pay for ended staff still owed money.** A staff member whose access ended (resigned or ended by an Admin) and who is still owed money signs in to one page, My pay: their pay details, pay statements and where each payment is. They hold no staff role, so nothing else opens, and the page closes by itself once nothing is owed.
- Pay details in Canada now ask for the institution and transit numbers on both portals (Airwallex needs them).

## Tests
`supabase/tests/99_r35c_payroll.sql` section 6, `web/src/features/staff/pay-details.test.ts`.

## Guides
`field/my-hours-and-pay`, `va/your-workday`

## For field
- Left the team with pay still owed? Sign in: My pay shows your pay details and statements until it is all paid.

## For va
- Left the team with pay still owed? Sign in: My pay shows your pay details and statements until it is all paid.

## For admin
- Timesheet: a range longer than two months no longer breaks the page; it shows the last two months of the range.
