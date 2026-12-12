# Alerts stay on after the browser drops them (REQ-1085)

Owner words: "It seems like the alerts have turned off on the website again, and there should be a full screen thing that says to turn on alerts if it's off. I've seen it pop up once, but it doesn't pop up consistently."

Cause: when permission was granted but the browser had no subscription (push service dropped it, worker cleared), alerts stayed off until someone pressed Turn on. The full-screen prompt on every page already exists (REQ-670) but only asks again after 4 hours.
Fix: `usePushDevice` registers the worker and subscribes again by itself (no prompt), unless the person pressed Turn off in this browser (`cc-push-off`). It re-checks when a tab returns to the front after 60 s and asks the worker to update.

## For Admins
Alerts return by themselves after the browser drops them.

## For staff
Same, on every staff and field portal page.

## Guides

No guide change: the guides already say alerts stay on once turned on.
