# REQ-1290: the site checks driver licences by itself

The licence photos were read, but almost every result still became a To do for a person. Migration 7426 finds the one thing
that is wrong with a licence: an unclear photo, an expiry before the return, a G1, a main driver without an Ontario licence, an
age under the minimum, or a name, date of birth or number that is not the driver's. What the renter can fix is asked by email
and shown on the licence page of the site and the app, once for each photo and reason. The photos keep their status, so
accepting, signing and paying go on (REQ-1288).

When the licence agrees there is no To do: the person at the handover compares the face. An Admin sees a To do only for a
licence that still may not drive within a day of the pickup, or a face that does not match. A licence that a person approved, or
that was let go for a booking, is not asked about again. The site never approves an ID by itself.

## Guides
`field/my-jobs`, `renter/find-a-car-and-send-a-request` and `admin/requests-offers-and-bookings` say how it works now (published by 7426). No academy section names a changed screen.

## For Admin
- Driver licences are checked by the site. You only get a To do when a licence may not drive or the face does not match.

## For Field staff
- Review the licence now asks one thing when the licence is fine: is this the same person?

## For Renter
- If your licence photo is unclear or the licence cannot be used, we tell you exactly what to send.
