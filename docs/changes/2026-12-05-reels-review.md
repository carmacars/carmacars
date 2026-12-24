# Reels reviewed for REQ-599 (Dec 5): each idea with a decision

Read from each reel's own post text in Instagram (signed in). Video-only content with no text (DgQxJdGICPO) is the visitor map look and stays with REQ-676.

| Reel | Idea | Decision |
| --- | --- | --- |
| DgcF2ivymLz (ChatGPT 100 backlinks) | A list of 100 free backlink sources, found with AI | Built already as the scheduled backlink and presence job (REQ-665 in the SEO thread). No new work. |
| DgdYBSSPhPP (app marketing ad) | An ad for an app service, no idea of use | Declined. |
| DgdSX1uK6rm (Pay button in 3 steps) | Full-width pay button pinned to the thumb zone, 44pt or taller, Cancel far from Pay | Queue item 235 (Visual polish thread). |
| DgdKLNQuBQ3 (20 platforms for ChatGPT visibility) | Register the business on 20 directories so AI search names it | Added to the backlink job's target list as "AI visibility listings"; the list itself is behind a DM, so the job uses the known sources (Google Business, Bing Places, Apple Business Connect, Yelp, Trustpilot, Clutch-style directories, Wikidata). Build in the SEO thread. |
| DgVC5Uoougw (steal competitor backlinks; Claude makes reels from questions) | (1) Export competitors' inbound links, keep the ones we lack, work through 10 easy wins. (2) Reels that answer renter questions, one question per reel, no pitch | (1) Added to the backlink job as a monthly "competitor gap" step (SEO thread). (2) Accepted for the calendar: the "How renting works" pillar gets one reel per common renter question; filmed, never stills (REQ-615). |
| DZSy9P-syvl (image SEO) | Keyword file names, alt text, WebP, compression | Queue item 244 (SEO thread, per-photo alt text and file names). |
| DgQxJdGICPO (visitor map look) | The look of the live visitor map | REQ-676 (G8 visitor map thread). |
| DfN_Zw2iQtY (SEO and AEO list, DM only) | Backlinks and presence for AI answers | Covered by the same backlink job as DgdKLNQuBQ3. |
| DgYqNXOR27g (10 splash screens) | Short branded launch screen for the app, mascot or logo motion | Queue item 242 (Visual polish thread). |
| DgXMk-3olLf (car rental loyalty card) | A wallet loyalty card: stamps, a nudge before summer, a free day for a friend | Accepted: ties to the Apple/Google Wallet pass (REQ-351, waits on the wallet keys) and the staff and owner rewards; first pass is the "free day when you bring a friend" referral, already live. |
| DgapQd5R3xU (keyboard Next and Done keys) | Next and Done keys on every form | Queue item 243 (Visual polish thread). |

Not built here: the SEO and polish items belong to their threads and are only recorded as decisions.

## Built or declined (Dec 13, worker 10 of the REQ triage)

| Reel | Now |
| --- | --- |
| DgcF2ivymLz | Built: the weekly backlink and presence job (5825, Admin and Sales > Marketing > Web presence). |
| DgdYBSSPhPP | Declined (no idea to use). |
| DgdSX1uK6rm | Built: the pay button pinned in the thumb zone on a phone (`web/src/styles/ui-kit.css`, REQ-235). |
| DgdKLNQuBQ3, DfN_Zw2iQtY | Built: migration 7092 adds the AI visibility listings missing from the work list (Wikidata item, Crunchbase profile); the others were there since 5825. |
| DgVC5Uoougw | (1) Built: migration 7092 adds "Competitor backlink gap" for Sales; the weekly job opens it again on its first run of each month. (2) Built: the content calendar's "How renting works" pillar (3263). |
| DZSy9P-syvl | Built: alt text on every car photo (`web/src/features/seo/photo-meta.ts` photoAlt), WebP at the width the screen needs (`web/src/lib/photo-sizes.ts`, the cutout route). Keyword file names: built Dec 24 (REQ-1333) in the public address (`/photos/<width>/<photo>/<what it shows>.webp`, `web/src/lib/photo-fit.ts`); the storage keys stay ids (docs/engineering-rules.md, uploads). |
| DgQxJdGICPO | REQ-676 (visitor map look). |
| DgYqNXOR27g | Built: the app's launch screen (`apps/carmacars-native/app.config.ts`, expo-splash-screen with the mark). |
| DgXMk-3olLf | Built in part: the refer-a-friend free day and the wallet card code (`web/src/features/wallet`); the Apple and Google Wallet pass waits on the wallet keys (REQ-351). |
| DgapQd5R3xU | Built: Next and Done on the phone keyboard in every web form (`web/src/lib/forms/guard-dom.ts`, enterKeyFor) and Done on every one-line field of the app (`apps/carmacars-native/src/ui/kit.tsx` Field). |
| vt.tiktok.com/ZSsPh53uf | Not reviewed: a TikTok short link needs a signed-in browser to open, and no record of what it shows exists. Owner step: say in one line what the TikTok shows, or paste its caption. |

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
