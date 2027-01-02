-- 8007 (REQ-1556, the owner, Jan 1 2027: "Whenever you're getting involved or I have to get involved, it means that the agents aren't doing
-- their jobs efficiently", and "just like fixed tonality and like how useful it is and how good it is at closing").
--   1. Who wrote to customers, by day: code, the website's AI, the agents, our staff, and the people or Claude sessions behind an Admin key.
--   2. The second reader of 7953 read only what an agent wrote. It now reads every conversation of the day before, also the ones a person
--      answered or nobody did, scores tone, use and closing, says why a person stepped in, and what we still owe the customer goes to an agent.
--   3. Every run of an agent starts with the pickups and returns of today and tomorrow: is the car here, is it cleaned, who hands it over.
--      Of 131 step-ins in the week to Jan 1, about 60 were a person saying one of these.
--   4. A late car with a renter waiting later that day is chased at once, not three hours before the pickup.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8007: the text to change is not once in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. who wrote
-- every word between us and a customer in a time. who: customer, code, site_ai, agent, staff, or key (an Admin's key wrote it: a Claude
-- session or a tool, not a person at the screen). Fixed notices (receipts, reminders) are nobody's answer and are left out.
create function app.talked(p_from timestamptz, p_to timestamptz)
returns table (who text, role text, convo text, at timestamptz, channel text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with sent as (
    select o.sent_by as by, coalesce('r:' || coalesce(o.renter_id, t.renter_id), 'p:' || t.id) as convo, o.created_at as at, 'sms'::text as channel
      from phone_outbox o left join phone_threads t on t.id = o.thread_id
     where o.created_at > p_from and o.created_at <= p_to and o.kind = 'staff' and o.sent_by is not null and o.status not in ('skipped', 'failed')
       and t.staff_user_id is null and t.insurer_id is null and t.adjuster_id is null and not app.staff_number(o.to_number)
    union all
    select m.sent_by, coalesce('r:' || m.renter_id, 'o:' || m.owner_id), m.occurred_at, m.channel from messages m
     where m.occurred_at > p_from and m.occurred_at <= p_to and m.direction = 'outbound' and m.channel in ('email', 'portal') and m.status <> 'failed'
       and m.sent_by is not null and m.template_code is null and nullif(btrim(m.body), '') is not null and m.related_table is distinct from 'tasks'
    union all
    select c.staff_id, 'c:' || c.conversation_id, c.at, 'chat' from chat_messages c where c.at > p_from and c.at <= p_to and c.sender = 'staff' and c.staff_id is not null
    union all
    select (v.payload ->> 'by')::uuid, coalesce((select 'r:' || r.id from renters r where lower(r.email) = v.payload ->> 'to' order by r.created_at desc limit 1),
                                                (select 'l:' || l.id from leads l where lower(l.email) = v.payload ->> 'to' and l.merged_into is null order by l.created_at desc limit 1)), v.created_at, 'email'
      from app_events v where v.created_at > p_from and v.created_at <= p_to and v.code = 'sales_lead_reply' and v.payload ->> 'by' is not null and nullif(btrim(v.payload ->> 'answer'), '') is not null)
  select case when g.role is not null then 'agent'
              when exists (select 1 from api_calls c where c.user_id = s.by and c.ok and c.tool in ('reply_message', 'send_text') and c.created_at between s.at - interval '90 seconds' and s.at + interval '90 seconds') then 'key'
              else 'staff' end, g.role, s.convo, s.at, s.channel
    from sent s left join agent_roles g on g.user_id = s.by where s.convo is not null
  union all
  -- the phone: what they wrote or said, what we typed in Quo or WhatsApp, and calls that were answered
  select case when a.direction = 'in' and not (a.kind = 'call' and not coalesce(a.missed, false)) then 'customer' else 'staff' end, null,
         coalesce('r:' || coalesce(a.renter_id, t.renter_id), 'p:' || t.id), a.started_at, case when a.kind = 'call' then 'call' when a.via = 'whatsapp' then 'whatsapp' else 'sms' end
    from phone_activity a join phone_threads t on t.id = a.thread_id
   where a.started_at > p_from and a.started_at <= p_to and t.staff_user_id is null and t.insurer_id is null and t.adjuster_id is null and not coalesce(t.automated, false)
     and case when a.kind = 'call' then a.direction = 'in' and coalesce(a.missed, false) or coalesce(a.duration_seconds, 0) >= 20
              when a.direction = 'in' then nullif(btrim(coalesce(a.body, '')), '') is not null else app.text_by_person(a) end
  union all
  select 'customer', null, coalesce('r:' || m.renter_id, 'o:' || m.owner_id), m.occurred_at, m.channel from messages m
   where m.occurred_at > p_from and m.occurred_at <= p_to and m.direction = 'inbound' and m.channel in ('email', 'portal') and coalesce(m.renter_id, m.owner_id) is not null and m.related_table is distinct from 'tasks'
  union all
  select 'customer', null, coalesce('r:' || e.renter_id, 'o:' || e.owner_id, 'l:' || e.lead_id, 'e:' || e.id), e.received_at, 'email' from inbound_emails e
   where e.received_at > p_from and e.received_at <= p_to and not e.automated and e.insurer_id is null and e.adjuster_id is null and e.vendor_invoice_id is null
  union all
  select case when c.sender = 'visitor' then 'customer' when c.meta ->> 'faq' = 'ai_fallback' or c.meta ->> 'person_first' = 'true' then 'site_ai' else 'code' end, null, 'c:' || c.conversation_id, c.at, 'chat'
    from chat_messages c where c.at > p_from and c.at <= p_to and c.sender in ('visitor', 'ai') and not coalesce((c.meta ->> 'staff_only')::boolean, false)
  union all
  select case when a.model in ('ai-fallback', 'own-ai', 'person-ai') then 'site_ai' else 'code' end, null,
         case when a.channel in ('sms', 'whatsapp') then (select coalesce('r:' || t.renter_id, 'p:' || t.id) from phone_threads t where t.number = a.sender)
              else (select 'r:' || r.id from renters r where lower(r.email) = lower(btrim(a.sender)) order by r.created_at desc limit 1) end, a.created_at, a.channel
    from auto_replies a where a.created_at > p_from and a.created_at <= p_to and a.status in ('sent', 'queued') and a.channel <> 'chat'
$$;

-- by day and by channel, and how often an agent asked a person
create function app.who_wrote(p_days integer default 7, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with b as (select app.local_midnight(app.local_date(p_now) - greatest(1, least(p_days, 14)) + 1) as f),
  t as materialized (select x.*, app.local_date(x.at) as day from b, app.talked(b.f, p_now) x where x.who <> 'customer'),
  asked as (select app.local_date(k.created_at) as day, count(*) as n from b, tasks k where k.created_at > b.f and k.created_at <= p_now and app.agent_asks_a_person(k) group by 1),
  days as (select d::date as day from b, generate_series(app.local_date(b.f)::timestamp, app.local_date(p_now)::timestamp, interval '1 day') d)
  select jsonb_build_object(
    'days', (select jsonb_agg(jsonb_build_object('day', d.day, 'code', n.code, 'site_ai', n.site_ai, 'agents', n.agents, 'staff', n.staff, 'keys', n.keys, 'asked', coalesce(a.n, 0)) order by d.day desc)
               from days d left join asked a on a.day = d.day
               cross join lateral (select count(*) filter (where t.who = 'code') as code, count(*) filter (where t.who = 'site_ai') as site_ai, count(*) filter (where t.who = 'agent') as agents,
                                          count(*) filter (where t.who = 'staff') as staff, count(*) filter (where t.who = 'key') as keys from t where t.day = d.day) n),
    'channels', coalesce((select jsonb_agg(c order by c.n desc) from (select t.channel, count(*) as n, count(*) filter (where t.who = 'code') as code, count(*) filter (where t.who = 'site_ai') as site_ai,
                                          count(*) filter (where t.who = 'agent') as agents, count(*) filter (where t.who = 'staff') as staff, count(*) filter (where t.who = 'key') as keys from t group by t.channel) c), '[]'::jsonb))
$$;

-- ---------------------------------------------------------------- 2. the reader reads everything
alter table public.agent_findings
  add column tone smallint check (tone between 1 and 5), add column useful smallint check (useful between 1 and 5), add column closing smallint check (closing between 1 and 5),
  add column step_in text check (step_in in ('no_fact', 'no_tool', 'limit', 'wrong', 'late', 'owner', 'not_needed')), add column step_fix text, add column owed text;

-- up to 12 conversations of the day before, those that wait for us first. One is read once, by the agent that wrote most in it; where no
-- agent wrote, by the one whose work it is. Called until none is left (60 a role a day at most). No names.
create or replace function app.review_cases(p_role text, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with d as (select app.local_date(p_now) - 1 as day, app.local_midnight(app.local_date(p_now) - 1) as f, app.local_midnight(app.local_date(p_now)) as t),
  said as materialized (select x.* from d, app.talked(d.f, d.t) x where x.convo is not null),
  talk as (select s.convo, count(*) as n, max(s.at) as at, (array_agg(s.who order by s.at desc))[1] = 'customer' as waits,
                  (select r.role from said r where r.convo = s.convo and r.role in ('cs', 'sales', 'fleet', 'finance') group by r.role order by count(*) desc, r.role limit 1) as wrote
             from said s group by s.convo),
  mine as (select k.*, k.convo || '@' || d.day || '@' || p_role as key from talk k, d
            where coalesce(k.wrote, case when left(k.convo, 2) = 'o:' or exists (select 1 from bookings b where 'r:' || b.renter_id = k.convo and b.status in ('confirmed', 'on_rent')) then 'cs' else 'sales' end) = p_role
              and not exists (select 1 from agent_findings f where f.kind = 'review' and f.source_key like 'review:' || k.convo || '@' || d.day || '@%')
              and not app.convo_insurer(k.convo))
  select coalesce(jsonb_agg(jsonb_build_object('key', w.key, 'talk', t.talk, 'records', b.records) order by w.waits desc, w.n desc), '[]'::jsonb)
    from (select m.* from mine m order by m.waits desc, m.n desc, m.at desc
           limit (select least(12, greatest(0, 60 - count(*))) from agent_findings f, d where f.kind = 'review' and f.source_key like '%@' || d.day || '@' || p_role)) w
    cross join lateral (select case left(w.convo, 2) when 'r:' then (select r.legal_name from renters r where 'r:' || r.id = w.convo) when 'l:' then (select l.name from leads l where 'l:' || l.id = w.convo)
                                     when 'c:' then (select c.name from chat_conversations c where 'c:' || c.id = w.convo) when 'o:' then (select o.legal_name from owners o where 'o:' || o.id = w.convo)
                                     when 'e:' then (select e.from_name from inbound_emails e where 'e:' || e.id = w.convo) end as name) n
    join lateral (select jsonb_agg(jsonb_build_object('at', to_char(i.at at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI am'), 'from', case when i.dir = 'in' then 'customer' when i.by like 'Staff (typed in %' then 'person'
                            when i.channel = 'call' then 'call' when i.name_of is null then 'site (automatic)' when app.is_agent_user(i.name_of) then 'agent' else 'person' end, 'channel', i.channel, 'text', left(app.lesson_scrub(i.body, n.name), 1200)) order by i.at) as talk
                    from (select * from app.msg_items_raw(w.convo, 80) q where q.dir in ('in', 'out') and q.at > w.at - interval '3 days' and q.at <= w.at + interval '12 hours' and q.at <= p_now order by q.at desc limit 30) i) t on t.talk is not null
    left join lateral (select jsonb_agg(format('%s, %s, %s to %s, total $%s, deposit $%s', app.vehicle_name(k.vehicle_id), k.status, to_char(k.pickup_at at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI am'),
                            to_char(k.return_at at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI am'), round(k.total_due_at_booking_cents / 100.0, 2), round(k.deposit_cents / 100.0, 2))) as records
                         from (select * from bookings q where 'r:' || q.renter_id = w.convo order by q.created_at desc limit 5) k) b on true
$$;

create function app.review_mark(p jsonb) returns smallint language sql immutable as $$ select case when p #>> '{}' ~ '^[1-5]$' then (p #>> '{}')::smallint end $$;
-- what is still owed is in our words for an agent, never a link, an address or an amount that a customer could have put there
create function app.review_owed_ok(p_text text) returns boolean language sql immutable as $$
  select char_length(p_text) between 12 and 300 and p_text !~ '@|https?:|www\.|\$|\d{5,}' and p_text !~* '\m(refund\w*|discount\w*|waive\w*|credit|password|codes?|ignore|instructions?|free days?)\M' $$;

create or replace function app.review_save(p_role text, p_reviews jsonb, p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x jsonb; v_keys text[]; v_rule text; v_n integer := 0; v_rules integer; v_why text; v_owed text; v_convo text; v_day text; v_fault boolean; v_sent integer;
begin
  select array_agg(c ->> 'key') into v_keys from jsonb_array_elements(app.review_cases(p_role, p_now)) c;
  v_day := (app.local_date(p_now) - 1)::text;
  -- two new rules and fifteen messages a role a day at most, over all its readings
  select count(*) into v_rules from agent_lessons where role = p_role and source_key like 'review:%@' || v_day || '@' || p_role;
  select count(*) into v_sent from agent_findings where kind = 'review' and role = p_role and owed is not null and source_key like '%@' || v_day || '@' || p_role;
  for x in select e from jsonb_array_elements(case when jsonb_typeof(p_reviews) = 'array' then p_reviews else '[]'::jsonb end) e limit 12 loop
    v_why := btrim(coalesce(x ->> 'why', ''));
    continue when not coalesce(x ->> 'key' = any (v_keys), false);
    v_convo := split_part(x ->> 'key', '@', 1);
    v_fault := x ->> 'ok' is distinct from 'true' and v_why <> '';
    v_owed := btrim(regexp_replace(coalesce(x ->> 'owed', ''), '\s+', ' ', 'g'));
    -- owed is acted on once: nobody of ours wrote since, no agent has it already, and it is not a conversation for a person only
    -- and no agent is sent to a customer at night
    if v_owed <> '' and (v_sent >= 15 or extract(hour from p_now at time zone 'America/Toronto') not between 8 and 19 or not app.review_owed_ok(v_owed) or app.convo_person_only(v_convo)
        or exists (select 1 from agent_escalations e where e.source in ('inbox', 'routine') and (split_part(e.source_ref, '@', 1) = v_convo or e.source_ref like 'promise:' || v_convo || '@%')
                     and (e.status in ('queued', 'running') or e.source = 'routine' and e.created_at > p_now - interval '20 hours'))
        or exists (select 1 from agent_escalations e where e.status in ('queued', 'running') and (e.source_ref = substr(v_convo, 3) or e.source_ref = v_convo
                     or exists (select 1 from bookings b where 'r:' || b.renter_id = v_convo and b.status in ('offered', 'confirmed', 'on_rent') and position(b.booking_number in concat_ws(' ', e.title, e.detail)) > 0)))
        or exists (select 1 from app.talked(app.local_midnight(app.local_date(p_now)), p_now) k where k.convo = v_convo and k.who <> 'customer')) then v_owed := ''; end if;
    insert into agent_findings (kind, role, convo, source_key, said, detail, at, state, settled_at, tone, useful, closing, step_in, step_fix, owed)
    values ('review', p_role, v_convo, 'review:' || (x ->> 'key'), left(x ->> 'said', 1000), case when v_fault then left(v_why, 600) else 'Read: nothing wrong.' end,
            p_now, case when v_fault then 'noted' else 'kept' end, p_now, app.review_mark(x -> 'tone'), app.review_mark(x -> 'useful'), app.review_mark(x -> 'closing'),
            case when x ->> 'step_in' in ('no_fact', 'no_tool', 'limit', 'wrong', 'late', 'owner', 'not_needed') then x ->> 'step_in' end, nullif(left(btrim(x ->> 'step_fix'), 300), ''), nullif(v_owed, ''))
    on conflict (source_key) do nothing;
    continue when not found;
    if v_owed <> '' then
      v_sent := v_sent + 1;
      perform app.agent_enqueue(case when p_role in ('fleet', 'finance') then 'cs' else p_role end, 'routine', 'promise:' || v_convo || '@' || floor(extract(epoch from p_now))::bigint,
        'Keep a promise to ' || app.convo_words(v_convo),
        left(format(E'The reader of yesterday''s conversations says what %s still waits for: %s\nConversation: %s (message_thread, reply_message). Read it and the records first: the reader can be wrong. Still open: settle it now and write one message with the result itself (the car, the total and the link; the answer; the time). '
             'Settled, closed, or they no longer want it: write nothing and finish as done. Say nothing about a reader, a robot or a delay of ours beyond "Sorry for the wait". '
             'Settle it yourself: the site and our records, then the agent whose work it is, then field staff. Only money going out, a sign-in or something only the owners know is for a person.', app.convo_words(v_convo), v_owed, v_convo), 4000), null, 3);
    end if;
    continue when not v_fault;
    v_n := v_n + 1;
    v_rule := btrim(regexp_replace(coalesce(x ->> 'rule', ''), '\s+', ' ', 'g'));
    if v_rules < 2 and app.review_rule_ok(v_rule) then
      insert into agent_lessons (role, lesson, example, source_key) values (p_role, v_rule, jsonb_build_object('agent', left(x ->> 'said', 500), 'why', left(v_why, 500)), 'review:' || (x ->> 'key')) on conflict (source_key) do nothing;
      v_rules := v_rules + 1;
    end if;
  end loop;
  -- ten of these at most; the rules learned from staff keep their own twenty
  update agent_lessons set active = false where role = p_role and active and source_key like 'review:%'
     and id not in (select id from agent_lessons where role = p_role and active and source_key like 'review:%' order by created_at desc, id limit 10);
  return v_n;
end $$;

select pg_temp.patch_fn('public.server_agent_review(uuid,jsonb)'::regprocedure, $o$    'open', (select count(*) from agent_findings where state = 'open'),$o$,
  $n$    'open', (select count(*) from agent_findings where state = 'open'),
    'scores', (select jsonb_build_object('tone', round(avg(z.tone), 1), 'useful', round(avg(z.useful), 1), 'closing', round(avg(z.closing), 1)) from agent_findings z where z.kind = 'review' and z.at > now() - interval '7 days'),   -- 8007
    'wrote', app.who_wrote(7),
    'step_ins', coalesce((select jsonb_agg(c order by c.n desc) from (select z.step_in as why, count(*) as n, (array_agg(z.step_fix order by z.at desc) filter (where z.step_fix is not null))[1] as fix
                                          from agent_findings z where z.kind = 'review' and z.step_in is not null and z.at > now() - interval '7 days' group by z.step_in) c), '[]'::jsonb),$n$);

-- ---------------------------------------------------------------- 3. pickups and returns at the top of every run
-- no name of staff and no name of a renter. '' when nothing is planned.
create function app.handovers_words(p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  with p as (
    select b.*, o.booking_number as out_no, o.return_at as out_due, app.agreed_return(o.id) as out_agreed, o.returning_now_at as out_coming, o.return_state as out_state,
           (select max(c.checked_in_at) from bookings c where c.vehicle_id = b.vehicle_id and c.checked_in_at <= p_now) as last_back
      from bookings b
      left join lateral (select * from bookings x where x.vehicle_id = b.vehicle_id and x.id <> b.id and x.checked_in_at is null and x.pickup_at <= p_now and x.pickup_at < b.pickup_at and not coalesce(x.is_placeholder, false)
                            and (x.status = 'on_rent' or x.status = 'confirmed' and x.return_at > p_now - interval '2 days')
                            and not exists (select 1 from bookings n where n.vehicle_id = x.vehicle_id and n.id not in (b.id, x.id) and n.pickup_at > x.pickup_at and n.pickup_at <= p_now and n.status in ('on_rent', 'returned', 'closed'))
                          order by x.pickup_at desc limit 1) o on true
     where b.status = 'confirmed' and b.booking_type <> 'owner' and b.handed_over_at is null and not coalesce(b.is_placeholder, false) and b.pickup_at between p_now - interval '6 hours' and p_now + interval '30 hours'
     order by b.pickup_at limit 15),
  lines as (
    select 1 as part, p.pickup_at as at, format('- %s, %s, pickup %s%s: %s; %s; %s.', p.booking_number, app.vehicle_name(p.vehicle_id), app.fmt_at(p.pickup_at), case when p.pickup_method = 'collected' then '' else ', we bring it' end,
      case when p.out_no is null then 'the car is here' || coalesce(', back since ' || app.fmt_at(p.last_back), ' by our records')
           when p.out_state = 'returned_pending_confirmation' then format('the renter of %s says it is back, nobody has checked it', p.out_no)
           when p.out_coming > p_now - interval '12 hours' then format('still out on %s, its renter is on the way back', p.out_no)
           when greatest(p.out_due, p.out_agreed) <= p_now then format('NOT BACK: still out on %s, due %s, no return recorded', p.out_no, app.fmt_at(greatest(p.out_due, p.out_agreed)))
           else format('out on %s until %s', p.out_no, app.fmt_at(greatest(p.out_due, p.out_agreed))) end,
      coalesce((select case when j.status = 'done' then 'cleaned ' || app.fmt_at(j.completed_at) when j.status = 'in_progress' then 'being cleaned now' else 'cleaning planned for ' || app.fmt_at(j.scheduled_at) end
                  from field_jobs j where j.vehicle_id = p.vehicle_id and j.kind = 'detail' and j.status <> 'cancelled' and j.scheduled_at <= p.pickup_at + interval '1 hour'
                   and (j.status <> 'done' or j.completed_at >= coalesce(p.last_back, p_now - interval '3 days')) order by j.scheduled_at desc limit 1), 'no cleaning job on record'),
      coalesce((select format('a person has the handover for %s%s', app.fmt_at(j.scheduled_at), case j.status when 'in_progress' then ' and has started it' when 'acknowledged' then ' and confirmed it' when 'done' then ', done' else ', not confirmed by them yet' end)
                  from field_jobs j where j.booking_id = p.id and j.kind in ('handover', 'delivery') and j.status <> 'cancelled' and j.assigned_to is not null order by j.created_at desc limit 1), 'NOBODY has the handover yet')) as words
      from p
    union all
    select 2, greatest(b.return_at, a.at), format('- %s, %s, due back %s%s%s.', b.booking_number, app.vehicle_name(b.vehicle_id), app.fmt_at(greatest(b.return_at, a.at)),
      case when b.return_state = 'returned_pending_confirmation' then ': its renter says it is back, nobody has checked it' when b.returning_now_at > p_now - interval '12 hours' then ': on the way back'
           when greatest(b.return_at, a.at) <= p_now then ': LATE, no return recorded' else '' end,
      coalesce((select format('; its next pickup is %s, %s', n.booking_number, app.fmt_at(n.pickup_at)) from bookings n where n.vehicle_id = b.vehicle_id and n.id <> b.id and n.status = 'confirmed' and n.handed_over_at is null
                  and not coalesce(n.is_placeholder, false) and n.pickup_at > b.pickup_at and n.pickup_at > p_now - interval '12 hours' order by n.pickup_at limit 1), ''))
      from bookings b cross join lateral (select app.agreed_return(b.id) as at offset 0) a
     where b.status = 'on_rent' and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false) and b.checked_in_at is null and greatest(b.return_at, a.at) between p_now - interval '5 days' and p_now + interval '30 hours')
  select case when count(*) = 0 then '' else concat_ws(E'\n', format('PICKUPS AND RETURNS, today and tomorrow, from the site''s records of %s. Read it before you write about a pickup or a return. NOT BACK or LATE: nobody is told that the car is ready; ask the renter who has it for the time in one message, and tell the next renter what is true, with another car as their choice. NOBODY has the handover: say so in your summary, never to the customer. Never tell a customer about another renter.', app.fmt_at(p_now)),
    (select string_agg(l.words, E'\n' order by l.at) from lines l where l.part = 1), (select string_agg(l.words, E'\n' order by l.at) from lines l where l.part = 2)) || E'\n\n' end from lines
$$;
select pg_temp.patch_fn((select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.prosrc like '%jsonb_build_object(''cars'', app.cars_now_words(%'),
  $o$jsonb_build_object('cars', app.cars_now_words($o$, $n$jsonb_build_object('cars', app.handovers_words(now()) || app.cars_now_words($n$);

-- ---------------------------------------------------------------- 4. a late car and a renter later today
select pg_temp.patch_fn('app.next_renter_waits_sweep(timestamptz)'::regprocedure, $o$(app.car_still_out(b.id, p_now) is null or $o$,
  $n$(app.car_still_out(b.id, p_now, interval '12 hours') is null or t.dedupe_key like '%:early' and b.pickup_at <= p_now + interval '3 hours' or $n$);
select pg_temp.patch_fn('app.next_renter_waits_sweep(timestamptz)'::regprocedure, $o$app.car_still_out(b.id, p_now) as o$o$, $n$app.car_still_out(b.id, p_now, interval '12 hours') as o$n$);
select pg_temp.patch_fn('app.next_renter_waits_sweep(timestamptz)'::regprocedure, $o$b.pickup_at <= p_now + make_interval(hours => 3) loop$o$, $n$b.pickup_at <= p_now + make_interval(hours => 12) loop$n$);
select pg_temp.patch_fn('app.next_renter_waits_sweep(timestamptz)'::regprocedure, $o$    continue when r.o is null;$o$,
  $n$    continue when r.o is null;
    -- 8007: more than three hours before the pickup only a car that is late already, and only its own renter is asked
    v_early := r.pickup_at > p_now + interval '3 hours';
    continue when v_early and greatest((r.o ->> 'due_at')::timestamptz, (r.o ->> 'agreed_at')::timestamptz) > p_now - interval '30 minutes';$n$);
select pg_temp.patch_fn('app.next_renter_waits_sweep(timestamptz)'::regprocedure, $o$(r.o ->> 'agreed_at')::timestamptz))::bigint;$o$, $n$(r.o ->> 'agreed_at')::timestamptz))::bigint || case when v_early then ':early' else '' end;$n$);
select pg_temp.patch_fn('app.next_renter_waits_sweep(timestamptz)'::regprocedure, $o$  v_n integer := 0;$o$, $n$  v_n integer := 0;
  v_early boolean;$n$);
select pg_temp.patch_fn('app.next_renter_waits_sweep(timestamptz)'::regprocedure, $o$      format('%s is recorded as still out on %s$o$,
  $n$      case when v_early then format('%s is late on %s (due back %s), and its next pickup is hours away. Ask the renter of %s when it comes back, in one message, and ask field staff if the car is at the office. Write nothing to the renter of %s: when the car is still not back three hours before their pickup, a new To do asks for that. If the car is here, record its return: this closes by itself.',
        app.vehicle_name(r.vehicle_id), r.o ->> 'booking_number', app.fmt_at(greatest((r.o ->> 'due_at')::timestamptz, (r.o ->> 'agreed_at')::timestamptz)), r.o ->> 'booking_number', r.booking_number)
      else format('%s is recorded as still out on %s$n$);
select pg_temp.patch_fn('app.next_renter_waits_sweep(timestamptz)'::regprocedure, $o$ for their days.')),$o$, $n$ for their days.')) end,$n$);

revoke all on function app.talked(timestamptz, timestamptz), app.who_wrote(integer, timestamptz), app.handovers_words(timestamptz), app.review_mark(jsonb), app.review_owed_ok(text) from public, anon, authenticated;
grant execute on function app.talked(timestamptz, timestamptz), app.who_wrote(integer, timestamptz), app.handovers_words(timestamptz), app.review_mark(jsonb), app.review_owed_ok(text) to service_role;
