-- 7763 (REQ-1403, the owner Dec 25 2026): the staff assistant gets everyday work done, each time as a card with Confirm:
--   change a booking's return (booking_staff_edit through assistant_return, as Edit the booking), a note on a renter (renter_note_add, as the caller card),
--   close a task (task_complete, task_done), and answer a renter (Messages). Each runs through the same function as its screen, so
--   the same people may do it and the same checks refuse it. No money moves: a longer rental only shows what is then to collect.
--   assistant_look gains the renter of a booking, the open tasks a person may close, and how a reply to a renter goes.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7763: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. what a card may run
select pg_temp.patch_fn('app.assistant_action_door(text, text, text)'::regprocedure, '    else app.assistant_action_door_pre0810',
$b$    when p_portal in ('admin', 'va') and (p_tool, p_name) in (('change_return', 'assistant_return'), ('add_note', 'renter_note_add'), ('reply_renter', 'assistant_reply')) then 'ops_do'
    when p_tool = 'close_task' and p_portal = 'admin' and p_name = 'task_complete' then 'admin_do'
    when p_tool = 'close_task' and p_portal = 'va' and p_name = 'task_done' then 'va_do'
    else app.assistant_action_door_pre0810$b$);
-- the function a VA works in travels with these too, as their screens send it
select pg_temp.patch_fn('app.assistant_propose_pre0133(uuid, jsonb)'::regprocedure, $a$p ->> 'name' = 'task_create'$a$,
  $b$p ->> 'name' in ('task_create', 'assistant_return', 'renter_note_add', 'assistant_reply')$b$);

