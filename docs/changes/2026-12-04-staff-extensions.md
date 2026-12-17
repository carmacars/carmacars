# Staff extensions (Dec 4, migration 5521)

REQ-132, REQ-543, REQ-544, REQ-545, REQ-547, REQ-729. Queue doc sections 2, 38 to 41 and 43.

## What changed

- Every active staff member holds an extension at once (10, 11, 12 and up), with no Admin step. A person who stops
  being active frees it, and the next hire gets the lowest free one (REQ-545).
- Quo's phone menu takes one digit (0 to 9), so per-person menu options cannot hold 25 or more people. Quo gets one
  option that forwards to the Twilio business number. Twilio asks the caller for the extension and rings only that
  person's browser phone (portal and app). No Twilio number is bought per person (REQ-729: the cheaper way).
- Not online or not answered: one blanket greeting with the person's name and position (Program setting
  phone_ext_greeting; staff cannot change it), then a voicemail of up to 2 minutes. The call is never forwarded to the
  main line or anyone else (REQ-543, REQ-544).
- Voicemails are copied to our storage (calls/voicemail/<id>.mp3), deleted at Twilio when Program settings say so, and
  listed with Play on the person's profile. The person gets the alert "Missed call on your extension".
- The call screen shows a voicemail script with the person's extension on calls they place (REQ-547). The profile shows
  it too.
- Staff are told their extension (alert "Your extension is 12") when the Admin sets the Quo option, and each new hire
  at once after that.
- The Content Security Policy lets the Twilio Voice SDK post to eventgw.us1.twilio.com (BR-446 showed every call report
  blocked).

## Owner steps (laptop, in order)

1. Quo web app, Settings, Phone numbers, the CarmaCars main number, Call flow. In the phone menu, add option 9 (or a free
   digit): "Staff extension", action Forward to an external number: the Twilio business number (Twilio console, Phone
   Numbers, Active numbers). Add to the menu greeting: "If you know your party's extension, press 9 at any time."
2. CarmaCars Admin, Settings, Program: set "Staff extensions: the Quo menu option" to 9 (the same digit) and Save. Every
   staff member gets an alert with their extension and how callers reach them.
3. Test: call the main line, press 9, enter a staff member's extension. Their portal rings. Let it ring out: the greeting
   plays and a voicemail is saved on their profile.

The per-person "Get a number" and Buy buttons from release 51 stay in Admin > Settings > Staff but are not needed.

## Sales calls with hidden numbers (migration 5960, REQ-770)

A Sales rep's Call button sends the masked number and the lead id. The server found the number only when the masked text
matched, and otherwise refused with "Open the record again and press Call or Text there" (a 400, BR-455). Now a lead the
person holds (assigned to them, or a live claim) gives its number whatever the masked text says. A lead they do not hold
still gives nothing. The other failures in the same reports were the database connection pool timing out (REQ-561).

## Leavers and the voicemail list (migration 5961, REQ-543, REQ-545, REQ-729)

A person who leaves frees their extension at once, even when they hold a bought Twilio number: the line row stays
(extension empty) so the monthly charge stays visible, and the next hire gets the freed extension. If they return they get
a new free extension. Admin > Settings > Staff has a card "Voicemails and phone lines": the last 50 voicemails left on
extensions (play in the page) and the lines of people who left, each with Release.

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
