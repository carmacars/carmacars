# REQ-853: Cars to buy (Dec 11)

Migration 6330. Read `cars_to_buy` (admin_read, va_read) for Admins, Fleet and Growth.

## What it does
Per make, model and class: cars held, views, requests, offers, bookings, calls, messages, emails, leads, days rented and demand per car over 30, 90, 180 or 365 days. Advice (Buy more, Hold, Do not buy, Too little data) is worked out in `web/src/features/cars-to-buy/model.ts`.

## Limits
Only cars we already hold can be ranked: no table records demand for a type we do not own. Calls, messages and emails count only when the message row carries a vehicle id. Leads match the contact form's vehicle text.

## Tests
model.test.ts (ranking), supabase/tests/99_person_roles.sql (role gate, call and email counts).

## Guides
Chapters `va/fleet` and `admin/getting-around-admin`: docs/guides/src/guides/va.py (Cars to buy task, Fleet and Growth) and admin.py (Cars to buy sentence). `export.py` needs the screens folder, which this checkout lacks: run `python3 export.py va admin` where it exists to refresh docs/guides/content.
