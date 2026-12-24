# What's new and the Team group no longer miss later updates of the same day (REQ-1042, REQ-815, REQ-151)

An update has one id a day. Once a person had seen that day's pop-up, or the day's post had gone to the Team WhatsApp group, lines from a later deploy of the same day were never shown or posted.

- The pop-up remembers how many lines the person saw. It opens again when the day has more.
- The group post remembers its lines. Lines that ship later the same day join the post while it waits, or go as a second short post with only the new lines.
- The group still gets nothing until the owner links the CarmaCars WhatsApp number once (GitHub > Actions > wa-relay > Run workflow, action pair).
- The model pages show the yearly maintenance estimate in whole dollars, so the number stays on one line on a phone.
- On a phone the investor menu's words no longer touch, and a long name fits in the investor home's top box (REQ-151).

Tests: infra/vps/wa-relay/compose.test.mjs, web/src/features/investor/updates.test.ts.

## Guides
No guide change: no button, page or path changes.

## For staff
- What's new opens again when more updates go live on the same day.

## For admin
- What's new opens again when more updates go live on the same day, and the Team group gets them too once the number is linked.

## For investors
- On a phone, the menu words and a long name fit on the screen.
