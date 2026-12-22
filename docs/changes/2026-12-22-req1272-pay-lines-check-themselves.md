# REQ-1272: the monthly pay run checks itself, line by line (Dec 22)

On pay day the site makes, checks and approves the run. A line that fails a check (the parts do not add up, an expense changed or has too much HST, a commission or an expense on two lines, nothing left to pay) is held alone with one To do that says why, and closes by itself once the line is right. Someone still clocked in from that month no longer stops everyone's pay: they wait alone, their hours can still be fixed, and their pay is then added and sent. The approval alert and To do come only when the site could not approve the run.

## Guides
- `admin/owner-money`: the payday steps, what a held line and a forgotten clock-out do.

## For admins
- Staff pay is checked and sent by itself on pay day. You only get a To do for a line that fails a check, with the reason.
- A forgotten clock-out holds only that person's pay. Set when they finished and it is paid by itself.
