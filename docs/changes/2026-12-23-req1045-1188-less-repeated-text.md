# REQ-1045, 1182, 1188: less repeated text on place and car pages, and the weekly AI check records itself

- REQ-1045: a place page and a car page (make, model or year) no longer print what every other one prints. The full rental rules,
  14 fees and refund tiers are the page's own four figures and two links (/requirements, /cancellation-policy); the per-car
  price lines and the price table are gone where the page already shows the cars; the lists the table under them repeated
  are the table only; the driving score's method is one sentence. Questions about the place come first, then one
  general one. Every REQ-678 section stays on the page and no stored data is deleted. The app's pages use the same data.
- REQ-1188, REQ-1182 (7430): connector tools ai_answers (cited share by week and engine, AI bot visits of 7 days) and
  record_ai_answers (refused unless it says what was asked). The growth agent asks one engine a day when it has no run
  this week, in two chats of 15 questions so it fits one run. Baseline:
  docs/seo/ai-answers-baseline-2026-12-23.md.
- Measured on a local copy, own text shared with a neighbour: place page 66% to 44%, detailing place page 69% to 57%, car year
  page 63% to 49%; pages 28% to 42% shorter. The 20% target of the plan is not met.
- Test: web/src/features/accident-help/content.test.ts, supabase/tests/99_req785_crawler_errors.sql section 13.

## Guides
No guide change: no button, menu or screen changed; Settings > Search > AI answers works as its guide says.

## For admins
- Place and car pages are shorter: each shows its own local facts, and links to the one page with the rules and fees.
- The weekly check of 30 accident questions in AI engines can now be recorded through the connector.
