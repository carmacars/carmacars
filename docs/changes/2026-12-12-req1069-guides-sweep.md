# REQ-1069: guide chapters edited in the repo are published, and CI now refuses an unpublished one (Dec 12)

Migration 6647 (guides). Abbas, Dec 12: "make sure that every single thing is updated in the guides and academy."

## What changed
- Three chapters had been edited in docs/guides/content and never published by a migration, so production showed older text: renter `during-your-trip`, admin `owners-and-onboarding`, and admin `search-car-pages-landing-pages-and-guides` (REQ-851: the Indexed share by page family card, the place ring fields, the connector fields). 6647 publishes them.
- `scripts/check-guides-published.mjs` runs in ci.yml on release branches: every chapter that differs from the train base must be published by a migration added since. `gen-guides.mjs` takes `GUIDES_ONLY=portal/slug,...` to publish just the chapters the check lists.

## Guides
`admin/search-car-pages-landing-pages-and-guides`, `admin/owners-and-onboarding`, `renter/during-your-trip`.

## For admins
- The Search chapter of the Admin guide now explains the Indexed share by page family card and the place sitemap ring fields.
