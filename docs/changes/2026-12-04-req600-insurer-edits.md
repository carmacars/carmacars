# The partner's edits to Insurance replacements (REQ-577, REQ-600 to REQ-609, REQ-646, REQ-647; queue sections 19, 73, 97 to 106, 145, 146)

The partner's doc "CarmaCars Website Edits - Insurance Replacement" (Dec 2), approved by the owner Dec 4: "All the other ones
are fine." Owner correction Dec 4 (REQ-607): "U can sign an agreement without an email or phone number."

Migration `5560_req600_insurer_rental_edits.sql`. DB test `supabase/tests/99_req600_insurer_rental_edits.sql` (and the
changed rules in `99_r50i_insurance_replacements.sql`, `99_r37_insurer_no_contact.sql`); unit tests
`web/src/features/documents/invoice-blocks.test.ts`, `web/src/features/supply/renter-contact.test.ts`.

## What changed

- REQ-600: **View PDF (latest)** (`/files/insurer_invoice/<id>`) prints the invoice with the latest saved changes, sent or
  not (`app.pdf_facts` reads `insurer_invoices.pending`). A version's PDF (`:v<n>`) still prints what was sent.
- REQ-601, REQ-602: an insurance replacement whose return has passed is added as on rent (`added_mode` in_progress), never
  closed by the dates; Extend accepts a return already passed. Outside an insurance replacement a passed return is still a
  past (closed) rental, Admin only, as before.
- REQ-603: a car typed in needs its year, make and model; the plate is optional (`vehicles_plate_or_vin` and the VIN rule
  allow a car `outside_fleet` with neither).
- REQ-604: Add takes the rate a day or the total (`total_cents`); each fills the other on the form. A car typed in keeps the
  total to the cent as its rental charge. The booking's Insurance claim card has the same pair; for a fleet car the total
  gives the rate a day, and a total that does not divide says what it bills and to type the exact amount on the invoice.
- REQ-605: a claim status (Email sent, Payment issued, Still negotiating) with its date and an optional note, set on the
  rental's Claim card, shown in the list, each change in the claim history. One status at a time.
- REQ-607: no email and no phone needed on any rental added by hand, unless the renter pays by payment link or saved card.
- REQ-608: **Agreement and invoice (one PDF)** on each rental: the Blind Spot rental agreement, then the latest invoice
  (`/files/insurer-pack/<booking>`). Never the CarmaCars agreement.
- REQ-609: the Winter tire fee card moved to the booking's Money tab.
- REQ-647: the cheque line reads "Issue cheque to" the company's legal name (from Settings), also when no address is set.
- REQ-577: Admin > Insurers has **By insurer: rates charged and paid** (bookings, days, average daily rate, billed, paid,
  outstanding for each company), and a Paid column in the billed list; an insurer's page has Paid by adjuster, by car and
  by class (`web/src/features/insurers/by-insurer.ts`, unit test beside it).
- REQ-646: a closed insurer rental still gets its agreement made by staff after the trip and signed with **Sign now on this
  device** (r44, 2812); blanks print blank, never MISSING. Proved for an insurer rental in the 99_req600 test.
- Queue section 19: the invoice says **This invoice differs from the booking** when the booking's figures changed, with
  **Use the booking's figures**.

## Guides

- `admin/insurance-replacements-rates-and-billing`
- `va/finance`
