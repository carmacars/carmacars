# Phone cost: Quo plus forwarding versus Twilio only (REQ-546)

Question: is it cheaper to take incoming calls on Twilio directly, with no forwarding from Quo? Written Dec 4, 2026.
Status: the method and the unit prices are final. The call counts were read on the live database on Dec 22, 2026 (section 3).
Still **unknown**: the seats and numbers on the Quo bill, and the numbers on the Twilio bill.

## 1. What each setup is

- **Today (Quo plus forwarding).** The public number lives at Quo. The Quo phone menu forwards a call to the staff
  member's own Twilio line, which rings the browser phone in the portal (`docs/changes/2026-11-27-r51-staff.md`). Each
  forwarded call uses two legs: one at Quo, one at Twilio. Texts, call summaries, the e-Transfer text reader and the
  call history also come through Quo (`supabase/migrations/0085_quo_phone.sql`, `web/src/app/api/webhooks/quo/route.ts`).
- **Twilio only.** The public number is ported or bought at Twilio and points straight at the browser phone. One leg, no
  Quo seat, no forwarding. Texts, summaries and the e-Transfer reader would need their own Twilio-side build.

## 2. What could be counted, and what could not

| Input | Source tried | Result |
| --- | --- | --- |
| Active staff accounts | Admin connector `list_staff` (read only), Dec 4, 2026 | 28 active accounts (57 rows including suspended and the Admin account). Quo seats in use are **unknown**: the Quo billing page shows them |
| Calls and minutes a month | Admin connector `list_comms` (read only) | **Unknown.** The tool answers only for one booking or one renter; it has no company-wide count |
| Quo phone numbers owned | Quo dashboard | **Unknown** (not reachable from here) |
| Twilio numbers owned | Twilio console | **Unknown** (not reachable from here) |

## 3. How to get the real counts (one query, read only)

Run in Supabase for the last 90 days, then divide by 3 for a month (`phone_activity`, migration 0085):

```sql
select direction, missed, count(*) as calls, round(sum(coalesce(duration_seconds, 0)) / 60.0) as minutes
from phone_activity
where kind = 'call' and started_at >= now() - interval '90 days'
group by direction, missed order by direction, missed;
```

Also read from the dashboards: seats and numbers on the Quo bill, and numbers and minutes on the Twilio usage page.
Fill the table in section 5 with those values.

**Result, Dec 22, 2026** (vps-ops action `call-volume`, run 51130222299, totals only):

| Month | Calls in, answered | Minutes | Calls in, missed | Calls out | Minutes out |
| --- | --- | --- | --- | --- | --- |
| October (part of the month) | 199 | 605 | 142 | 4 | 1 |
| November | 371 | 981 | 380 | 94 | 68 |
| December 1 to 22 | 395 | 1,134 | 371 | 184 | 208 |

2,140 calls with 448 outside numbers in the window, and 2,727 texts in and 3,872 texts out. At December's pace that is about
1,570 incoming minutes a month (1,134 / 22 x 31, plus missed calls of about 24), so about $20 a month at the $0.0125 of section 5.
Calls a staff member makes from the browser phone may not all be in this table.

## 4. Public prices used (fetched Dec 4, 2026; the pages show US dollars)

| Item | Price | Source |
| --- | --- | --- |
| Quo Business plan | $33 per user a month, or $23 a month billed yearly | https://www.quo.com/pricing.md |
| Quo Scale plan | $47 per user a month, or $35 a month billed yearly | https://www.quo.com/pricing.md |
| Quo extra phone number | $5 a month each; call forwarding included; one number per user included | https://www.quo.com/pricing.md |
| Quo Canada | One-time $19.50 carrier review and setup fee, and $1.50 to $3 a month messaging fee (as listed) | https://www.quo.com/pricing.md |
| Twilio local number, Canada | $1.15 a month | https://www.twilio.com/en-us/voice/pricing/ca |
| Twilio toll-free number, Canada | $2.15 a month | https://www.twilio.com/en-us/voice/pricing/ca |
| Twilio incoming call, local | $0.0085 a minute | https://www.twilio.com/en-us/voice/pricing/ca |
| Twilio incoming call, toll-free | $0.0220 a minute | https://www.twilio.com/en-us/voice/pricing/ca |
| Twilio browser or app leg (Voice SDK) | $0.0040 a minute, each direction | https://www.twilio.com/en-us/voice/pricing/ca |
| Twilio recording | $0.0025 a minute, plus $0.0005 a minute a month stored | https://www.twilio.com/en-us/voice/pricing/ca |

Quo's page says calling is "unlimited" under a fair usage policy it does not detail. Prices exclude tax. Check the pages
again on the day of the decision: they change.

## 5. The formula

Let `S` = Quo seats, `L` = Twilio staff lines, `N` = public numbers, `M` = incoming minutes a month.

- **Quo plus forwarding** = `S x seat price` + extra Quo numbers x $5 + `L x $1.15` + `M x (0.0085 + 0.0040)`.
  The Quo calling is unlimited, so forwarded minutes add nothing at Quo; the cost is the seats.
- **Twilio only** = `N x $1.15` (local) + `M x (0.0085 + 0.0040)`. No seats, no staff-line numbers if the public number
  rings the right person through the site's own menu.

Cost per 1,000 incoming minutes on Twilio, from the prices above, not a usage estimate: 1,000 x ($0.0085 + $0.0040) =
**$12.50**. So the per-minute cost is small either way; what decides it is the fixed cost.

| Fixed cost | Quo plus forwarding | Twilio only |
| --- | --- | --- |
| Seats | `S` x $23 (yearly) or $33 (monthly) | $0 |
| Numbers | `L` staff lines x $1.15, plus public numbers at Quo | `N` x $1.15 |
| Minutes | `M` x $0.0125 | `M` x $0.0125 |
| Monthly saving of Twilio only | | = `S` x seat price + (L - N) x $1.15 |

Worked units, not CarmaCars figures: each Quo seat dropped saves $23 to $33 a month; each staff line removed saves $1.15.

## 6. Conclusion

- On price alone Twilio only is cheaper, and by the Quo seat cost, because the Twilio minute cost is the same in both
  setups (both end on a Twilio line). The saving is `S x $23 to $33` a month. The size is unknown until `S` is read.
- It is **not a free switch.** Quo also gives the shared text inbox, call summaries, the number the bank's Interac text
  goes to, and the webhooks the site reads. Leaving Quo means building or buying each of those on Twilio (Twilio's text
  price for Canada was not fetched here).
- Recommendation: do not move yet. Fill section 3's counts. If the Quo seats cost more than the work of rebuilding texts
  and the e-Transfer reader is worth, keep Quo for texts and the shared number only (fewer seats, since staff already
  have their own Twilio line and need no Quo seat to take a call), which removes most of the saving risk. That is the
  cheapest safe step.

## 7. Sent to the owner

The owner gets this file's link and the one-line result: "Twilio only saves the Quo seat cost; the number is unknown
until the seat count and the 90-day call query are filled; do not move texts yet."
