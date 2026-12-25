-- 7574 (REQ-1357, REQ-1358): a call that was picked up while nobody on our side said a word is a missed call too. Dec 24, CC-10993 on the day
-- of the pickup: "Hello? Hello?", twice, seconds long, and nobody called back. Quo reports it answered; its transcript has the caller only.
set local check_function_bodies = off;

-- short (thirty seconds), with a transcript whose every line is the caller's. 'call' lines do not say who spoke: not silent.
create function app.call_nobody_spoke(a phone_activity) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(a.kind = 'call' and a.direction = 'in' and a.answered_at is not null and coalesce(a.duration_seconds, 0) <= 30
    and case when jsonb_typeof(a.transcript) = 'array' then jsonb_array_length(a.transcript) > 0
      and not exists (select 1 from jsonb_array_elements(a.transcript) e where e ->> 'who' is distinct from 'them') end, false)
$$;

create or replace function app.missed_call_person_since(p_thread uuid, p_from timestamptz) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from phone_activity x where x.thread_id = p_thread and x.started_at > p_from
    and ((x.kind = 'call' and ((x.answered_at is not null and not app.call_nobody_spoke(x)) or x.direction = 'out'))
         or (x.kind = 'text' and x.direction = 'out' and (x.sent_by is not null or (x.quo_user_id is not null and x.outbox_id is null and coalesce(x.body, '') !~* '^\s*sorry,? we missed your call'))))
    and not exists (select 1 from phone_outbox o where x.kind = 'text' and o.thread_id = x.thread_id and o.kind = 'auto_reply' and o.body = x.body))
$$;

create function app.silent_call_queue() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.started_at > now() - interval '2 hours' and app.call_nobody_spoke(new) then
    insert into missed_call_replies (activity_id, thread_id, due_at) values (new.id, new.thread_id, now()) on conflict (activity_id) do nothing;
  end if;
  return null;
exception when others then
  raise warning 'silent call reply not queued for %: %', new.id, sqlerrm;
  return null;
end $$;
create trigger silent_call_queue after insert or update of transcript on phone_activity for each row when (new.kind = 'call' and new.transcript is not null)
  execute function app.silent_call_queue();

-- it counts as a try: three in two hours reach a person at once
do $do$
declare
  v_old constant text := 'x.missed and x.answered_at is null and x.started_at > now() - interval ''2 hours''';
  v_def text := pg_get_functiondef('app.server_missed_call_due(integer)'::regprocedure);
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then raise exception '7574: server_missed_call_due does not read as 7573 left it'; end if;
  execute replace(v_def, v_old, '((x.missed and x.answered_at is null) or app.call_nobody_spoke(x)) and x.started_at > now() - interval ''2 hours''');
end $do$;

revoke all on function app.call_nobody_spoke(phone_activity), app.silent_call_queue() from public, anon, authenticated;
grant execute on function app.call_nobody_spoke(phone_activity), app.silent_call_queue() to service_role;
