# Manager invites and a security sweep (Dec 5)

- A manager inviting a salesperson onto their team failed: the website called a database function the API could not
  reach (REQ-556, 5670). Migration 5993 adds the public entry, for the server only. Test 99_req556_manager_invite_door.
- Train 2's merged work left security definer functions without pg_temp last in their search path, three trigger
  functions open to PUBLIC and four foreign keys without an index. Migration 5994 fixes all of them (tests 99_r35sec and
  99_r48sec).

## Guides
No guide change: no screen changes.
