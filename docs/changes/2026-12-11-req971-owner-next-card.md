# REQ-971: owner portal Next step card readable (Dec 11)

The co-owner's doc edit 11 (urgent): the Next step card on the owner portal showed white text on a white card, so owners could not read the invoice amount.

## What it does
- `.pt-card.pt-card--next.pu-next` in web/src/styles/owner.css sets the dark background and white text together, so portal.css (`.pt-card` white) can no longer win. The kicker stays red, the buttons keep their own colours.
- No migration, no data change. Web and native share the card.

## Limits
- No test: this is a colour rule (Test: GAP). Checked by reading the CSS cascade; a phone check in light and dark mode follows after deploy.

## Guides
No guide change: a colour rule only; no screen, button or path changed.
