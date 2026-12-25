# The website asks staff for their missing details by itself (REQ-1383)

Once a day the website looks at every active staff member's own record. Anyone missing a bank account, legal name, SIN, void cheque, birthday, home address, phone number or signed agreement gets one email that lists it all, each line a link to the page that takes it. It repeats every 3 days, then every week, and stops once everything is in. Someone whose access ended or is locked is not asked. Admin gets no To do.

Migration 7685: table `staff_details_asks`, functions `app.staff_details_missing` and `app.job_staff_details`, daily job `carmacars-staff-details` (15:15 UTC). New email `staff_details_needed`.

## Guides
No guide change: no screen changed, the links open pages the guides already describe.

## For Admin
- The website now emails staff about their own missing details (bank account, SIN, birthday and so on) until they are in. You do not need to chase anyone.

## For Field
- If something is missing on your record, you get an email with a link to each page where you add it. The emails stop once everything is in.