-- ================================================================ 2. a reply to a renter
-- A reply is sent by the server (a text through the phone line, the portal and its email through Messages), so the card's step
-- checks it and hands it over; assistant_reply_failed records one that did not go. Confirmed once, it is never sent twice.
create function app.assistant_reply(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_key text := 'r:' || coalesce(p ->> 'renter_id', '');
  v_body text := btrim(coalesce(p ->> 'body', ''));
  v_by text := p ->> 'by';
  v_problem text := app.staff_message_problem(v_body);
begin
  if v_problem is not null then raise exception '%', v_problem using errcode = '23514'; end if;
  if not (app.user_is_admin(p_user) or app.user_is_staff(p_user)) or not app.msg_can(p_user, v_key) then raise exception 'This conversation is not yours to open' using errcode = '42501'; end if;
  -- nobody sends an email address or a phone number to a customer (REQ-613)
  if v_body ~* '[^\s@]+@[^\s@]+\.[a-z]'
     or regexp_replace(v_body, '\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}', '|', 'g') ~ '(\d[\s()./\u2010-\u2015-]*){10,}' then raise exception 'A message to a renter never holds an email address or a phone number' using errcode = '23514'; end if;
  if v_by not in ('sms', 'portal') or v_by is null then raise exception 'Choose a text or the portal' using errcode = '22023'; end if;
  if v_by = 'sms' and exists (select 1 from renters r where 'r:' || r.id = v_key and r.sms_opt_out_at is not null) then raise exception 'This renter stopped our texts: reply in the portal' using errcode = '23514'; end if;
  return jsonb_build_object('send', jsonb_build_object('key', v_key, 'body', v_body, 'by', v_by, 'booking', p ->> 'booking'));
end $$;

create function app.assistant_reply_failed(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update assistant_actions set status = 'failed', error = left(coalesce(p ->> 'error', 'Not sent'), 500)
   where id = nullif(p ->> 'id', '')::uuid and user_id = p_user and name = 'assistant_reply' and status = 'done';
  return jsonb_build_object('ok', found);
end $$;
-- A new return, exactly as the card showed it: Edit the booking's own function saves it, and it is undone when the booking or its price is
-- no longer what the card said (somebody changed it in the 30 minutes a card lives).
create function app.assistant_return(p_user uuid, p_aal text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  r jsonb;
begin
  select * into b from bookings where booking_number = p ->> 'booking' for update;
  if b.id is null or b.status not in ('confirmed', 'on_rent') then raise exception 'Only a confirmed booking or one on trip gets a new return here: open the booking' using errcode = '23514'; end if;
  if (p #>> '{changes,return_at}') is null or (select count(*) from jsonb_object_keys(p -> 'changes')) <> 1 then raise exception 'Give the new return only' using errcode = '22023'; end if;
  if b.return_at is distinct from (p ->> 'was')::timestamptz then raise exception 'The return was changed since this card was made. Ask again' using errcode = '40001'; end if;
  r := app.door(p_user, p_aal, 'ops_do', 'booking_staff_edit', jsonb_strip_nulls(jsonb_build_object('booking', b.booking_number, 'changes', p -> 'changes', 'reason', p -> 'reason',
         'tell_renter', coalesce((p ->> 'tell_renter')::boolean, false), '_va', nullif(current_setting('app.va_active', true), ''))));
  if (r ->> 'total_cents')::bigint is distinct from (p ->> 'total_cents')::bigint then raise exception 'The price changed since this card was made. Ask again' using errcode = '40001'; end if;
  return r;
end $$;
revoke all on function app.assistant_return(uuid, text, jsonb), app.assistant_reply(uuid, jsonb), app.assistant_reply_failed(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.assistant_return(uuid, text, jsonb), app.assistant_reply(uuid, jsonb), app.assistant_reply_failed(uuid, jsonb) to service_role;

-- ================================================================ 3. what the cards need to know
select pg_temp.patch_fn('app.assistant_look(uuid, jsonb)'::regprocedure, $a$'phone', case when v_full then r.mobile end,$a$,
  $b$'renter_id', case when v_full then b.renter_id end, 'phone', case when v_full then r.mobile end,$b$);
select pg_temp.patch_fn('app.assistant_look(uuid, jsonb)'::regprocedure, $a$  elsif v_kind = 'colours' then$a$,
$b$  elsif v_kind = 'tasks' then
    -- the open tasks this person may close (app.complete_task): their queue's, or their own
    if v_portal = 'field' then raise exception 'Field staff work from their jobs' using errcode = '42501'; end if;
    return (select jsonb_build_object('count', count(*), 'rows', coalesce(jsonb_agg(x.j order by x.due_at nulls last, x.id) filter (where x.nr <= 20), '[]'::jsonb)) from (
      select t.id, t.due_at, row_number() over (order by t.due_at nulls last, t.id) as nr,
             jsonb_build_object('id', t.id, 'title', t.title, 'queue', t.queue, 'due_at', t.due_at, 'priority', t.priority, 'mine', coalesce(t.assigned_to = p_user, false),
               'booking_number', (select bk.booking_number from bookings bk where bk.id = t.booking_id)) as j
        from tasks t
       where t.status not in ('done', 'cancelled') and (v_admin or t.queue = v_fn or t.assigned_to = p_user)
         and not exists (select 1 from regexp_split_to_table(lower(q), '\s+') w1 where w1 <> ''
               and position(w1 in lower(concat_ws(' ', t.title, t.detail, (select bk.booking_number from bookings bk where bk.id = t.booking_id)))) = 0)) x);

  elsif v_kind = 'reply_to' then
    -- how a reply to this renter goes: the way they last wrote, a text only when they have a thread and take our texts
    if not app.msg_can(p_user, 'r:' || q) then raise exception 'This conversation is not yours to open' using errcode = '42501'; end if;
    return (select jsonb_build_object('name', r.legal_name, 'texts', r.sms_opt_out_at is null and exists (select 1 from phone_activity a where a.renter_id = r.id and a.thread_id is not null),
        'last', (select jsonb_build_object('channel', i.channel, 'at', i.at) from app.msg_items('r:' || q, 50) i where i.dir = 'in' order by i.at desc limit 1),
        'email_held', coalesce((select bk.do_not_email from bookings bk where bk.renter_id = r.id
           order by (bk.booking_number = coalesce(p ->> 'booking', '')) desc, (bk.status::text in ('on_rent', 'confirmed', 'pending_payment', 'offered', 'requested')) desc, bk.pickup_at desc limit 1), false))
        from renters r where r.id::text = q);

  elsif v_kind = 'task_problem' then
    return jsonb_build_object('problem', (select app.task_completion_problem(t.id) from tasks t where t.id::text = q and (v_admin or t.queue = v_fn or t.assigned_to = p_user)));

  elsif v_kind = 'colours' then$b$);

-- ================================================================ 4. the door, in place (7050)
-- A card's steps are answered at the top of the door. They stood under about 390 nested door functions, and Confirm runs the action
-- through the door again: twice that depth is past the server's stack limit (2 MB), so Confirm failed with "stack depth limit
-- exceeded" for every action but the shallow ones (publish a car, set rates, send a payment link, confirm a toll).
select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' ||
$b$  if p_call = 'ops_do' and p_name in ('assistant_propose', 'assistant_confirm', 'assistant_cancel', 'assistant_return', 'assistant_reply', 'assistant_reply_failed') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    -- as door_pre1154, which this answers before
    if app.staff_is_member(p_user) and not app.staff_fully_onboarded(p_user) then raise exception 'Finish your onboarding first' using errcode = '42501'; end if;
    p := coalesce(p, '{}'::jsonb) - '_va';
    return case p_name when 'assistant_propose' then app.assistant_propose(p_user, p) when 'assistant_confirm' then app.assistant_confirm(p_user, p_aal, p)
      when 'assistant_cancel' then app.assistant_cancel(p_user, p) when 'assistant_return' then app.assistant_return(p_user, p_aal, p)
      when 'assistant_reply' then app.assistant_reply(p_user, p) else app.assistant_reply_failed(p_user, p) end;
  end if;
$b$);
