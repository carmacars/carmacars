# REQ-1191: roadside help and call timer Live Activities (Dec 21)

Migration claimed: 7342 (roadside help read). Next free: 7343.

- Roadside help: a renter with an open accident or breakdown whose written report and photos are still due sees "Breakdown IN-1007, Report and photos due" with the report clock on the Lock Screen and in the Dynamic Island; past the deadline it says "Report overdue" with no clock; it goes when the report is in or the incident closes. It is the app's Work activity (kind help), so the server's push update while the app is closed (7234) carries it. `server_renter_open_incident` returns the incident number, kind and deadline only: no place, description or other party.
- Call timer: while the staff phone rings or is on a call, the Lock Screen and Dynamic Island show "On a call", the line, and a timer that counts up from the moment it connects; it ends at hang up. Started and ended by the phone on its own (no server, no push). It never shows a name or a number.
- Still not built: starting an activity by push (iOS 17.2 push-to-start).

## Guides
No guide change: the Dynamic Island and My trackers guide text lands with the guides refresh.

## For Renters
- After an accident or breakdown you report, the Lock Screen and Dynamic Island count down to the time your written report and photos are due.

## For Staff
- On a call in the app, the Lock Screen and Dynamic Island show the call timer.
