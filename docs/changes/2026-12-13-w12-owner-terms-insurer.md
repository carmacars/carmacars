# Owner terms list, sales on insurance replacements, typed agreement charges, staff buyouts (REQ-114, REQ-172, REQ-201, REQ-448, REQ-449, REQ-482)

Migrations `7110_req114_sales_insurer_rentals.sql`, `7111_req482_owner_terms_list.sql`, `7112_req172_staff_owner_leaving.sql`,
`7113_req201_agreement_charges_update_booking.sql`. DB tests: `99_r50i_insurance_replacements.sql`, `99_flat_monthly_owner_pay.sql`,
`99_h51o_owner_exit_terms.sql`, `99_req606_695_overrides_undo_writeoff.sql`.

## What changed

- REQ-114: sales staff add, change and extend insurance replacements and their drafts (Bookings > Insurance replacements).
  They do not see or edit the insurer's invoice, approvals, payments or the authorized vs billed report; sending an invoice
  and recording what an insurer approves or pays stays with Finance and Admins.
- REQ-448, REQ-449, REQ-482: Owner money > Terms (Admin, and Finance read only) lists every owner's cars with their terms:
  how the owner is paid (revenue share, a flat amount a month, a fleet lease tier), the Insurance Fee, Tracker Fee,
  Revenue Share and the agreement, and how many owner accounts hold shareholder cars (2 at most).
- REQ-201: a rate a day typed into a charge box of the Blind Spot agreement (VLF, LDW, T&LDW, PAP/PEC, Waiver Saver,
  winter tires) changes the booking, so the booking, the insurer invoice and the agreement totals agree. An amount that
  does not divide by the rental days stays on the form only, and the save message says why.
- REQ-172: customer service and fleet see an owner's exit notices and buyout requests on the staff owner page. Answering a
  buyout stays an Admin's.

## Guides

- `admin/owner-money` (Owner terms), `train2` (Type into the Blind Spot agreement). The guide content JSON is regenerated
  by the integrator (export.py needs the screenshots).

## For staff

- Sales can now add and update insurance replacements. The invoice and payments stay hidden for Sales.
- Finance: Owner money has a Terms tab with every owner's terms, car by car.
- The staff owner page shows the owner's exit notices and buyout requests.
- A rate a day typed into a charge box of the Blind Spot agreement now updates the booking.

## For admins

- Owner money > Terms lists every owner's terms car by car, with the count of owner accounts holding shareholder cars.
- A rate a day typed into a charge box of the Blind Spot agreement now updates the booking and its totals.
