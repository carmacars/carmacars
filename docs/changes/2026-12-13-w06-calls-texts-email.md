# Calls, texts and email, part B: verified owner requests and the gaps closed (Dec 13)

- REQ-545 (7050): no staff phone number is bought while the number of someone who left is still paid for. Get a number refuses and names it; **Use the free number** on the person's line gives them that number (price, Quo step and calls follow, nothing is sent to Twilio) and tells them their line is ready. The Admin guide (Texts and calls) says so (7053).
- REQ-614 (7051): a customer's text (Quo or Twilio) and an email to our inboxes now alert their salesperson too (bell and push, "Your customer ... wrote"), as a live chat and a portal message already did. A code or machine sender alerts nobody. The alert opens the conversation in Messages.
- REQ-715: on the staff phone, an HTTP error from our phone service (400, 403, 502, 504 and the rest) gets one more try, then the call screen shows a plain reason with the code, so a bug report carries it. Before, a proxy's 502 or 504 page showed only "The call did not start".
- REQ-982 (7052): an email a renter or an owner sends to our inboxes (tied to them since 6394) now shows in their Messages conversation, counts as unread, is found by search, and the reply goes back by portal and email. Automatic emails stay out.
- Checked live and recorded with proof: REQ-547, 548, 564, 613, 631, 638, 664, 668, 687, 691, 727, 729, 763, 766, 776, 814, 832, 878, 915, 917, 919, 925, 926, 933, 980, 1077, 1087, 1102, 1134.
- Test: supabase/tests/99_req543_staff_extensions.sql (REQ-545); supabase/tests/99_r48_site_calls.sql (REQ-614, REQ-982); web/src/features/phone/voice.test.ts and twilio.test.ts (REQ-715).

## Guides

- `admin/texts-and-calls-the-quo-phone-line`: Use the free number (published by 7053).

## For admins
- Settings > Staff and roles: while a number of someone who left is still paid for, a staff member's line shows Use the free number instead of Get a number.
- An email a renter or owner sends to our inboxes now shows in their Messages conversation.

## For staff
- Sales: you get an alert when a customer you handle texts or emails us, not only for live chats and portal messages.
- Messages: a renter's email to our inboxes is in their conversation, with the unread count.
- Phone: when a call cannot start because the server answered with an error, the call tries once more, then says why, with the error code.
