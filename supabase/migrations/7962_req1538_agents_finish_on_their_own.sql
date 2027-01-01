-- REQ-1538 (the owner, Jan 1 2027: "There are way too many agent needs a person notifications. This is just ridiculous. The whole goal
-- of the agent should be to accomplish everything from A to Z on its own and get customers to book.").
--   1. A run stopped by a send limit waits for the limit to pass and tries again, twice. Nobody is alerted; the third time they are.
--   2. One alert for one booking, whichever agent raised it.
--   3. What is at the car goes to the field person. What only we can fix (a missing tool, records that differ) goes to Tech.
--   4. Brakes, steering, smoke, airbag, wheel, an accident and money out still reach a person at once.
--   5. The day's number of alerts is counted against a target of 5 and raises a Tech To do when it is over.
-- Everything here wraps the live functions, so later patches to them stay.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7962: % is not where it was: %', p_sig, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- a waiting item is not taken before its time
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure,
  $q$where role = r.role and status = 'queued' and (v_n$q$,
  $q$where role = r.role and status = 'queued' and coalesce(not_before, '-infinity') <= now() and (v_n$q$);

-- what a person must hear about at once
create function app.agent_safety_words(p_text text) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  -- all-wheel drive and a safety certificate are not a fault
  select regexp_replace(coalesce(p_text, ''), '(all|four|front|rear|[24])[ -]?wheel([ -]?drive)?|safety (certificate|certification|inspection|standard)', '', 'gi')
      ~* '\m(brakes?|braking|steering|smoke|smoking|airbags?|wheels?|accidents?|collisions?|crash(es|ed)?|injur[a-z]*|unsafe|safety|fire|overheat[a-z]*|breakdown|broke down|(will not|won''t|wont|does not|doesn''t) start|(flat|blown) t[iy]re)\M'
$$;
create function app.agent_money_out(p_block text, p_text text) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(p_block = 'money_out', false)
      or coalesce(p_text, '') ~* '(\mrefund|money back|\mpay ?outs?\M|\mchargeback|\mreimburs|\movercharg|\m(release|return)(s|d|ed|ing)?\M[^.;,]{0,30}\mdeposit|\mdeposit[^.;,]{0,30}(released|returned|\mback\M)|send[a-z]*[^.;,]{0,40}\mdeposit[^.;,]{0,15}\mback\M)'
$$;
-- what is a person's to decide: never held back by a limit
create function app.agent_never_waits(p_block text, p_text text) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select app.agent_safety_words(p_text) or app.agent_money_out(p_block, p_text)
      or coalesce(p_block in ('money_off', 'owner_account', 'licence', 'damage', 'upset'), false)
      or coalesce(p_text, '') ~* '(\mwaiv|\mdiscount|\mlawyer|\mpolice|\mdamage|\mdispute|\mangry|\mlegal\M|\mtow)'
$$;
-- the send limit a summary names, and how long until it has passed; null when it names none
create function app.agent_send_limit(p_text text) returns interval
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select case
    when p_text ~* '(wrote to them or spoke with them|just wrote or spoke|(person|staff)[^.]{0,80}(wrote|spoke|texted|called|replied)[^.]{0,120}(send|text|message|reply|write)|two.?hour (rule|guard|limit|window)|within (2|two) hours)' then interval '130 minutes'
    when p_text ~* '(last 24 hours|24.?hour (limit|rule)|twice (today|a day)|two (texts|messages) a day|one text (a|per|in) (day|24)|daily (text|message) limit)' then interval '12 hours'
    when p_text ~* '((send|text|message|sms)[a-z]*[^.]{0,30}\mlimit|\d+ minutes ago[^.]{0,80}send nothing|within the hour|hourly (limit|cap))' then interval '65 minutes'
  end
$$;

-- the booking an item is about: a number in its words, its To do's booking, or the renter's next one
create function app.agent_item_booking(p_source text, p_ref text, p_text text) returns uuid
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v uuid; v_ref text := split_part(coalesce(p_ref, ''), '@', 1);
begin
  select b.id into v from bookings b where b.booking_number = upper(substring(p_text from '(?i)\m(CC-[0-9]{3,7})\M'));
  if v is null and p_source = 'todo' and v_ref ~* '^[0-9a-f-]{36}$' then
    select t.booking_id into v from tasks t where t.id = v_ref::uuid;
  end if;
  if v is null and v_ref ~* '^r:[0-9a-f-]{36}$' then
    select b.id into v from bookings b where b.renter_id = substr(v_ref, 3)::uuid and b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent')
     order by b.pickup_at limit 1;
  end if;
  return v;
end $$;

-- whether two items are about the same person, so that answering one answers the other
create function app.agent_same_customer(p_a text, p_b text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when lower(split_part(coalesce(p_a, ''), '@', 1)) ~ '^[rolpce]:[0-9a-f-]{36}$' and lower(split_part(coalesce(p_b, ''), '@', 1)) ~ '^[rolpce]:[0-9a-f-]{36}$'
    then lower(split_part(p_a, '@', 1)) = lower(split_part(p_b, '@', 1))
      or app.same_person(app.convo_person(lower(split_part(p_a, '@', 1))), app.convo_person(lower(split_part(p_b, '@', 1))))
    else true end
$$;

-- one alert for one booking, whichever agent raised the first
alter function app.agent_note_handback(uuid, text) rename to agent_note_handback_pre7962;
-- 7953 notes every item of a booking on its first alert: not brakes, a refund or what else is a person's to decide, those get their own
select pg_temp.patch_fn('app.agent_note_handback_pre7962(uuid,text)'::regprocedure, $q$or substring(x.title from '\mCC-\d+\M') = substring(e.title from '\mCC-\d+\M'))   -- 7953$q$,
  $q$or not app.agent_never_waits(e.block, p_note) and substring(x.title from '\mCC-\d+\M') = substring(e.title from '\mCC-\d+\M'))   -- 7953, 7962$q$);
create function app.agent_note_handback(p_esc uuid, p_note text) returns uuid
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare e agent_escalations; v_id uuid := app.agent_note_handback_pre7962(p_esc, p_note); v_booking uuid; v_label text;
begin
  if v_id is not null then return v_id; end if;
  select * into e from agent_escalations where id = p_esc;
  -- what is a person's to decide gets its own alert, so that somebody is told
  if e.id is null or app.agent_never_waits(e.block, p_note) then return null; end if;
  v_booking := app.agent_item_booking(e.source, e.source_ref, concat_ws(' ', e.title, e.detail, p_note));
  if v_booking is null then return null; end if;
  select t.id into v_id from tasks t join agent_escalations x on x.id = t.related_id
   where t.task_type in ('agent_handback', 'agent_failed') and t.related_table = 'agent_escalations'
     and t.status in ('open', 'in_progress', 'waiting') and x.id <> e.id and t.queue <> 'tech' and t.title not like 'At the car: %'
     and app.agent_same_customer(e.source_ref, x.source_ref)
     and app.agent_item_booking(x.source, x.source_ref, concat_ws(' ', x.title, x.detail)) = v_booking
   order by t.created_at desc limit 1;
  if v_id is null then return null; end if;
  select label into v_label from agent_roles where role = e.role;
  update tasks set detail = left(format('%s (%s agent, %s): %s', e.number, v_label,
                                   to_char(now() at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI a.m.'), p_note)
                                 || coalesce(E'\n\n' || detail, ''), 6000), updated_at = now()
   where id = v_id;
  return v_id;
end $$;

-- a waiting item is taken at once when the customer writes again
create function app.agent_wrote_since(p_ref text, p_since timestamptz) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when lower(split_part(coalesce(p_ref, ''), '@', 1)) ~ '^[rolpce]:[0-9a-f-]{36}$'
    then exists (select 1 from app.msg_items_raw(lower(split_part(p_ref, '@', 1)), 30) i where i.dir = 'in' and i.at > p_since) else false end
$$;
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure,
  $q$coalesce(not_before, '-infinity') <= now() and (v_n$q$,
  $q$case when coalesce(not_before, '-infinity') <= now() then true else app.agent_wrote_since(source_ref, claimed_at) end and (v_n$q$);
-- what a waiting run did stays on the item
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure,
  $q$outcome = v_out, actions = v_actions, task_id = v_task where id = e.id;$q$,
  $q$outcome = v_out, actions = actions || v_actions, task_id = v_task where id = e.id;$q$);

-- the finish step: wait out a limit, tell a person at once about safety and money, send the rest where it is done
alter function app.agent_op(text, text, jsonb, text) rename to agent_op_pre7962;
create function app.agent_op(p_hash text, p_op text, p_args jsonb, p_client text) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  e agent_escalations; v_user uuid; v_all text; v_actions jsonb; v_text text; v_block text; v_wait interval; v_booking uuid; v_task uuid; v_field uuid; chk jsonb; r jsonb;
begin
  if p_op = 'finish' and jsonb_typeof(p_args) = 'object' and p_args ->> 'result' in ('hand_back', 'failed') and (p_args ->> 'id') ~* '^[0-9a-f-]{36}$' then
    select k.user_id into v_user from api_keys k join agent_roles a on a.user_id = k.user_id and a.enabled
     where k.key_hash = p_hash and k.revoked_at is null;
    select * into e from agent_escalations where id = (p_args ->> 'id')::uuid and claimed_by = v_user and status = 'running' for update;
  end if;
  if e.id is null then return app.agent_op_pre7962(p_hash, p_op, p_args, p_client); end if;

  v_text := coalesce(p_args ->> 'summary', '');
  v_block := nullif(p_args ->> 'block', '');
  v_all := concat_ws(' ', e.title, e.detail, v_text);
  if app.agent_safety_words(v_text) or app.agent_money_out(v_block, v_text) then
    update agent_escalations set priority = 1 where id = e.id;   -- the WhatsApp to the owners goes now, not at 8 pm
    p_args := p_args - 'to';   -- and it is not passed to another agent, where nobody would be told
  elsif p_args ->> 'result' = 'hand_back' and e.waits < 2 and e.source not in ('routine', 'etransfer', 'undo')
        and not app.agent_never_waits(v_block, v_text) and not app.agent_safety_words(v_all) then
    v_wait := app.agent_send_limit(v_text);
    if v_wait is not null then
      v_booking := app.agent_item_booking(e.source, e.source_ref, concat_ws(' ', e.title, e.detail, v_text));
      -- a customer who would lose the car or the booking first is not made to wait, nor one whose time has already passed
      if v_booking is null or not exists (select 1 from bookings b where b.id = v_booking
            and ((b.status = 'on_rent' and b.return_at <= now() + v_wait + interval '1 hour')
              or (b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed') and b.pickup_at <= now() + v_wait + interval '1 hour'))) then
        chk := app.api_key_check(p_hash, 'admin:write', 'agent_finish', p_args - 'summary', p_client);
        if not (chk ->> 'ok')::boolean then return chk; end if;
        select coalesce(jsonb_agg(jsonb_build_object('at', c.created_at, 'tool', c.tool, 'target', c.target, 'ok', c.ok, 'error', c.error, 'before', c.before, 'after', c.after, 'args', c.args) order by c.created_at), '[]'::jsonb)
          into v_actions from (select * from api_calls where user_id = v_user and created_at >= e.claimed_at and tool not like 'agent\_%' and tool <> 'whoami' order by created_at limit 150) c;
        update agent_escalations set actions = actions || v_actions, status = 'queued', claimed_by = null, attempts = 0, waits = waits + 1, not_before = now() + v_wait, outcome = left(v_text, 4000),
               detail = left(format(E'%s\nTried %s and a send limit stopped it: %s\nIf the customer is still owed this, send it now. If not, finish as done.',
                                    left(coalesce(detail, ''), 3200), to_char(now() at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI a.m.'), left(v_text, 500)), 4000)
         where id = e.id;
        return jsonb_build_object('ok', true, 'number', e.number, 'status', 'queued', 'actions', 0, 'todo', null);
      end if;
    end if;
  end if;

  r := app.agent_op_pre7962(p_hash, p_op, p_args, p_client);
  v_task := case when coalesce((r ->> 'ok')::boolean, false) then (r ->> 'todo')::uuid end;
  if v_task is null then return r; end if;
  if app.agent_safety_words(v_text) then
    update tasks set priority = 'urgent' where id = v_task and priority <> 'urgent';   -- the urgent To do email goes with it
  elsif app.agent_money_out(v_block, v_text) then
    update tasks set priority = 'high' where id = v_task and priority in ('low', 'normal');
  elsif not app.agent_never_waits(v_block, v_text) then
    v_block := app.agent_block_code(v_block, v_text);
    if v_block = 'car_not_recorded' or v_text ~* '(\modometer|not recorded|car (is )?still out|record the (pickup|return)|\mat the car\M)' then
      v_field := app.field_default_person();
      perform set_config('app.work_assign_by', v_user::text, true);
      update tasks set queue = 'fleet', title = left('At the car: ' || regexp_replace(title, '^(An agent needs a person|Agent could not finish): ', ''), 200),
             assigned_to = coalesce(v_field, assigned_to)
       where id = v_task and related_id = e.id;
      perform set_config('app.work_assign_by', '', true);
    elsif v_block in ('tool_missing', 'records_differ', 'texts_off') and e.source not in ('inbox', 'chat', 'auto_reply', 'whatsapp') then
      update tasks set queue = 'tech' where id = v_task and related_id = e.id;
    end if;
  end if;
  return r;
end $$;

-- the day's number, against its target. What was sent to the car (Fleet) or to us (Tech) asks no person of the owners.
create function app.agent_asks_a_person(t tasks) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select t.task_type in ('agent_handback', 'agent_failed') and t.related_table = 'agent_escalations' and t.queue <> 'tech' and t.title not like 'At the car: %'
$$;
create function app.agent_alerts_count(p_now timestamptz) returns integer
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select count(*)::integer from tasks t
   where app.agent_asks_a_person(t)
     and t.created_at >= ((p_now at time zone 'America/Toronto')::date)::timestamp at time zone 'America/Toronto' and t.created_at <= p_now
     and not (t.status = 'cancelled' and coalesce(t.completion_note, '') ~ '^(Merged|Folded)')
$$;
insert into task_rules (task_type, queue, title, priority, due_kind, completion_rule, auto_close, auto_close_note)
select 'agent_alerts_over', 'tech', 'The agents asked a person more often than the target', 'normal', due_kind, completion_rule, auto_close,
       'Somebody fixes the biggest cause, then closes it'
  from task_rules where task_type = 'agent_handback';
create function app.agent_alerts_check(p_now timestamptz) returns uuid
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare n integer := app.agent_alerts_count(p_now); v_why text;
begin
  if n <= 5 or exists (select 1 from tasks t where t.dedupe_key = 'agent_alerts:' || (p_now at time zone 'America/Toronto')::date) then return null; end if;
  select string_agg(format('%s: %s', c, cnt), ', ' order by cnt desc) into v_why
    from (select app.agent_block_code(e.block, e.outcome) as c, count(*) as cnt from tasks t join agent_escalations e on e.id = t.related_id
           where app.agent_asks_a_person(t)
             and t.created_at >= ((p_now at time zone 'America/Toronto')::date)::timestamp at time zone 'America/Toronto' and t.created_at <= p_now group by 1) x;
  return app.raise_task('agent_alerts_over', format('Agents asked a person %s times today (target 5)', n),
    format('By cause: %s. Fix the biggest cause so that the agents finish it themselves (REQ-1538).', coalesce(v_why, 'none recorded')),
    p_dedupe => 'agent_alerts:' || (p_now at time zone 'America/Toronto')::date, p_queue => 'tech');
end $$;
-- the one short daily list: the number, and what is still waiting for a person
create function app.agent_alerts_line(p_now timestamptz) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  with open as (select t.title, t.priority, t.created_at from tasks t
                 where app.agent_asks_a_person(t) and t.status in ('open', 'in_progress', 'waiting'))
  select format('Asked a person today: %s (target 5).', app.agent_alerts_count(p_now))
      || coalesce(E'\nWaiting for you (' || (select count(*) from open) || E'):\n' || (select string_agg('- ' || left(regexp_replace(title, '^(An agent needs a person|Agent could not finish): (Passed on: )?', ''), 80), E'\n')
           from (select title from open order by array_position(array['urgent', 'high', 'normal', 'low'], priority), created_at limit 6) s), '')
$$;
select pg_temp.patch_fn('app.agent_wa_digest(timestamptz)'::regprocedure,
  $q$if not exists (select 1 from agent_wa_contacts where active) then return; end if;$q$,
  $q$perform app.agent_alerts_check(p_now);   -- 7962
  if not exists (select 1 from agent_wa_contacts where active) then return; end if;$q$);
select pg_temp.patch_fn('app.agent_wa_digest(timestamptz)'::regprocedure,
  $q$|| E'\nEach one is on the Agent desk: carmacars.ca/admin/agents';$q$,
  $q$|| E'\n' || app.agent_alerts_line(p_now)   -- 7962
            || E'\nEach one is on the Agent desk: carmacars.ca/admin/agents';$q$);

revoke all on function app.agent_safety_words(text), app.agent_money_out(text, text), app.agent_never_waits(text, text), app.agent_send_limit(text),
  app.agent_item_booking(text, text, text), app.agent_same_customer(text, text), app.agent_wrote_since(text, timestamptz), app.agent_note_handback(uuid, text), app.agent_note_handback_pre7962(uuid, text), app.agent_op(text, text, jsonb, text),
  app.agent_op_pre7962(text, text, jsonb, text), app.agent_asks_a_person(tasks), app.agent_alerts_count(timestamptz), app.agent_alerts_check(timestamptz), app.agent_alerts_line(timestamptz)
  from public, anon, authenticated;
grant execute on function app.agent_safety_words(text), app.agent_money_out(text, text), app.agent_never_waits(text, text), app.agent_send_limit(text),
  app.agent_item_booking(text, text, text), app.agent_same_customer(text, text), app.agent_wrote_since(text, timestamptz), app.agent_note_handback(uuid, text), app.agent_note_handback_pre7962(uuid, text), app.agent_op(text, text, jsonb, text),
  app.agent_op_pre7962(text, text, jsonb, text), app.agent_asks_a_person(tasks), app.agent_alerts_count(timestamptz), app.agent_alerts_check(timestamptz), app.agent_alerts_line(timestamptz)
  to service_role;

-- last: the lock on the queue is held only for an instant
alter table agent_escalations add column not_before timestamptz;
alter table agent_escalations add column waits integer not null default 0;
comment on column agent_escalations.not_before is '7962 (REQ-1538): a send limit held the run; it is taken again after this time.';
comment on column agent_escalations.waits is '7962 (REQ-1538): how many times a send limit made it wait (at most 2).';
