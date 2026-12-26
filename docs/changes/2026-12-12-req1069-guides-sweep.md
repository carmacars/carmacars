# REQ-1069: guide chapters edited in the repo are published, and CI now refuses an unpublished one (Dec 12)

Migration 6647 (guides). The owner, Dec 12: "make sure that every single thing is updated in the guides and academy."

## What changed
- Two chapters had been edited in docs/guides/content and never published by a migration, so production showed older text: renter `during-your-trip` and admin `owners-and-onboarding`. 6647 publishes them. The REQ-851 Search lines wait until its screens are on a train (the guides accuracy test needs the labels in code).
- `scripts/check-guides-published.mjs` runs in ci.yml on release branches: every chapter that differs from the train base must be published by a migration added since. `gen-guides.mjs` takes `GUIDES_ONLY=portal/slug,...` to publish just the chapters the check lists.

## Guides
`admin/owners-and-onboarding`, `renter/during-your-trip`.

## For admins
- The Owners and onboarding chapter of the Admin guide and During your trip in the renter guide read as the latest text.

## Investor deck
`web/src/features/deck/features.ts`: four features added from trains 4s to 4z (Photos and files on every booking, Combine invoices and choose how to settle them, One Messages inbox, A portal for partner rental companies). Words only; no other businesses or their plans.

## For investors
- The platform deck now shows the Messages inbox, booking files, owner invoice choices and the partner rental company portal.

## Academy (migration 6648)
- The Upload many photos lesson gets a scene for sending photos by WhatsApp (REQ-890).
- Three sections that shipped without a See it lesson get one: Unmatched calls, texts and emails (6396), Partner portal and partner costs (6435), Messages (6492). `node supabase/seed/4200_gen_academy.mjs --check` was failing on them before this.
- Staff who finished these sections stay finished: only lesson text is added.
