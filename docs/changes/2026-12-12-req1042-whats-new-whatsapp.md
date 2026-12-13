# REQ-1042: What's new per update, and the Team WhatsApp post from the server (Dec 12)

## Why it stopped
- The pop-up shows the newest release in docs/releases that a person has not seen. Every deploy since Nov 24 went out under the same release, r50 (its note just kept growing), so everyone had seen it and nothing opened.
- The Team WhatsApp posts were typed by hand in web.whatsapp.com on a laptop, so they stopped when it was closed.

## What it does now
- web/scripts/whats-new.mjs also reads docs/changes/YYYY-MM-DD-*.md (from Nov 25) and makes one release per day, u<YYYYMMDD>, from the "## For staff / owners / renters / investors / partners / admins" bullet lines. A person who missed several days sees them together (8 lines at most, newest first); seeing the newest counts as seeing the older ones. Investor feeds skip a day with nothing for investors.
- Rule for authors: a change note that changes anything a person sees ends with those sections (docs/engineering-rules.md). A note without them adds nothing to What's new and nothing to WhatsApp.
- docs/changes/2026-12-12-whats-new-catchup.md is the catch-up for Dec 6 to 12.
- infra/vps/wa-relay: a small container on the server, one more linked device on the CarmaCars Business number (the library @whiskeysockets/baileys 7.2.1). It only sends: no reading, no replies, one group found by its exact name ("CarmaCars Team"), one message every 8 to 20 seconds, at most 12 an hour, 5 tries then failed/. State is in /var/lib/carmacars-wa (auth, outbox, sent, failed, status.json).
- scripts/deploy/wa-relay.sh: install, announce, pair, status, post. deploy-vps.yml runs `announce` as its last step after the live self-check (continue-on-error: a problem warns, it never fails a deploy). .github/workflows/wa-relay.yml runs any of them by hand.
- Posts owed = per-day releases dated 2026-12-12 or later (WA_ANNOUNCE_SINCE) with "## For staff" lines and no file yet in outbox, sent or failed, so a re-run never posts twice.

## Why this way (options checked Dec 12)
- WhatsApp Cloud API groups: need an Official Business Account, 8 people at most, only groups made through the API, and the WhatsApp Business app number is excluded. Our Team group exists and is bigger. Not usable.
- Cloud API broadcast or community: not a group post. Not what the team reads.
- Linked device on the server (chosen): the same thing web.whatsapp.com is, kept alive on the server. It is not an official API, so WhatsApp could in theory restrict the number; the volume is a few short posts a day to a group the number is already in, and nothing is read. If the number is ever unlinked, status shows logged_out and the posts wait in outbox.

## Owner step (once)
Run the GitHub workflow wa-relay with action pair and the CarmaCars number (country code, digits only). The run prints an 8-letter code. In WhatsApp Business on the CarmaCars phone: Settings, Linked devices, Link a device, Link with phone number instead, type the code. Then the missed updates post by themselves.

## Tests
infra/vps/wa-relay/compose.test.mjs (`node --test infra/vps/wa-relay/compose.test.mjs`). The link and the send need the real number and cannot be tested here.

## Guides
No guide change: the pop-up and the WhatsApp post show release notes, they add no screen or button.

## For staff
- What's new shows one entry per day again, and release updates are posted to this group by the server.
