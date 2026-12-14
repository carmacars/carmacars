-- 7031 (REQ-563): the caller pop-up, with the call helper inside it, opens on Quo calls too.
-- The owner, Nov 15: "the calls through quo dont prompt the call helper to show up".
-- Since 6598 a staff member who is not an Admin sees an incoming call only when it is theirs (sent_by). A call answered or placed
-- in the Quo app carries only the Quo user (quo_user_id), never sent_by, so it never opened the pop-up for staff; and a call
-- placed from the Quo app (direction out) was not listed for anyone. Now:
--   1. app.caller_live lists Quo calls in both directions (a Quo call has quo_id; a call placed from the site is still listed
--      from outbound_calls, so it is not listed twice), with their own direction.
--   2. A call is a staff member's own when it was theirs on the site (sent_by) or their Quo user took or placed it
--      (staff_profiles.quo_user_id, set by an Admin). Admins still see every call.
--   3. app.caller_open opens the renter's page from a Quo call placed in the app, as from an incoming one.
-- No applied migration is edited: both functions are patched in place (the patch refuses when the text is not found).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7031: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.caller_live(uuid, jsonb)'::regprocedure,
  $o$'id', a.id, 'thread_id', t.id, 'direction', 'in',$o$,
  $n$'id', a.id, 'thread_id', t.id, 'direction', a.direction,$n$);
select pg_temp.patch_fn('app.caller_live(uuid, jsonb)'::regprocedure,
  $o$a.kind = 'call' and a.direction = 'in' and a.started_at > now() - interval '30 minutes'$o$,
  $n$a.kind = 'call' and (a.direction = 'in' or a.quo_id is not null) and a.started_at > now() - interval '30 minutes'$n$);
select pg_temp.patch_fn('app.caller_live(uuid, jsonb)'::regprocedure,
  $o$and (v_admin or a.sent_by = p_by)$o$,
  $n$and (v_admin or a.sent_by = p_by
                or (a.quo_user_id is not null and a.quo_user_id = (select sp.quo_user_id from staff_profiles sp where sp.user_id = p_by)))$n$);

select pg_temp.patch_fn('app.caller_open_pre2995(uuid, jsonb)'::regprocedure,
  $o$a.kind = 'call' and a.direction = 'in' and a.started_at > now() - interval '60 minutes'$o$,
  $n$a.kind = 'call' and (a.direction = 'in' or a.quo_id is not null) and a.started_at > now() - interval '60 minutes'$n$);
