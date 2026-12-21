# Portal first byte (Dec 5, hotfix after train 2)

Cause (measured on the CI build, `npm run cf:build` plus `scripts/serve.mjs`, p75 of 5 phone loads):
- The Admin and Staff frames waited for the rail counts, chat counts and home address before the first byte. Those reads queued behind the page's heavy reads (admin_todo 230 ms, dashboard 190 ms), so first byte was 450 ms in most loads instead of 90 ms.
- /sign-in built its title from `getTokens()`, which reads the whole fleet (200 to 300 ms) for a brand name.
- The test stack had no copy of the public reads (production's pg_cron keeps it, migration 0533), so each page paid site_facts at 550 ms.

Fix: `components/Counted.tsx` sends the frame at once with empty counts and the numbers follow; the staff data check pop-up and home address card stream the same way; /sign-in uses `getTokensLite()`; the budget spec keeps the read copy as the cron does. The 1.75x CI allowance is removed.

Measured, same build, original budgets: /admin 952 to 96 ms, /staff 1172 to 361 ms, /sign-in 930 to 202 ms.

Open: `app.door` is a chain of 330 wrapper functions (about 6 ms a call warm, 130 ms on a connection's first call). Flattening it needs its own migration and an equivalence test over every call name.
Open: React #418 on /admin/vehicles/<id> did not reproduce in 4 loads on the production build.

## Guides

No guide change: the pages look and work the same, only the first byte is faster.
