-- 7947 (REQ-1524): a task that a person gives an agent after a staff text or call is the newest word of a person, so the agent may write.
-- Why: on Jan 1 2027 staff called a renter with a late car, and minutes later a person told the agent to text that renter. The two-hour guard of
-- 7912 refused the text, because it only saw the call.
--   app.person_task_after: the agent works, at that moment, on a task a person typed about this customer after the last staff text or call.
--   Read by app.person_has_them, so the door of the texts and every monitor take it alike, and told to the agents' relay (api_msg_thread).
-- Undo: patch the two lines marked 7947 back and drop app.person_task_after.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7947: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- p_keys: the customer's addresses, as app.convo_person gives them. p_by: the agent, null: any. A task passed on by an agent is not a person's (7943).
create function app.person_task_after(p_keys text[], p_by uuid default null, p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1 from agent_escalations e
      join bookings b on concat_ws(' ', e.title, e.detail) ~* ('\m' || b.booking_number || '\M')
      join renters r on r.id = b.renter_id
     where e.source = 'staff' and e.title not like 'Passed on: %' and e.claimed_by is not null and (p_by is null or e.claimed_by = p_by)
       and e.claimed_at > p_now - interval '1 hour' and e.claimed_at <= p_now and coalesce(e.finished_at, p_now) >= p_now
       and ('t:' || app.person_phone(r.mobile) = any (p_keys) or 'e:' || app.person_email(r.email) = any (p_keys))
       and e.created_at > coalesce(app.person_touch(app.phone_e164(r.mobile), p_now), '-infinity'))
$$;
revoke all on function app.person_task_after(text[], uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.person_task_after(text[], uuid, timestamptz) to service_role;

select pg_temp.patch_fn('app.person_has_them(text,timestamptz)'::regprocedure,
  $o$  select k.at is not null and not exists ($o$,
  $n$  select k.at is not null and not app.person_task_after(array['t:' || p_number], null, p_now)   -- 7947
     and not exists ($n$);
select pg_temp.patch_fn('app.api_msg_thread(uuid,jsonb)'::regprocedure,
  $o$    return t || jsonb_build_object('person_asked', $o$,
  $n$    return t || jsonb_build_object('person_task_after', app.person_task_after(app.convo_person(t ->> 'convo'), p_by),   -- 7947
      'person_asked', $n$);
