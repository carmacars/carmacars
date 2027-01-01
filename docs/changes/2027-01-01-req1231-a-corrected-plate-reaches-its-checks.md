# A corrected plate reaches its ticket and toll checks (REQ-1231)

A deposit review kept the plate its car had at the return. When the plate was put right later, the ticket and toll checks still used the old one: a city was searched under a plate no car has, and "nothing found" counted. One car and two rentals were affected. No deposit went out on them.

Migration 7985: when a plate is put right, the car's returned rentals and the newest sweep take the right plate, and searches made under the old one are made again. A car that got new plates keeps the old plate on its past rentals when that plate is in its plate history, on its ownership, on a toll or ticket, or on the 407 account.

Nothing is paid, charged or released by this change.

## Guides
No guide change: the same pages.

## For finance
- Ticket checks: when a car's plate is corrected, its returned rentals are searched again under the right plate. If the old plate looks real and a deposit is held, a To do asks whether it was ever on the car, and the deposit waits for the answer.
