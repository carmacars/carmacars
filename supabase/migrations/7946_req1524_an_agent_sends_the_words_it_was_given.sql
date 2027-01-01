-- 7946 (REQ-1524): an agent sends the exact words a person gave it, and no others.
-- Why: on Jan 1 2027 an agent got the exact text for a renter four times and wrote its own instead, each time without the new time, because the
-- booking still had the old one.
--   1. app.agent_person_item: the task of 7943 itself (app.agent_person_asked only said that there is one).
--   2. app.agent_person_words: what the person wrote in that task. The site and the agents' relay read the exact words in it
--      (givenWords in plain-words.mjs): only those go out, and a time in them counts as known, because the person knows it.
-- Undo: patch the two lines marked 7946 back to 7943, drop app.agent_person_words, and put back app.agent_person_asked of 7943.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7946: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- p_keys and p_by, and which tasks count: as in 7943.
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

create or replace function app.agent_person_asked(p_keys text[], p_by uuid default null) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$ select exists (select 1 from app.agent_person_item(p_keys, p_by)) $$;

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

select pg_temp.patch_fn('public.server_message_facts(jsonb)'::regprocedure,
  $o$    'person_asked', app.agent_person_asked(k),   -- 7943$o$,
  $n$    'person_asked', app.agent_person_asked(k), 'person_words', app.agent_person_words(k),   -- 7943, 7946$n$);
select pg_temp.patch_fn('app.api_msg_thread(uuid,jsonb)'::regprocedure,
  $o$jsonb_build_object('person_asked', app.agent_person_asked(app.convo_person(t ->> 'convo'), p_by));   -- 7943$o$,
  $n$jsonb_build_object('person_asked', app.agent_person_asked(app.convo_person(t ->> 'convo'), p_by),
      'person_words', app.agent_person_words(app.convo_person(t ->> 'convo'), p_by));   -- 7943, 7946$n$);
