# The Admin connector emails a staff member (REQ-1379)

The connector could email a renter or a lead, but not staff, so nobody could ask a staff member for their pay details from it. The new tool email_staff sends one email with the CarmaCars branding to one staff member. It always goes to the address on the staff record; an address cannot be typed. The email is previewed first and goes once when it is confirmed. The preview also shows what was already sent to that person this way.

The email goes by itself, not in the staff digest, and it also reaches someone whose access is locked or ended. A person's own quiet hours move it to the morning. An address that bounced is refused with the reason. Only an Admin can send one: agents cannot.

## Guides
No guide change: the tool explains itself in Claude, and every email it sends is in Settings > Logs > Emails, which the guide covers.

## For admins
- Ask Claude to email a staff member through the CarmaCars connector. You see the address and the words first, then you confirm.
- The email is in Settings > Logs > Emails.
