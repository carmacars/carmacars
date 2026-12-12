# REQ-1069: guide chapters edited in the repo are published, and CI now refuses an unpublished one (Dec 12)

Migration 6647 (guides). Abbas, Dec 12: "make sure that every single thing is updated in the guides and academy."

## What changed
- Two chapters had been edited in docs/guides/content and never published by a migration, so production showed older text: renter `during-your-trip` and admin `owners-and-onboarding`. 6647 publishes them. The REQ-851 Search lines wait until its screens are on a train (the guides accuracy test needs the labels in code).
- `scripts/check-guides-published.mjs` runs in ci.yml on release branches: every chapter that differs from the train base must be published by a migration added since. `gen-guides.mjs` takes `GUIDES_ONLY=portal/slug,...` to publish just the chapters the check lists.

## Guides
`admin/owners-and-onboarding`, `renter/during-your-trip`.

## For admins
- The Owners and onboarding chapter of the Admin guide and During your trip in the renter guide read as the latest text.
