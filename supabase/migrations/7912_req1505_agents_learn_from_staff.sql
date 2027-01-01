-- 7912 (REQ-1504 to 1507, the owner, Dec 31 2026: "Why is this happening." and "The agents have to look at how we respond and use it to
-- learn what mistakes they're making"): staff typed "you can bring the car at 5:30" in Quo. The site saved it as "CarmaCars (automatic)",
-- so the agent took it for its own, told the renter to ignore it, and the late emails went on.
--   1. A text typed in Quo is a person's, in every list an agent or a staff member reads.
--   2. No agent writes to somebody for two hours after a person wrote or spoke with them, unless they asked something that has had no
--      answer for 30 minutes. A monitor reports any agent message that went over a person.
--   3. A later return time that a person agrees by text is saved on the booking: no late email, and no late minutes for that time.
--   4. The agents keep short rules learned from how staff answered after them, each with its case. No names or numbers in them.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text, p_times integer default 1) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_times then
    raise exception '7912: the text to change is not in % % time(s): %', p_sig, p_times, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. who typed it
-- true: a text out that somebody of the team typed in the phone app. Not the site's own sends (they have their outbox row, also while
-- the link is not written yet) and not the phone line's fixed lines.
create function app.text_by_person(pa public.phone_activity) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select pa.direction = 'out' and pa.kind = 'text' and pa.outbox_id is null and pa.sent_by is null and not app.quo_fixed_text(pa.body)
     and not exists (select 1 from phone_outbox o join phone_threads t on t.id = pa.thread_id
                      where o.quo_message_id = pa.quo_id or (o.to_number = t.number and o.body = pa.body
                            and o.created_at between pa.started_at - interval '1 hour' and pa.started_at + interval '5 minutes'))
$$;

select pg_temp.patch_fn('app.msg_items_raw(text,integer)'::regprocedure,
  $o$null::text, a.started_at, null::text, a.sent_by, a.status, null::uuid,$o$,
  $n$null::text, a.started_at, case when app.text_by_person(a) then 'Staff (typed in Quo)' end, a.sent_by, a.status, null::uuid,   -- 7912$n$);
select pg_temp.patch_fn('app.msg_items_raw(text,integer)'::regprocedure,
  $o$null::text, a.started_at, null, a.sent_by, a.status, null::uuid,$o$,
  $n$null::text, a.started_at, case when app.text_by_person(a) then 'Staff (typed in Quo)' end, a.sent_by, a.status, null::uuid,   -- 7912$n$);
select pg_temp.patch_fn('app.comms_list(jsonb)'::regprocedure,
  $o$'sender', case when pa.direction = 'in' then 'renter' else coalesce(app.comms_staff_name(pa.sent_by), 'CarmaCars (automatic)') end,$o$,
  $n$'sender', case when pa.direction = 'in' then 'renter' else coalesce(app.comms_staff_name(pa.sent_by), case when app.text_by_person(pa) then coalesce(app.comms_staff_name((select sp.user_id from staff_profiles sp where sp.quo_user_id = pa.quo_user_id limit 1)), 'Staff') || ' (typed in Quo)' end, 'CarmaCars (automatic)') end,$n$);

-- ---------------------------------------------------------------- 2. a person has them
-- when a person last wrote to or spoke with this number
create function app.person_touch(p_number text, p_now timestamptz default now()) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  select max(x.at) from (
    select a.started_at as at from phone_activity a join phone_threads t on t.id = a.thread_id
     where t.number = p_number and a.started_at > p_now - interval '2 hours' and a.started_at <= p_now
       and ((a.kind = 'text' and app.text_by_person(a)) or (a.kind = 'call' and not a.missed and a.answered_at is not null and coalesce(a.duration_seconds, 0) >= 10))
    union all
    select o.created_at from phone_outbox o
     where o.to_number = p_number and o.kind = 'staff' and o.sent_by is not null and not app.is_agent_user(o.sent_by)
       and o.status not in ('skipped', 'failed') and o.created_at > p_now - interval '2 hours' and o.created_at <= p_now
    union all
    select c.answered_at from outbound_calls c
     where c.to_number = p_number and c.answered_at > p_now - interval '2 hours' and c.answered_at <= p_now and coalesce(c.duration_seconds, 0) >= 10) x
