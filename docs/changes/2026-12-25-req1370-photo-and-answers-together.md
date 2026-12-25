# REQ-1370: a photo is never refused because the answers were being saved

In a check-out or check-in, the site saves the answers by itself while photos are sending. When the very first photo and the very first answers arrived in the same moment, both made the report and one was refused, so a photo could be missing. Now the second one waits a moment and joins the same report.

Migration: 7754.

## Guides

No guide change: no button or page changes.

## For admin
- Handovers: a photo sent at the same moment as the answers is always kept.
