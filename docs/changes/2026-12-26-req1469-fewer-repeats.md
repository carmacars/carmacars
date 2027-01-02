# REQ-1469: fewer repeated messages and To dos

- The "We have your details" email and text wait 15 minutes, and are dropped when another message reaches the person first. A text or email they sent us is still answered at once.
- An agent or a thread cannot chase the same amount twice in a day unless the person has written since.
- A signature flagged for both the typed name and the drawing is one To do.
- "Job not acknowledged" ends when the pickup or return is recorded on the booking.
- A visitor is one alert a day (turned Hot, or an alert-on-its-own signal).
- The "Sent: return time notice", "Sent: owner debit failed" and "Sent: payment link" phone alerts are digest lines now.

Migrations 7869 and 7870. 7879 merges the signature checks that were already double.

## Guides
No guide change: no screen, button or step changes. Alerts and messages are sent less often.

## For Admin
- A signature with a different name and a different drawing is now one To do.
- "Job not acknowledged" To dos close by themselves once the handover or return is recorded.
- One alert a day for a visitor. Return time and failed debit alerts no longer arrive twice.
- People who fill a form and get another message from us right away no longer also get "We have your details".

## For Customer Service
- A signature with a different name and a different drawing is now one To do.
