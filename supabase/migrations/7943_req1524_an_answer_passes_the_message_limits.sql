-- 7943 (REQ-1524, Jan 1 2027; the owner, Dec 29 and 30: agents answer every customer, and the customer is told before they set off): the
-- pauses between messages (REQ-1459) refused two messages that had to go. The renter whose car was late got no text, because a portal
-- message and an older text counted as "twice today", and the renter who still had it got no answer, because staff had called them.
--   1. A person gave an agent this customer as its task (Agent desk), or finished the agent's To do with the answer: one message to that
--      customer passes "one text at a time" and "once in 24 hours". One for each task. What it says is checked as always.
--      When the task gives the exact words, only those go out, and a time in them counts as known: the person knows it (Jan 1: an agent was
--      given the new delivery time three times and wrote each time that there was none, because the booking still had the old one).
--   2. A car that the next renter waits for today: a newer question of either renter opens the conversation again 5 minutes after a person
--      wrote or called, not 30.
-- The stop list, the pause of the phone provider, "a person has them" and the limit of three texts a day for a car that is not back stay.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7943: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- p_keys: the customer's addresses, as app.convo_person gives them ('t:+1416...', 'e:...'). p_by: the agent, null: any. true: the item the
-- agent works on came from a person, names this customer, and no agent wrote to them since the person gave it. A task that one agent
-- passes on to another is not a person's: its text is partly the agent's own. A run that starts again after a crash is the same task.
create function app.agent_person_item(p_keys text[], p_by uuid default null) returns setof agent_escalations
language sql stable security definer set search_path = public, app, pg_temp as $$
  select e.* from agent_escalations e
     where e.status = 'running' and e.claimed_by is not null and (p_by is null or e.claimed_by = p_by) and e.claimed_at > now() - interval '1 hour'
       and e.title not like 'Passed on: %'
       and case when e.source = 'inbox' then e.title like 'The help is in: %' and app.convo_person(split_part(e.source_ref, '@', 1)) && p_keys
                when e.source = 'staff' then exists (
                  select 1 from renters r
                   where ('t:' || app.person_phone(r.mobile) = any (p_keys) or 'e:' || app.person_email(r.email) = any (p_keys))
                     and exists (select 1 from bookings b where b.renter_id = r.id and concat_ws(' ', e.title, e.detail) ~* ('\m' || b.booking_number || '\M')))
                else false end
       and not exists (select 1 from phone_outbox o where exists (select 1 from agent_roles a where a.user_id = o.sent_by) and o.created_at >= e.created_at and o.status <> 'skipped' and 't:' || o.to_number = any (p_keys))
       and not exists (select 1 from messages m join renters r on r.id = m.renter_id
                        where exists (select 1 from agent_roles a where a.user_id = m.sent_by) and m.direction = 'outbound' and m.occurred_at >= e.created_at
                          and ('t:' || app.person_phone(r.mobile) = any (p_keys) or 'e:' || app.person_email(r.email) = any (p_keys)))
$$;
revoke all on function app.agent_person_item(text[], uuid) from public, anon, authenticated;
grant execute on function app.agent_person_item(text[], uuid) to service_role;

create function app.agent_person_asked(p_keys text[], p_by uuid default null) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$ select exists (select 1 from app.agent_person_item(p_keys, p_by)) $$;
revoke all on function app.agent_person_asked(text[], uuid) from public, anon, authenticated;
grant execute on function app.agent_person_asked(text[], uuid) to service_role;

-- What the person wrote in that task, for the exact words in it. Only a task typed by a person: in "The help is in" a part is the agent's own.
-- Only for the customer whose booking the task names first, so that words for one never go to another it also names. A long task is kept
-- whole in the detail, and its title is the first part of it again.
create function app.agent_person_words(p_keys text[], p_by uuid default null) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select left(string_agg(x.said, E'\n'), 8000)
    from (select case when left(e.detail, 50) = left(e.title, 50) then e.detail else concat_ws(E'\n', e.title, e.detail) end as said
            from app.agent_person_item(p_keys, p_by) e where e.source = 'staff') x
   where exists (select 1 from bookings b join renters r on r.id = b.renter_id
                  where b.booking_number = upper((regexp_match(x.said, '\m[A-Za-z]{2}-\d+\M'))[1])
                    and ('t:' || app.person_phone(r.mobile) = any (p_keys) or 'e:' || app.person_email(r.email) = any (p_keys))) $$;
revoke all on function app.agent_person_words(text[], uuid) from public, anon, authenticated;
grant execute on function app.agent_person_words(text[], uuid) to service_role;

-- 1. the message check of the connector, the agent's own check (message_thread) and the door of the texts
select pg_temp.patch_fn('public.server_message_facts(jsonb)'::regprocedure,
  $o$    'by', case when v_key is not null$o$, $n$    'person_asked', app.agent_person_asked(k), 'person_words', app.agent_person_words(k),   -- 7943
    'by', case when v_key is not null$n$);
select pg_temp.patch_fn('app.api_msg_thread(uuid,jsonb)'::regprocedure, $o$    return t;$o$,
  $n$    return t || jsonb_build_object('person_asked', app.agent_person_asked(app.convo_person(t ->> 'convo'), p_by),
      'person_words', app.agent_person_words(app.convo_person(t ->> 'convo'), p_by));   -- 7943$n$);
select pg_temp.patch_fn('app.api_text_send(uuid,jsonb)'::regprocedure,
  $o$and not app.chase_text_ok(p_by, v_number)   -- 7906$o$,
  $n$and not app.chase_text_ok(p_by, v_number)   -- 7906
       and not app.agent_person_asked(array['t:' || v_number], p_by)   -- 7943$n$);

-- 2. the renter with the late car, and the one who waits for it. The monitor (app.agent_over_person) asks about a past moment, when the car
-- may have been late and is back now: it takes the 5 minutes, so that a text that was right raises no alert later
create function app.car_waits_now(p_number text, p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from bookings b join renters r on r.id = b.renter_id
                  where app.phone_e164(r.mobile) = p_number and b.status in ('on_rent', 'confirmed') and b.checked_in_at is null
                    and (app.car_still_out(b.id, p_now) is not null or app.next_renter_of(b.id, p_now) is not null))
$$;
revoke all on function app.car_waits_now(text, timestamptz) from public, anon, authenticated;
grant execute on function app.car_waits_now(text, timestamptz) to service_role;
select pg_temp.patch_fn('app.person_has_them(text,timestamptz)'::regprocedure,
  $o$a.started_at <= p_now - interval '30 minutes'$o$,
  $n$a.started_at <= p_now - case when p_now < now() or app.car_waits_now(p_number, p_now) then interval '5 minutes' else interval '30 minutes' end   -- 7943
             $n$);
