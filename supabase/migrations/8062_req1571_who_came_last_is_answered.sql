-- 8062 (REQ-1571; the owner, Jan 2 2027: "the agents aren't responding to this guy either ... there's many missed calls that aren't getting
-- responded to, and there's many messages that just are not getting responded to"). A person of ours held an agent off for two hours, and a
-- customer's newer message opened it only after 30 minutes. Danial Nguse answered our question at 2:04 pm and no agent could write.
-- Now: whoever contacted us last can be answered after 2 minutes (a text that asks something, or a call we missed). "Ok" and "thanks" ask
-- nothing. Unchanged: STOP, unsubscribes, only-a-person-writes, quiet hours, follow-up limits, and what staff said is never overruled.
-- Undo: create or replace the two functions as 7947 left them.
create or replace function app.person_has_them(p_number text, p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select k.at is not null and not app.person_task_after(array['t:' || p_number], null, p_now)   -- 7947
     and not exists (
           select 1 from phone_activity a join phone_threads t on t.id = a.thread_id
            where t.number = p_number and a.direction = 'in' and a.started_at > k.at and a.started_at <= p_now - interval '2 minutes'
              and (a.kind = 'call' and a.missed
                   or a.kind = 'text' and not app.msg_closer(a.body) and coalesce(a.body, '') !~* '^\W*((ok|okay|k|yes|sure|thanks|thank you|no problem|np|great|perfect|cool|got it|sounds good)\M\W*)+$'))
    from (select app.person_touch(p_number, p_now) as at offset 0) k   -- offset 0: looked up once
$$;

create or replace function app.person_rest(p_convo text, p_at timestamptz) returns interval
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(p_at + interval '3 minutes' - now(), interval '1 minute')
   where p_at + interval '3 minutes' > now() and exists (select 1 from unnest(app.convo_person(coalesce(p_convo, ''))) k(v) where k.v like 't:%' and app.person_has_them(substr(k.v, 3)))
$$;
