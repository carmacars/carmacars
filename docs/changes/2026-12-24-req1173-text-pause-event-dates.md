# REQ-1173, REQ-669, REQ-079, REQ-576: replies say when texts are paused, undated events are named, mail comes back from the trash

- Reply channels: while Quo refuses every text, Text shows Not connected with the reason. A person whose answer only waits in that paused queue is flagged like anyone still waiting (migration 7599).
- Promo calendar: the To do "Fill in the promos coming up" also names an event page with no dates, 120 days before its usual month. The promo email keeps the capitals of a holiday or event name (7599).
- Search Console: a deploy run inspects fewer pages, so the 3-hour run that clears stored errors keeps its share of Google's daily limit.
- The rent@ mailbox script uses the labels the mailbox already has, brings wanted mail back from the trash and reports new mail that lands there. It waits for the owner's sign-in.

## Guides
No guide change to a published chapter: the promo calendar line in docs/guides/src/guides/train2.py now says that the To do also names events with no dates; the guides build publishes it.

## For admins
- Reply channels: Text shows Not connected, with the reason, while the phone provider refuses texts.
- Promo calendar: one To do names the events in the next four months that still need their dates.
