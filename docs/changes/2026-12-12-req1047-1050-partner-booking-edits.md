# co-owner doc 2 edits 3, 5, 8 and 33: licence upload, long deposit holds, staff meetings, Edit and Extend (Dec 12)

Migration 6585. REQ-1047, 1048, 1049, 1050.

## What it does
- **Licence upload (REQ-1047).** The renter's licence and selfie photos are made small on the phone (2000 px, about 900 KB), shown at once, and sent straight to storage with a progress bar. The upload is saved first; the licence read runs after it (`checkUpload`, once per upload, only on the newest registered file: `server_licence_check_due`), so the renter is not held on a spinner. A photo the read cannot use still asks for a retake. The app still reads before it answers until its next build.
- **Long deposit holds (REQ-1048).** Already built: the 30-day extended hold on Visa and Mastercard, and a fresh hold on the saved card about a day before a hold expires (0750, deposit guard). New: the deposit panel says "Longer than the hold" when the return is after the hold's expiry, and what happens then.
- **Staff meetings (REQ-1049).** An Admin meeting link opened by a staff member goes to the same meeting in the staff portal. A person not on a meeting is told to ask the office. Office and field portal homes show the next meetings with Join from 15 minutes before.
- **Edit, Extend, Deposit (REQ-1050).** Three buttons at the top of a booking. Extend opens the edit on the new return. The edit first shows the effect (dates, days, rental, total, deposit, left to collect) from `booking_edit_preview`, which runs the real edit and rolls it back; Save appears only for those values.

## Tests
`supabase/tests/99_r35h_extension_all_in.sql` (preview totals, nothing kept, a renter refused).

## Guides
Chapters `va/your-workday`, `va/customer-service`, `renter/find-a-car-and-send-a-request` and `admin/requests-offers-and-bookings`: docs/guides/src/guides/va.py, renter.py, admin.py, field.py.

## For renters
- Licence and selfie photos are made small on your phone and upload with a progress bar.

## For staff
- Booking pages have Edit and Extend, and long deposit holds and staff meetings are handled in the booking.
