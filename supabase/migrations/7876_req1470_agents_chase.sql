-- 7876 (REQ-1470, the owner, Dec 26): "Make sure the agents are chasing all of the leads, requests, offers, and any other messaging customers."
-- One list of everybody we can still sell to, one line per person: an unpaid offer, a request with no offer, a customer who went quiet
-- after our answer, a lead who never wrote. Whoever is due gets one follow-up from the Sales agent. Nobody is chased who wrote last (that
-- is a waiting customer, app.agent_waits has them), who has a rental with us, or whose booking says that only a person writes.

create function app.chase_rows(p_now timestamptz default now())
returns table(convo text, grp text, ref text, last_out timestamptz, by_today text, runs integer, state text)
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' set jit to 'off' as $$
#variable_conflict use_column
declare
  v_viewer uuid;
  v_day timestamptz := date_trunc('day', p_now at time zone 'America/Toronto') at time zone 'America/Toronto';
begin
  select r.user_id into v_viewer from agent_roles r where r.role = 'sales' and r.user_id is not null;
  if v_viewer is null then return; end if;
  return query
  with cand as materialized (
    select 'r:' || b.renter_id as convo, case when bool_or(b.status <> 'requested') then 'offer' else 'request' end as grp,
           string_agg(b.booking_number, ', ' order by b.pickup_at) as ref, min(b.created_at) as since
      from bookings b
     where b.status in ('requested', 'offered', 'tentative', 'pending_payment') and b.booking_type <> 'owner' and b.bill_to = 'renter' and b.renter_id is not null
       and b.return_at > p_now and b.created_at > p_now - interval '45 days' and not app.booking_is_test(b.id)
     group by b.renter_id
    union all
    -- they wrote, we answered, nothing since
    select x.convo, 'quiet', x.ref, x.last_at from app.msg_list_rows(v_viewer) x
     where x.kind in ('r', 'l', 'p', 'c') and x.last_dir = 'out' and x.last_at > p_now - interval '14 days'
       and exists (select 1 from app.msg_items_raw(x.convo, 60) i where i.dir = 'in' and i.at > p_now - interval '14 days')
    union all
    select 'l:' || l.id, 'lead', null, l.created_at from leads l
     where l.status in ('new', 'contacted', 'qualified') and l.merged_into is null and l.created_at > p_now - interval '7 days'
       and l.kind in ('contact', 'chat', 'phone', 'other', 'chauffeur') and l.source not in ('email', 'expiring_booking')
  ), who as materialized (
    select c.*, app.convo_person(c.convo) as keys, position(left(c.grp, 1) in 'orql') as rank from cand c
     -- a supplier or a bank that wrote by email is no customer: an email counts from a private address
     where not (left(c.convo, 2) = 'l:' and exists (select 1 from leads l where l.id = split_part(c.convo, ':', 2)::uuid
                  and (l.source = 'email' and l.email !~* '@(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|rogers|bell|sympatico)\.'
                       or l.kind in ('owner_program', 'owner_recruit', 'insurer', 'finance', 'bodyshop', 'auto_service', 'detailing', 'sample_car') or app.email_is_test(l.email))))
  ), one as materialized (   -- one line per person: the nearest to a sale, then the newest
    select w.* from who w
     where cardinality(w.keys) > 0
       and not exists (select 1 from who o where o.convo <> w.convo and app.same_person(o.keys, w.keys)
                         and (o.rank < w.rank or o.rank = w.rank and (o.since > w.since or o.since = w.since and o.convo > w.convo)))
       and not exists (select 1 from who o where o.convo = w.convo and o.rank < w.rank)
       and not app.convo_person_only(w.convo)
       -- they have a car from us, or had one until lately: their messages are customer service, not a sale
       and (w.rank = 1 or not exists (
             select 1 from bookings b join renters r on r.id = b.renter_id
              where app.same_person(w.keys, array_remove(array['e:' || app.person_email(r.email), 't:' || app.person_phone(r.mobile)], null))
                and (b.status in ('confirmed', 'on_rent') or b.status in ('returned', 'closed') and b.return_at > p_now - interval '21 days')))
  ), seen as materialized (
    select o.*, s.*, (select count(*)::integer from agent_escalations e where e.source = 'routine' and e.source_ref like 'chase:' || o.convo || '@%'
                        and e.created_at > p_now - interval '7 days') as runs,
           exists (select 1 from agent_escalations e where e.source = 'routine' and e.source_ref like 'chase:' || o.convo || '@%' and e.created_at >= v_day) as ran_today
      from one o
      cross join lateral (
        select max(i.at) filter (where i.talks) as last_out,
               count(*) filter (where i.talks and i.at > p_now - interval '24 hours' and i.at > coalesce(i.last_in, '-infinity')) as outs,
               (array_agg(i.by_whom order by i.at desc) filter (where i.talks and i.at >= v_day))[1] as by_today,
               coalesce(max(i.last_in) > coalesce(max(i.at) filter (where i.talks), '-infinity'), false) as theirs
          from (select q.at, app.msg_talks(q.id, q.dir, q.channel, q.body) as talks,
                       max(q.at) filter (where q.dir = 'in' and not app.msg_closer(q.body)) over () as last_in,
                       case when exists (select 1 from agent_roles r where r.user_id = coalesce(q.name_of, a.sent_by, x.sent_by)) then 'agent'
                            when coalesce(q.name_of, a.sent_by, x.sent_by) is not null or (a.id is not null and a.sms_kind is null and a.outbox_id is null) then 'person'
                            else 'code' end as by_whom
                  from app.msg_items_raw(o.convo, 60) q
                  left join phone_activity a on 't' || a.id::text = q.id
                  left join phone_outbox x on x.id = a.outbox_id) i) s
  )
  select n.convo, n.grp, n.ref, n.last_out, n.by_today, n.runs,
         case when n.theirs then 'waits for our answer'
              when n.ran_today or n.outs >= 2 then 'done today'
              when n.runs >= 3 then 'chased three times'
              -- an offer: once more after three hours. Anybody else: the next day. A new lead has its own To do first.
              when coalesce(n.last_out, n.since) > p_now - case when n.grp = 'offer' or n.last_out is null then interval '3 hours' else interval '20 hours' end then 'resting'
              else 'due' end
    from seen n;
