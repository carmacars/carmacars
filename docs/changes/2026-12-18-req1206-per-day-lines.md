# Fewer days covered moves the per-day fees too (REQ-1206)

When the days an insurer covers change, the invoice's next version now moves every per-day fee line (VLF, winter
tires, CDW) with the rental line. Before, only the rental line moved (CC-10858: 13 days on the rental, 30 on the fees).
A one-off line, or a line typed with other days, stays as it is.

## Guides
- No guide change: no screen changes

## For admins
- When the days an insurer covers change, the per-day fees on the next invoice version follow them.

## For staff
- When the days an insurer covers change, the per-day fees on the next invoice version follow them.
