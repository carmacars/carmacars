# REQ-1215: requests for partner cars are posted to the partner's WhatsApp group (Dec 18)

Staff pasted each request for a 01 Motors or Sauga City car into that partner's WhatsApp group by hand. Now the site does it.

- Migration 7225: partners.whatsapp_group_name (the exact group name, set in Admin > Partners > the partner > Edit), table partner_wa_posts (one row per request and partner), a trigger on bookings that queues a post when a request on a partner car arrives, and two server-only functions the poster calls.
- The poster on the server (infra/vps/wa-relay) asks the site for due posts every 15 seconds and sends each to the group with that exact name. If the number is in no such group, or two groups share the name, nothing is sent and the site retries every 10 minutes for 2 hours, then raises an Admin To do (partner_wa_failed) on the booking.
- The text: "New request for a car of yours", the car, the pickup and the return, in Toronto time. Never the renter, an address, a price or a contact (REQ-613).
- A partner with no group name set gets nothing. A request older than 6 hours is not posted.

## Dec 23: the poster could never be linked
A pair request stayed on the server until a link succeeded, so every reconnect asked WhatsApp for another code until it refused all of them (rate-overlimit, Dec 18 to 23). A pair request now ends after 10 minutes, or at once on rate-overlimit. Test: infra/vps/wa-relay/compose.test.mjs.

## Guides
No guide change: the partner Edit form has one new field.

## For admins
- Requests for 01 Motors and Sauga City cars are posted to that partner's WhatsApp group by themselves, with the car and dates only. Set the group name on the partner page (Edit).
