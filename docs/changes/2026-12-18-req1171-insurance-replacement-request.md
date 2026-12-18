# Renters ask for an insurance replacement when booking, with no price (REQ-1171)

The owner (Dec 15): customers in an accident pick insurance replacement at the coverage step; the rate is unknown until we
speak with the insurer, so no price is shown.

- The booking form's coverage step has **Insurance replacement: I had an accident** (also on cars with insurance
  included). The renter types the insurance company and, if they have them, the claim number, the adjuster, at fault and
  whether their car can be driven. No price shows in the summary, the confirmation, the request email or the booking page,
  and Book instantly is not offered.
- The phone app's request form has the same option and fields; its estimate bar, review and trip screen show no price.
- The request is kept with those fields and customer service gets one To do: **Insurance replacement request: call the
  insurer**. **Switch to insurance replacement** starts from what the renter typed.
- In the live chat, a visitor who writes about an accident sees **What to do after an accident** and **Ask for a
  replacement car** (REQ-1188 item 7).

## Guides
- `renter/find-a-car-and-send-a-request`, `va/customer-service` and `admin/insurance-replacements-rates-and-billing` (published by 7265)

## For renters
- Had an accident? Choose Insurance replacement when you book: your insurer sets the rate, so you see no price.

## For staff
- Insurance replacement requests from the website arrive as a To do to call the insurer; Switch to insurance replacement fills in what the renter typed.

## For Admin
- Insurance replacement requests from the website arrive as a customer service To do, with no price sent to the renter.
