# A guide change is one change, not four copies

REQ-1378. No screen, email or price changes. One migration: 7759.

## For Admin
- Nothing to do. A release publishes the guide chapters it changed, as before. Your own edit of a chapter stays until a release changes that chapter; then it is in the history, with Revert.

## For developers
- Edit the chapter in `docs/guides/src/guides` and export it to `docs/guides/content`. That is all: the deploy's Seed step (`web/scripts/seed-guides.mjs`) publishes what changed, through `app.guide_release_changed` (7759). `guide_sections.released` keeps the text that was released last. A chapter that is removed or gets a new address in the repository still needs a migration that unpublishes the old one.
- No migration carries guide text. `scripts/check-migrations.mjs` refuses one from 7800 on. A migration already written with it still works: the Seed step then finds nothing left to publish.
- Why: in one day 116,601 of 146,067 new migration lines were copies of guide chapters.
- `scripts/check-guides-published.mjs` and `supabase/seed/gen-guides.mjs` are gone.
- The migrations up to 7748 are folded into the baseline.
- Folding the guide migrations showed that the guide check had matched some labels to the guides' own old text. Two were stale and are corrected (Print the cards, Add to my calendar); 28 are headings, labels the app builds from parts, or not yet matched word for word: listed under `folded_labels` in `scripts/guides-accuracy-allow.json`, a list that only shrinks, as each chapter is next edited.

## Guides
`admin/fleet-and-listings`, `va/fleet`, `field/my-hours-and-pay`: two button names corrected (Print the cards, Add to my calendar). Nothing else a person does on a screen is different.