end $$;

-- the Sales agent's queue: at most 6 waiting and 60 a day, by day only
create function app.agent_chase(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  x record; n integer := 0; v_room integer;
  v_hour integer := extract(hour from p_now at time zone 'America/Toronto');
  v_date text := to_char(p_now at time zone 'America/Toronto', 'YYYY-MM-DD');
begin
  if v_hour < 9 or v_hour >= 21 or app.quo_paused(p_now) then return 0; end if;
  perform pg_advisory_xact_lock(7876);
  select least(6 - count(*) filter (where e.status in ('queued', 'running')), 60 - count(*) filter (where e.source_ref like '%@' || v_date)) into v_room
    from agent_escalations e where e.source = 'routine' and e.source_ref like 'chase:%' and e.created_at > p_now - interval '2 days';
  if v_room <= 0 then return 0; end if;
  for x in select c.* from app.chase_rows(p_now) c where c.state = 'due' order by position(left(c.grp, 1) in 'orql'), c.last_out desc nulls last limit v_room loop
    if app.agent_enqueue('sales', 'routine', 'chase:' || x.convo || '@' || v_date,
         case x.grp when 'offer' then 'Follow up an unpaid offer: ' || x.ref when 'request' then 'A request still has no offer: ' || x.ref
                    when 'quiet' then 'Follow up a customer who went quiet' else 'Follow up a lead' end,
         format('Do this as your brief says under CHASE. Conversation: %s (message_thread, reply_message).%s This is follow-up %s of 3.',
                x.convo, coalesce(' ' || case when x.grp = 'quiet' then 'Latest booking: ' else 'Bookings: ' end || x.ref || '.', ''), x.runs + 1), null, 3) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- how many in each group, how many were written to today and by whom, how many are left: numbers only
create function app.chase_count(p_now timestamptz default now())
returns table(grp text, everyone bigint, by_agent bigint, by_person bigint, by_code bigint, waits bigint, due bigint, resting bigint, finished bigint)
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select c.grp, count(*), count(*) filter (where c.by_today = 'agent'), count(*) filter (where c.by_today = 'person'), count(*) filter (where c.by_today = 'code'),
         count(*) filter (where c.state = 'waits for our answer'), count(*) filter (where c.state = 'due'), count(*) filter (where c.state in ('resting', 'done today')),
         count(*) filter (where c.state = 'chased three times')
    from app.chase_rows(p_now) c group by c.grp
$$;

revoke all on function app.chase_rows(timestamptz), app.agent_chase(timestamptz), app.chase_count(timestamptz) from public, anon, authenticated;
grant execute on function app.chase_rows(timestamptz), app.agent_chase(timestamptz), app.chase_count(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-agent-chase', '*/10 * * * *', $q$select app.agent_chase()$q$);
  end if;
end $$;
