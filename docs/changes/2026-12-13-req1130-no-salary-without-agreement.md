# No pay for people who never worked, and leavers paid in full (REQ-1130, REQ-1114)

- **6685 Salary needs a signed agreement and clocked time.** A monthly salary only counts from the day the staff agreement was signed (or the start day, if later), and only in a month with clocked time. The November salary lines of the 5 hires who never worked are removed and the "Pay overseas staff" To do is closed.
- **Leavers are never held by the academy.** Someone whose access ended is paid what they are owed; the academy pay hold no longer applies to them.
- **Field hours of a VA with the Field function are paid.** A VA who also works Field shifts gets their clocked field hours on the payroll ([person 12]'s November hours were left out).

## Tests
`supabase/tests/99_r35c_payroll.sql` section 7.

## Guides
`admin/people-and-access`

## For admin
- Payroll: a salary only counts after the staff agreement is signed and in months with clocked time; people who never worked get no pay line.
- Payroll: staff who left are paid in full even if they never finished the academy.
