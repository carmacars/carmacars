# REQ-1390: today's cars first on the Check-in page, and a check-in just done stays

Staff report BR-507: the page listed the oldest late cars first, so today's stood far below them. It now starts with **Today**, then **Late** (newest first), then **Coming up**. A return kept its first date after the rental was extended; it now goes by the booking's own return time.

Also, a check-in left the Check-in page the moment it was recorded, so the field person could not find the car they had just handed over. The page now also lists what was done in the last 7 days, newest first: the person's own check-ins and check-outs. A job page opens from 36 hours before until 24 hours after it is done, so other rows are plain text, no link. The search looks in both lists, and the number on the button still counts only what is due (migration 7873, app.field_check_done).

BR-506 had another cause (a pickup nobody recorded) and stays fixed.

## Guides
`field/a-return`: the order of the list and Done in the last 7 days.

## For staff
- Field work: **Check-in** now starts with today's cars, then the late ones with the newest on top. An extended rental shows its new return date.
- Field work: a check-in or check-out you just did stays on **Check-in** for 7 days, under **Done in the last 7 days**. For the first day you can tap it to open it again.
