# REQ-974: per-car monthly earnings for Admin, Finance and owners (Dec 12)

Migrations 6576 (money lines and reads) and 6577 (guides and academy). Mahad doc 2 edit 18: per-car monthly earnings, every figure tied to a booking or payment, with CSV and PDF.

## What it does
- `app.car_money_lines(from, to, car)` is the one source: money in by fee group per booking (REQ-973 breakdown, 6570), insurance replacement income, owner invoices and charges, partner kickbacks, claim recoveries; money out: owner share and referral kickback, company expenses on the car, repairs CarmaCars paid, claim costs and payouts, tolls paid. Management fee, HST, paid, deposit applied and owing are memo lines, never added.
- A booking counts in the month it ends (Toronto return date); amounts before HST; test bookings and sample cars out.
- Admin `/admin/money/earnings` and Finance Money, Car earnings: one car and month (month and since added), or every car of the month sorted by what CarmaCars kept. CSV and PDF at `/api/staff/car-earnings`.
- Owner `/owner/earnings`: own cars only. Regular owners see their rental, extension and extra km and their share; shareholders see every fee. Insurer rentals follow the statement's per-booking flag (2480). CSV and PDF at `/owner/earnings/file`.

## Tests
supabase/tests/99_r48rw_owner_money.sql section K.

## For admins
- Car earnings: pick a car and a month and see every dollar in and out, with the running total since the car was added
- Every car of the month in one list, most kept first, each figure opening its booking, with CSV and PDF

## For staff
- Finance: Money has a Car earnings tab with the same view and exports

## For owners
- Earnings: every booking of the month for each of your cars, with CSV and PDF
