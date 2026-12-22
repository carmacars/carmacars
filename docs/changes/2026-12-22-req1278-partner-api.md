# 01 Motors and Sauga City Rentals get their own availability and leads API (REQ-1278)

Each partner company can now have its own read-only key. With it the partner reads which cars are free on which days and the requests on its own cars: the car, pickup and return time, protection type and licence type. No names, contact details, prices or booking numbers are ever sent. Keys are made, paused and revoked in Settings > Channel partners, and every call is in the call log.

## Guides
No guide change: no guide chapter covers Settings > Channel partners. The partner's own setup page is docs/partner-api.md.

## For Admin
- In Settings > Channel partners, 01 Motors and Sauga City Rentals now show a key with two boxes: Free and busy days, Requests on their cars. The key is shown once; you decide how each partner gets theirs.