$$;

-- true: an agent writes nothing to this number now. Their own newer words open it again only after 30 minutes with no answer of a person.
create function app.person_has_them(p_number text, p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select k.at is not null and not exists (
           select 1 from phone_activity a join phone_threads t on t.id = a.thread_id
            where t.number = p_number and a.direction = 'in' and a.kind = 'text' and a.started_at > k.at and a.started_at <= p_now - interval '30 minutes'
              and not app.msg_closer(a.body) and coalesce(a.body, '') !~* '^\W*((ok|okay|k|yes|sure|thanks|thank you|no problem|np|great|perfect|cool|got it|sounds good)\M\W*)+$')
    from (select app.person_touch(p_number, p_now) as at offset 0) k   -- offset 0: looked up once
$$;

create function app.tg_agent_not_over_a_person() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.kind = 'staff' and new.sent_by is not null and app.is_agent_user(new.sent_by) and not app.staff_number(new.to_number)
     and app.person_has_them(new.to_number) then
    raise exception 'A person on our team just wrote or spoke with them. Send nothing and never contradict what they were told. A safety worry goes to staff in your hand-back.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger agent_not_over_a_person before insert on public.phone_outbox for each row execute function app.tg_agent_not_over_a_person();

-- the monitor: agent messages that went out over a person in the last day (texts are stopped at the door; emails and portal answers are not)
create function app.agent_over_person(p_since timestamptz) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select count(*)::integer from (
    select o.id::text from phone_outbox o
     where o.created_at > p_since and o.status not in ('skipped', 'failed') and o.sent_by is not null and app.is_agent_user(o.sent_by)
       and o.kind = 'staff' and not app.staff_number(o.to_number) and app.person_has_them(o.to_number, o.created_at)
    union all
    select m.id::text from messages m join renters r on r.id = m.renter_id
     where m.occurred_at > p_since and m.direction = 'outbound' and m.sent_by is not null and app.is_agent_user(m.sent_by)
       and m.channel in ('email', 'portal') and app.person_has_them(app.phone_e164(r.mobile), m.occurred_at)) x
$$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('agent_over_person', 'admin', 'An agent wrote over a person', 'high', 'none', null,
   'REQ-1505: an agent message went out within two hours of a staff text or call.', 'person', 'Closed by a person', false);

create function app.agent_over_person_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_n integer := app.agent_over_person(p_now - interval '1 day');
begin
  if v_n = 0 then return 0; end if;
  perform app.raise_task('agent_over_person', format('%s agent message(s) went out after a person had answered', v_n),
    'In the last day an agent wrote to somebody within two hours of a staff text or call. Open Messages, read what they got, and correct it if it says something else than staff said.',
    p_due_at => p_now, p_dedupe => 'agent_over_person:' || app.local_date(p_now));
  return 1;
end $$;

select pg_temp.patch_fn('app.notify_reminders(timestamptz)'::regprocedure,
  $o$  perform set_config('app.chase_now', '', true);$o$,
  $n$  begin
    v := v + app.agent_over_person_sweep(p_now);   -- 7912 (REQ-1505)
  exception when others then
    raise warning '7912: agent over person sweep failed: %', sqlerrm;
  end;
  perform set_config('app.chase_now', '', true);$n$);

-- ---------------------------------------------------------------- 3. a return time agreed by text
-- the first clock time in the words that falls after the return and at most 8 hours after it; null: none, or it is refused ("we can't do 5")
create function app.time_in_words(p_text text, p_return timestamptz) returns timestamptz
language plpgsql stable set search_path = public, app, pg_temp as $$
declare m text[]; h integer; mi integer; ap text; v_day date := (p_return at time zone 'America/Toronto')::date; v timestamptz; v_best timestamptz; c integer;
        v_text text := lower(coalesce(p_text, ''));
begin
  -- "we can't do 5" agrees nothing
  if v_text ~ '\m(can''?t|cannot|not|unable)\s+(do\s+|make\s+|be\s+)?(it\s+)?(at\s+|by\s+|until\s+|till\s+)?\d' then return null; end if;
  -- a count of days or hours is not a clock time
  v_text := regexp_replace(v_text, '\d+\s*(more\s+|extra\s+)?(days?|weeks?|months?|hours?|hrs?|minutes?|mins?|km)\M', ' ', 'g');
  for m in select regexp_matches(v_text, '(?:(?:\m(?:at|by|until|till|around|than)\s+)(\d{1,2})(?:[:.]([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?|(?<![\d$])(\d{1,2})[:.]([0-5]\d)\s*(a\.?m\.?|p\.?m\.?)?|(?<![\d$:.])(\d{1,2})\s*(a\.?m\.?|p\.?m\.?))(?![\d%])', 'g') loop
    h := coalesce(m[1], m[4], m[7])::integer; mi := coalesce(m[2], m[5], '0')::integer; ap := left(coalesce(m[3], m[6], m[8], ''), 1);
    if h > 23 then continue; end if;
    foreach c in array (case when ap = 'a' then array[h % 12] when ap = 'p' then array[h % 12 + 12] when h between 1 and 11 then array[h, h + 12] else array[h] end) loop
      v := (v_day + make_interval(hours => c, mins => mi)) at time zone 'America/Toronto';
      if v > p_return and v <= p_return + interval '8 hours' and (v_best is null or v < v_best) then v_best := v; end if;
    end loop;
    if v_best is not null then return v_best; end if;
  end loop;
  return null;
end $$;

create function app.tg_agreed_by_text() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; v_at timestamptz; v_theirs text; v_renter uuid := new.renter_id;
begin
  if new.kind <> 'text' or new.direction <> 'out' or not app.text_by_person(new) then return null; end if;
  if v_renter is null then select t.renter_id into v_renter from phone_threads t where t.id = new.thread_id; end if;
  if v_renter is null then return null; end if;
  select * into b from bookings x where x.renter_id = v_renter and x.status in ('on_rent', 'confirmed') and x.checked_in_at is null
     and x.handed_over_at is not null and x.return_at between new.started_at - interval '12 hours' and new.started_at + interval '2 days'
   order by x.return_at limit 1;
  if b.id is null then return null; end if;
  if lower(coalesce(new.body, '')) ~ '\m(bring|drop|return|back|leave|park|keep)' then v_at := app.time_in_words(new.body, b.return_at); end if;
  if v_at is null and lower(coalesce(new.body, '')) ~ '^\W*(yes|yeah|yep|sure|ok|okay|no problem|no worries|fine|sounds good|that''?s (fine|ok|okay|good))\M' then
    select a.body into v_theirs from phone_activity a where a.thread_id = new.thread_id and a.direction = 'in' and a.kind = 'text'
       and a.started_at between new.started_at - interval '3 hours' and new.started_at order by a.started_at desc limit 1;
    if lower(coalesce(v_theirs, '')) ~ '\m(return|drop|bring|back|meet|late|keep|extend)' then v_at := app.time_in_words(v_theirs, b.return_at); end if;
  end if;
  if v_at is null or v_at <= coalesce(app.agreed_return(b.id), b.return_at) then return null; end if;
  insert into booking_keeping (booking_id, return_at, pay_by, note, set_by, agreed)
  values (b.id, b.return_at, v_at, left('Agreed by text: ' || new.body, 500),
          (select sp.user_id from staff_profiles sp where sp.quo_user_id = new.quo_user_id limit 1), true)
  on conflict (booking_id) do update set return_at = excluded.return_at, pay_by = excluded.pay_by, note = excluded.note,
    set_by = excluded.set_by, set_at = now(), agreed = true;
  return null;
exception when others then
  raise warning '7912: the agreed time of a text could not be saved: %', sqlerrm;   -- the text itself is always kept
  return null;
end $$;
create trigger phone_activity_agreed_time after insert on public.phone_activity for each row execute function app.tg_agreed_by_text();

-- the minutes of an agreed time are not late minutes
create function app.agreed_minutes(p_booking uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select greatest(0, floor(extract(epoch from (app.agreed_return(b.id) - b.return_at)) / 60))::integer from bookings b where b.id = p_booking), 0)
$$;
select pg_temp.patch_fn('app.late_return_options(uuid,uuid,timestamptz)'::regprocedure,
  $o$  select * into t from app.booking_fee_term(p_booking, 'late_return_fee');$o$,
  $n$  v_min := greatest(0, v_min - app.agreed_minutes(b.id));   -- 7912
  select * into t from app.booking_fee_term(p_booking, 'late_return_fee');$n$);
