# Partner API (01 Motors and Sauga City Rentals)

For a partner company that rents out its cars through CarmaCars. It is read-only and shows only what you need to plan:
which cars are free, and the requests on your own cars. It never shows a renter's name, phone, email or address, a price, a
booking number, a plate, a VIN or a note. You see your own cars and our fleet. You never see another partner's cars or requests.

## What you get

1. The base address: `https://carmacars.ca/api/channel/v1`
2. Your key, from CarmaCars. Keep it private. If it leaks, tell us and we revoke it at once.
3. This page.

Send the key on every call: `Authorization: Bearer cc_chan_...` (or `X-Api-Key: cc_chan_...`).

## Free and busy days

`GET /partner/availability?from=2026-12-23&to=2027-01-15[&ref=<car ref>]`

`from` and `to` are dates (default: today and the next 29 days; at most 62 days apart). Each car lists the days it is not free
for the whole day, as date ranges (both ends included), in Toronto time. A car's `yours` is true for your own cars.

```json
{ "ok": true, "data": { "from": "2026-12-23", "to": "2027-01-15", "timezone": "America/Toronto",
  "cars": [ { "ref": "c1a2b3c4d5e6f", "yours": true, "year": 2022, "make": "Toyota", "model": "Corolla", "trim": "LE",
              "busy": [ { "from": "2026-12-26", "to": "2026-12-29" } ] } ] } }
```

## Requests on your cars

`GET /partner/leads[?since=<time>][&limit=100]`

The requests and bookings on your own cars, oldest first (`since` default: the last 30 days, `limit` at most 200). Send the
`next_since` of the last answer as `since` to read only what is new.

```json
{ "ok": true, "data": { "count": 1, "next_since": "2026-12-22T15:02:11+00:00", "leads": [ {
  "lead": "l9f8e7d6c5b4a3210", "received_at": "2026-12-22T15:02:11+00:00", "status": "open",
  "car": { "ref": "c1a2b3c4d5e6f", "yours": true, "year": 2022, "make": "Toyota", "model": "Corolla", "trim": "LE" },
  "pickup_at": "2026-12-26T10:00:00+00:00", "return_at": "2026-12-29T10:00:00+00:00",
  "protection": "carmacars_protection_plan", "licence_type": "G" } ] } }
```

- `status`: `open` (a request or an offer), `booked`, `closed` (cancelled, declined or expired).
- `protection`: `own_insurance`, `credit_card`, `carmacars_protection_plan`, `included_with_car` or `not_chosen`.
- `licence_type`: the licence class (for example `G` or `G2`), `other` or `not_given`.
- `lead` is a code for this request only. The same request always has the same code.

## Limits and errors

- 30 calls a minute unless we agree more. Over it: HTTP 429, `code: "rate"`.
- Errors are `{"ok": false, "code": "...", "message": "..."}`: 401 (unknown or revoked key), 403 (scope or paused), 429
  (rate), 400 (refused request), 503 (switched off).
- Every call is logged with your key and the outcome.

## For CarmaCars Admins

Settings > Channel partners lists each partner company with a key box. Make a key, copy it (it is shown once) and send it
the way the owner decides. Pause stops the key at once; Revoke ends it. The call log shows every call. The key's two boxes
(Free and busy days, Requests on their cars) are the only scopes a partner key can carry.
