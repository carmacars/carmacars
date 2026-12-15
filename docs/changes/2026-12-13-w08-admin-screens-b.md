# Admin screens, part B: verified owner requests and the gaps closed (Dec 13)

- REQ-653: every alert opens the record it is about. Resolving every staff alert of the test data for its own reader found
  the ones that still opened a home page: the page list behind the alert links (2960) was a snapshot of release 48, so newer
  pages (the Admin weekly call, staff rewards) counted as no page; an owner's payment, an incident with no booking, a broken
  calendar feed and the copy of an email sent to a customer had no record page. Migration 7070 lists every Admin and staff
  page of today and opens the owner, the car, Calendar sync, or the booking, owner, renter or car of the email. A customer
  notice written without a link opens the offer or the car it names.
- REQ-908: the visitor pulse (owners, investors and every staff portal, website and app) counted "This week" from Monday.
  It is now "Last 7 days", compared with the 7 days before (7071). A visitor's history line says "in the last 7 days".
- REQ-453: the filter forms that are not the shared filter bar (visitor history, timesheet, date ranges) now count their
  filter use too, by name only, in Admin > Site health > Filter use. One listener in the Admin, staff and owner frames.
- REQ-911: the car fields of the general invoice, the expense form and the outside review form use the shared car picker
  (search and whose car), like every other staff car field.
- REQ-438: the finance model's month field was the last native date box; it uses the shared calendar. scripts/check-text.sh
  now fails on any native date, time or month box.
- REQ-431: customer service had 11 menu links (the rule is 8 to 10). My team (add a salesperson under you) is now a tab of
  Me > My numbers for office staff, so the menus are: customer service 10, fleet 9, finance 9, sales 8, field work 7, Admin
  17. A test holds the counts for every role.
- REQ-797: the menu button at the top right says Menu in every portal (owners, renters and investors saw Account).
- REQ-443: the notes pages had no entry in the help map; a test now lists every page with its guide chapter.
- Test: supabase/tests/99_req707_quo_webhook_alert.sql (REQ-653); supabase/tests/99_r35sec_security.sql (REQ-677, REQ-908);
  web/src/lib/nav/nav.test.ts (REQ-453); web/src/features/partner/supply.test.ts (REQ-911);
  web/src/features/admin/nav-targets.test.ts (REQ-431, REQ-443); web/src/features/staff/nav.test.ts (My team tab).

## Manual buttons left (REQ-693 sweep, Dec 13)

The site decides by itself wherever it can: call and text flags and typed prices clear after 7 days (5640), the Academy has
no waiver or review button (REQ-663), and the Team list has no inline Review, Check or Send reminder buttons (REQ-708).
The buttons left need a person, each for a reason:

- Approve a refund, a payout, a statement, a payroll run, a commission or a referral earning: money leaves the business.
- Approve an owner form, a partner signup, a partner price, a name change or a handover override: a legal or identity check
  the site cannot make from the data.
- Approve a shift claim or an owner reward upgrade: a business decision with a cost.
- Approve a social post or a content calendar post: it is published in the company's name.
- Review requests, Mark reviewed (booking page): the renter left a review on a site we cannot read (Google).
- Call flags, Mark reviewed: optional; a flag clears by itself after 7 days.

## Guides
- `owner/quick-reference`, `renter/quick-reference`, `investor/quick-reference`: the top right button is Menu (7072).
- `va/my-team`: Add a salesperson under you is Me > My numbers > My team (7072).


## For admins
- Alerts that opened the home page now open the owner, car, booking or page they are about.
- Filter use counts every filter form, not only the filter bar.
- The invoice, expense and outside review car fields have search and the whose car filter.

## For staff
- My team (add a salesperson under you) is under Me > My numbers.
- Alerts that opened the home page now open the owner, car or booking they are about.
- The visitor totals show the last 7 days, not the week since Monday.

## For owners
- The visitor totals show the last 7 days, not the week since Monday.
- The button at the top right is called Menu.

## For investors
- The visitor totals show the last 7 days, not the week since Monday.
- The button at the top right is called Menu.

## For renters
- The button at the top right is called Menu.
