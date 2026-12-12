# Portal batch B and investor deck (REQ-695, 410, 441, 453, 455, 478, 888)

Migration 6639 (REQ-453 filter use counts only). Live audit Dec 12 found these marked not started; the code check shows most were built and their status was stale.

- REQ-695: built in 5561 (undo write-off, invoice next version, agreement follows). Status set to done.
- REQ-888: built in 6415 (every car on rent is a check-out). Tested in 99_req606_695_overrides_undo_writeoff.sql.
- REQ-455: the agreement tools already fold into one details block. Status set to done.
- REQ-441: viewport has minimumScale 1, so a phone cannot zoom out. Test nav.test.ts.
- REQ-410: five more same-page router calls keep the scroll; nav.test.ts checks `${base}?` and location.pathname calls.
- REQ-453: Portals merged into Site health tabs; no "More filters" test; filter use counts (migration 6639, /admin/filter-use).
- REQ-478: Documents > Business documents > Pitch deck lists the in-portal 2026 deck when the deck is shown to investors.

## REQ-453 tab merge (Dec 12)
Admin > Settings: the Portals group (Portals and view as, Demo portals, Agents) is now three tabs of Site health. Settings has four items instead of five. Addresses are unchanged. The staff portal had no such group. Filter use counts are not built.

## Guides
No guide change: no screen a guide describes moved, except Admin Settings, where the Portals tabs now sit under Site health.

## For investors
- Documents lists the 2026 pitch deck under Pitch deck, so it opens from there.

## For admin
- Logs has a Filter use tab: how often each list filter is used.
- The Portals pages (Portals and view as, Demo portals, Agents) are tabs of Site health.
