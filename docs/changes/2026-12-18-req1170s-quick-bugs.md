# REQ-1172, 1178, 1185, 1192: quick bug fixes (Dec 18)

The owner, Dec 15: the sales calling bugs, the guide pop-up in the way, the shrunken homepage cars, alert sounds without an alert.

- REQ-1185: the car parade on the home page shrank every car once there were more than 16 cars (the slot padding was a percent of the parade width). The padding now scales with the car count.
- REQ-1192: every new lead, visitor, chat message or notification shows a line on screen with its sound, and in a tab that cannot play sound yet.
- REQ-1178: the call panel and the phone sit above the guide card, the guide offer moves to the top right during a call, and the call panel (with the notes and Call helper) can be dragged, remembers its place and goes home on a double click.
- REQ-1172: Check my phone (/staff/call-check) runs the Admin's test call for any staff member; failed steps go to the error log. The call problem box links to it.

## For staff
- A call that fails shows a Check my phone button; it tests the microphone, the call token and a test call, and tells an Admin what failed.
- The call panel can be moved by its header.

## For admins
- Failed Check my phone steps appear in the error log (path /staff/call-check).
- A sound for a new lead, visitor, chat or notification now also shows a line on screen.

## Guides
No guide change: the Check my phone button and the movable call panel are described on the screen itself, and no guide names a moved or renamed button.
