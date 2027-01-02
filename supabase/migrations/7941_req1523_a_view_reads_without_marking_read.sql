-- 7941 (REQ-1523, Jan 1 2027): while an Admin views as a renter, an owner or a staff member, Messages never opened: the website refused
-- every call it did not know as a read. Such a call now runs in a read-only transaction, so a conversation must open without writing:
-- "peek" (only the website's server sends it, for an Admin's view) leaves the person's read time and unread count as they were. The
-- staff side knew "peek" since 6490, but still cleared the kept count of the menu badge.
-- Tests: supabase/tests/99_r48_site_calls.sql (REQ-1523)
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7941: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('public.server_msg(uuid,text,jsonb)'::regprocedure,
  $o$'file_get', 'typing') then delete from msg_badge where user_id = p_user; end if;$o$,
  $n$'file_get', 'typing') and not (p_call = 'thread' and coalesce((p ->> 'peek')::boolean, false)) then delete from msg_badge where user_id = p_user; end if;$n$);

-- a read-only transaction refuses the statement itself, also when it would write no row
select pg_temp.patch_fn('public.server_msg(uuid,text,jsonb)'::regprocedure,
  $o$    insert into msg_state (user_id, convo, read_at) select p_user, v_convo, now() where not coalesce((p ->> 'peek')::boolean, false)
      on conflict (user_id, convo) do update set read_at = now(), updated_at = now();$o$,
  $n$    if not coalesce((p ->> 'peek')::boolean, false) then insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now())
      on conflict (user_id, convo) do update set read_at = now(), updated_at = now(); end if;$n$);

select pg_temp.patch_fn('public.server_msg_renter(uuid,text,jsonb)'::regprocedure,
  $o$    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now()) on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    return jsonb_build_object('booking', b.booking_number$o$,
  $n$    if not coalesce((p ->> 'peek')::boolean, false) then
      insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now()) on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    end if;
    return jsonb_build_object('booking', b.booking_number$n$);

select pg_temp.patch_fn('public.server_msg_owner(uuid,text,jsonb)'::regprocedure,
  $o$    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now()) on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    return jsonb_build_object(
      'items'$o$,
  $n$    if not coalesce((p ->> 'peek')::boolean, false) then
      insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now()) on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    end if;
    return jsonb_build_object(
      'items'$n$);
