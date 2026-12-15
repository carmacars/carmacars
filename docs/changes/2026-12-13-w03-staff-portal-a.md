# Staff portal, part A: verified owner requests and the gaps closed (Dec 13)

- 33 staff portal requests were checked against the live code and marked done with file:line proof (REQ-053 to REQ-537 in this group). REQ-537 (shift picker) is replaced by REQ-483 (the Admin plans shifts by hand).
- REQ-222: the stored role schedules (customer service 6 days a week, Tuesday off, 8 am to 6 pm; Finance Monday, Wednesday and Friday plus the 10th and the 15th, 10 am to 7 pm; Fleet 6 days a week, Sunday off, 11 am to 9 pm) now show on the careers page of the role, on the staff Welcome page, in the hired email and as the Coverage Hours of the staff agreement (migration 7020). Before, the careers page and the agreement had other hours.
- REQ-473: a referral partner changes their contact name, mobile and email from their partner page, on the website and in the app. A new email is used only after the link sent to it is pressed (migration 7021, email partner_email_confirm).
- REQ-325: the desktop top bar fix is the REQ-143 work of the admin screens branch (lszb3a-w07).
- REQ-345: built; the remote Sales text of the staff agreement waits for the lawyer.
- Test: supabase/tests/99_r44_staff_in_canada.sql (schedule words, Welcome, agreement, careers); supabase/tests/99_airwallex_payouts.sql (partner contact and email confirmation); web/src/features/referral/partner-bank.test.ts.

## Guides

No guide change: no button or menu path changed. The careers page Hours line and the Welcome page schedule line are text.

## For staff
- Your Welcome page shows your schedule: the days, the hours (Toronto time) and that breaks are at your discretion.
- The staff agreement's Coverage Hours are your stored schedule.

## For partners
- On your partner page, Change my details: your name, mobile and email. A new email is used once you press the link we send to it.
