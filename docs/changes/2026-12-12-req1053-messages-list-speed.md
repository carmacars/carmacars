# REQ-1053: the Messages list no longer slows every staff screen (Dec 12)

Migrations 6603 and 6612. Follows REQ-561, REQ-123, REQ-940 and REQ-941 (live audit item 3, Dec 12).

## Evidence (vps-ops db-load, Dec 12 03:20 to 03:45 UTC)
- Visitor "database is busy" errors stopped when REQ-846 went live (Dec 11 08:20 UTC). Crawler 503s stopped when REQ-848 went live (17:30 UTC). PostgREST 5xx fell from about 5,000 an hour to about 12.
- Left: staff reads failing as "The system was busy" (chat_inbox, live_map) and slow booking pages. In 2 minutes of live database time, `server_msg` took 30 to 49 s at 4.3 to 4.9 s a call.
- The Messages list (6490) took 5.9 s for an Admin and 32.8 s for a Sales member (806 conversations). The top-bar badge read the whole list every 30 seconds in every staff tab.

## Causes and fix
- JIT: the list's estimated cost passed the JIT limits; compiling took 1.6 s of a 1.7 s read on a nine-conversation database. `app.msg_list_rows` and `public.server_msg` now run with `jit = off` (as 1080 did for the live map).
- Five reads a conversation: `app.msg_summary` reads the last 60 items once and gives the last item, our last reply, the first unanswered message and the unread count.
- Roles per conversation: `app.msg_can_for` takes the person's scope and Admin and field flags, worked out once per list. `app.msg_can` keeps its signature and calls it, so there is one rule.
- Badge: `msg_badge` keeps the count 30 seconds per person, so open tabs share one read. Any call that can change what is unread (read, thread, mute, reply, post) clears it.
- Same rows and columns: checked against the old functions for Admin, customer service, Sales and field staff, with and without a search.

## Tests
supabase/tests/99_req805_person_reads.sql (REQ-1053 section); supabase/tests/99_req293_car_swap_price.sql (without the cars).

## The "Change the car" options (6612)
- `app.car_change_options` priced every car in the fleet on each staff booking page (2 to 6 s, 195 slow reads in 96 h). The page now asks with `cars: false` (only whether the car may change); the form reads the cars and their prices when it opens. It also runs without JIT.

## Guides
No guide change: no screen, button or path changed; the lists only load faster.

## After deploy
Run vps-ops `db-load`: the Messages list should take under 1 s for an Admin and for a Sales member, and `server_msg` should not be a top database user.

## For staff
- Booking pages open faster: the free cars for "Change the car" load when you open it.
- Messages, the live chat inbox and the live map open faster, and they no longer say "The system was busy" when many tabs are open.
