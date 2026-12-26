# A check-in starts from the car's last check-out (REQ-1433)

- The renter's check-in page shows the car's last photos, km and fuel with their date.
- "Yes, this is accurate" records them as the check-in. "No, upload my own check-in" opens the form.
- An earlier reading the renter has not accepted is written on the report and never charged against.
- After a check-in is sent, the form closes and says what happens next.

## For renters
- Check in with one tap if the car's last check-out photos are accurate, or upload your own.

## For field staff
- "Use those photos" on a check-in also finds the earlier check-in when the car has no earlier check-out.
- The "blanks in the agreement" notice is gone once you hand the device to the renter.

## For customer service
- A renter can now accept the car's last check-out as their check-in.

## For Admins
- A check-in saved with no reading says on the report what it starts from. No km is charged from it.

## Guides
- `renter/before-pickup`: accept the last check-out or upload your own (docs/guides/content/renter.json)