select pg_temp.patch_fn('app.late_return_write(uuid,uuid,jsonb)'::regprocedure,
  $o$select * into b from bookings where id = p_booking;$o$,
  $n$select * into b from bookings where id = p_booking;
  b.minutes_late := greatest(0, b.minutes_late - app.agreed_minutes(b.id));   -- 7912 (greatest skips a null)
  if b.checked_in_at is null then b.minutes_late := null; end if;$n$);

-- ---------------------------------------------------------------- 4. what the agents learn
create table public.agent_lessons (
  id uuid primary key default gen_random_uuid(),
  role text not null,
  lesson text not null check (char_length(lesson) between 12 and 240),
  example jsonb not null,           -- the case: what they wrote, what we wrote, what staff wrote, with names and numbers taken out
  source_key text not null unique,  -- the staff message it came from
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.agent_lessons enable row level security;
create policy admin_all on public.agent_lessons to authenticated using (app.is_admin()) with check (app.is_admin());
grant select on public.agent_lessons to authenticated;
grant all on public.agent_lessons to service_role;
create trigger audit_agent_lessons after insert or update or delete on public.agent_lessons for each row execute function app.audit_row();

create function app.lesson_scrub(p_text text, p_name text) returns text
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare v text := coalesce(p_text, ''); w text;
begin
  v := regexp_replace(v, 'https?://\S+|\S+@\S+\.\S+', '[link]', 'g');
  v := regexp_replace(v, 'CC-\d+', '[booking]', 'gi');
  v := regexp_replace(v, '\+?\d[\d ().-]{6,}\d', '[number]', 'g');
  v := regexp_replace(v, '\d{4,}', '[number]', 'g');
  v := regexp_replace(v, '\m[A-Z]{3,4}[ -]?\d{3}\M', '[plate]', 'g');
  v := regexp_replace(v, '\m\d+\s+([A-Z][a-z]+\s+){1,3}(St|Street|Ave|Avenue|Rd|Road|Blvd|Dr|Drive|Way|Cres|Court|Ct)\M\.?', '[address]', 'g');
  foreach w in array regexp_split_to_array(coalesce(p_name, ''), '\s+') loop
    if length(w) >= 3 then v := regexp_replace(v, '\m' || regexp_replace(w, '[^[:alnum:]]', '', 'g') || '\M', '[name]', 'gi'); end if;
  end loop;
  return left(v, 500);
end $$;

-- the staff answers of the last day that came after a message of this role's agent to the same person, not learned from yet
create function app.lesson_pairs(p_role text, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with person as (
    select a.id::text as key, t.number, a.started_at as at, a.body, t.renter_id from phone_activity a join phone_threads t on t.id = a.thread_id
     where a.started_at > p_now - interval '26 hours' and a.started_at <= p_now and a.kind = 'text' and app.text_by_person(a)
    union all
    select o.id::text, o.to_number, o.created_at, o.body, o.renter_id from phone_outbox o
     where o.created_at > p_now - interval '26 hours' and o.kind = 'staff' and o.status not in ('skipped', 'failed')
       and o.sent_by is not null and not app.is_agent_user(o.sent_by) and not app.staff_number(o.to_number))
  select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
    select p.at, jsonb_build_object('key', p.key,
             'agent', app.lesson_scrub(ag.body, n.name), 'customer', app.lesson_scrub(cu.body, n.name), 'staff', app.lesson_scrub(p.body, n.name)) as j
      from person p
      left join lateral (select r.legal_name as name from renters r where r.id = p.renter_id) n on true
      join lateral (select o.body, o.created_at from phone_outbox o join agent_roles g on g.user_id = o.sent_by
                     where o.to_number = p.number and g.role = p_role and o.created_at < p.at and o.created_at > p.at - interval '1 day' and o.status <> 'skipped'
                     order by o.created_at desc limit 1) ag on true
      left join lateral (select a.body from phone_activity a join phone_threads t on t.id = a.thread_id
                          where t.number = p.number and a.direction = 'in' and a.kind = 'text' and a.started_at < p.at order by a.started_at desc limit 1) cu on true
     where not exists (select 1 from agent_lessons l where l.source_key = p.key)
     order by p.at desc limit 8) x
$$;

-- a learned rule is kept only when it carries no person's details and loosens nothing
create function app.lesson_save(p_role text, p_lessons jsonb, p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x jsonb; v_case jsonb; v_text text; v_n integer := 0; v_added integer; v_pairs jsonb := app.lesson_pairs(p_role, p_now);
begin
  for x in select e from jsonb_array_elements(case when jsonb_typeof(p_lessons) = 'array' then p_lessons else '[]'::jsonb end) e limit 3 loop
    v_text := btrim(regexp_replace(coalesce(x ->> 'lesson', ''), '\s+', ' ', 'g'));
    select e into v_case from jsonb_array_elements(v_pairs) e where e ->> 'key' = x ->> 'key';
    continue when v_case is null or char_length(v_text) not between 12 and 240
      or v_text ~ '\d{4,}|@|https?:|\[name\]'
      or v_text ~* '\m(safe|drive|driving|brakes?|steering|airbags?|smoke|wheels?)\M|do(n''| no)t worry|ignore|skip|without (asking|checking)|no need to|refund|\mfree\M|discount|waive|credit|password|deposit';
    insert into agent_lessons (role, lesson, example, source_key) values (p_role, v_text, v_case - 'key', x ->> 'key')
    on conflict (source_key) do nothing;
    get diagnostics v_added = row_count;
    v_n := v_n + v_added;
  end loop;
  update agent_lessons set active = false where role = p_role and active
     and id not in (select id from agent_lessons where role = p_role and active order by created_at desc, id limit 20);
  return v_n;
end $$;

select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure,
  $o$  v_out := app.agent_op_pre7393(p_hash, p_op, p_args, p_client);$o$,
  $n$  if p_op in ('lesson_pairs', 'lesson_save') then   -- 7912 (REQ-1504)
    select r.role into v_role from api_keys k join agent_roles r on r.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null;
    if v_role is null then return jsonb_build_object('ok', false, 'status', 401, 'error', 'Unknown key'); end if;
    if p_op = 'lesson_pairs' then return jsonb_build_object('ok', true, 'pairs', app.lesson_pairs(v_role)); end if;
    return jsonb_build_object('ok', true, 'saved', app.lesson_save(v_role, p_args -> 'lessons'));
  end if;
  v_out := app.agent_op_pre7393(p_hash, p_op, p_args, p_client);
  if p_op = 'next' and jsonb_typeof(v_out -> 'item') = 'object' then   -- 7912: the rules learned from staff travel with the work
    v_out := v_out || jsonb_build_object('lessons', coalesce((select jsonb_agg(l.lesson order by l.created_at) from agent_lessons l
        join api_keys k on k.key_hash = p_hash join agent_roles r on r.user_id = k.user_id where l.role = r.role and l.active), '[]'::jsonb));
  end if;$n$);

revoke all on function app.text_by_person(public.phone_activity), app.person_touch(text, timestamptz), app.person_has_them(text, timestamptz),
  app.tg_agent_not_over_a_person(), app.agent_over_person(timestamptz), app.agent_over_person_sweep(timestamptz), app.time_in_words(text, timestamptz),
  app.tg_agreed_by_text(), app.agreed_minutes(uuid), app.lesson_scrub(text, text), app.lesson_pairs(text, timestamptz),
  app.lesson_save(text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function app.text_by_person(public.phone_activity), app.person_touch(text, timestamptz), app.person_has_them(text, timestamptz),
  app.agent_over_person(timestamptz), app.agent_over_person_sweep(timestamptz), app.time_in_words(text, timestamptz), app.agreed_minutes(uuid),
  app.lesson_scrub(text, text), app.lesson_pairs(text, timestamptz), app.lesson_save(text, jsonb, timestamptz),
  app.tg_agent_not_over_a_person(), app.tg_agreed_by_text() to service_role;
