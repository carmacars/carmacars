# REQ-663: every academy waiver is removed (migration 6741, Dec 13)

The owner, Dec 13 01:15 UTC (decision card): revoke all waivers now.

- 6741 revokes every active waiver, writes one audit entry `academy_waivers_revoked_all` listing each person (the undo list), and `academy_waive` now refuses to make a waiver. Anyone formerly waived is held by the academy until they pass the sections they owe; their held pay is paid when they pass.
- The Waive the academy button is gone from the academy card; Take the waiver back stays for an old waiver.
- Guides: `admin/academy`, `admin/owner-money`, `admin/practice-runs-in-the-academy`, `va/sales` (waiver lines removed).

## Guides

`admin/academy`, `admin/owner-money`, `admin/practice-runs-in-the-academy`, `va/sales`.

## For admins
- There is no academy waiver any more: everyone finishes the required sections.
