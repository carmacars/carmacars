-- 8061 (REQ-1570; the owner, Jan 2 2027: "when I click hand over to Layla, it doesn't like have her automatically start talking" and "the agents
-- that we got rid of are still listed there"). Three causes, read on the live site on Jan 2:
-- 1. Handing a conversation over only wrote a row and an alert. An agent reads neither, so nothing happened.
-- 2. The two agents of 8023 lost their keys but kept an active staff account, so every list of colleagues still offered them.
-- 3. The log said "sales the hourly limit holds its other work": follow-ups waited (11 customers and 5 visits more than a day late) while the
--    day had used under half of its money. The daily cap stays the limit on spend.
-- 4. A task that names a renter by phone and no booking did not count as "a person asks", so an agent was refused the message.
-- 5. The car and job questions, which are the field person's, popped up for every Admin too. Admins now see one when it is passed up.
-- 6. Our stored answer invited a visit before a booking.
-- Undo: drop the trigger handed_to_an_agent; app.agent_roles.max_per_hour back in Admin; restore an account in Admin > Team.

create function app.tg_handed_to_an_agent() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r agent_roles;
begin
  select * into r from agent_roles where user_id = new.user_id and enabled and gone_to is null;
  if r.role is null or app.is_agent_user(new.assigned_by) then return null; end if;
  -- "The help is in": a person asks for this answer, so the limits on agent messages let it pass (app.agent_person_item)
  perform app.agent_enqueue(r.role, 'inbox', new.convo || '@hand-' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'The help is in: this conversation was handed to you',
    format(E'%s handed you the conversation %s just now and expects you to write in it at once.\nRead it, then send the next message yourself: answer what is open, or move them to the next step (dates, car, price from the records, link). Finish as done with "customer":"no_answer_needed" only when they said stop or nothing at all is open.%s',
      app.staff_display_name(new.assigned_by), new.convo, coalesce(E'\nTheir note: ' || new.note, '')),
    new.assigned_by, 1);
  return null;
exception when others then
  raise warning 'hand-over to an agent not queued: %', sqlerrm;   -- the hand-over itself stands
  return null;
end $$;
revoke all on function app.tg_handed_to_an_agent() from public, anon, authenticated;
grant execute on function app.tg_handed_to_an_agent() to service_role;
create trigger handed_to_an_agent after insert or update of assigned_at on public.msg_assignments
  for each row execute function app.tg_handed_to_an_agent();

-- an agent that is gone is not a colleague: its account is ended, its name stays on what it did
create function app.agent_gone_accounts_end() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_users uuid[] := array(select user_id from agent_roles where gone_to is not null and user_id is not null);
begin
  delete from msg_assignments where user_id = any (v_users);
  update staff_profiles set is_active = false, ended_on = coalesce(ended_on, app.today()) where user_id = any (v_users);
  update users set status = 'suspended' where id = any (v_users) and status = 'active';
  return cardinality(v_users);
end $$;
revoke all on function app.agent_gone_accounts_end() from public, anon, authenticated;
grant execute on function app.agent_gone_accounts_end() to service_role;
select app.agent_gone_accounts_end();

update agent_roles set max_per_hour = greatest(max_per_hour, 60), updated_at = now() where role in ('cs', 'sales');

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_sig);
begin
  if position(p_old in v) = 0 then raise exception '8061: % has no "%"', p_sig, p_old; end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.agent_person_item(text[],uuid)'::regprocedure,
  $o$and exists (select 1 from bookings b where b.renter_id = r.id and concat_ws(' ', e.title, e.detail) ~* ('\m' || b.booking_number || '\M')))$o$,
  $n$and (exists (select 1 from bookings b where b.renter_id = r.id and concat_ws(' ', e.title, e.detail) ~* ('\m' || b.booking_number || '\M'))
                          or exists (select 1 from regexp_matches(right(regexp_replace(r.mobile, '\D', '', 'g'), 10), '^(\d{3})(\d{3})(\d{4})$') d
                                      where concat_ws(' ', e.title, e.detail) ~ ('(^|\D)(\+?1[ .-]?)?\(?' || d[1] || '\)?[ .-]?' || d[2] || '[ .-]?' || d[3] || '(\D|$)'))))$n$);

select pg_temp.patch_fn('app.ask_list(uuid)'::regprocedure,
  $o$where a.status = 'open' or a.answered_at > now() - interval '15 minutes') x$o$,
  $n$where (a.audience = 'admin' or a.field_user = p_user or a.passed_up_at is not null)
             and (a.status = 'open' or a.answered_at > now() - interval '15 minutes')) x$n$);

update agent_knowledge set answer = 'Book first: no car is held until you book and pay. Then come by, and you can see it.'
 where source_key = 'seed:walk-in' and answer like 'Yes, come by%';
