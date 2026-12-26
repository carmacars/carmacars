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
  with list as materialized (   -- every conversation of the last 30 days, with the email and phone it is with
    select x.convo, x.kind, x.ref, x.last_at, x.last_dir, x.waiting_since, app.convo_person(x.convo) as keys
      from app.msg_list_rows(v_viewer) x where x.kind in ('r', 'o', 'l', 'p', 'c')
  ), cand as materialized (
    select 'r:' || b.renter_id as convo, case when bool_or(b.status <> 'requested') then 'offer' else 'request' end as grp,
           string_agg(b.booking_number, ', ' order by b.pickup_at) as ref, min(b.created_at) as since
      from bookings b
     where b.status in ('requested', 'offered', 'tentative', 'pending_payment') and b.booking_type <> 'owner' and b.bill_to = 'renter' and b.renter_id is not null
       and b.return_at > p_now and b.created_at > p_now - interval '45 days' and not app.booking_is_test(b.id)
     group by b.renter_id
    union all
    -- they wrote, we answered, nothing since ("ok thanks" asks nothing)
    select x.convo, 'quiet', x.ref, x.last_at from list x
     where x.kind <> 'o' and (x.last_dir <> 'in' or x.waiting_since is null) and x.last_at > p_now - interval '14 days'
       and exists (select 1 from app.msg_items_raw(x.convo, 60) i where i.dir = 'in' and i.at > p_now - interval '14 days')
    union all
    select 'l:' || l.id, 'lead', null, l.created_at from leads l
     where l.status in ('new', 'contacted', 'qualified') and l.merged_into is null and l.created_at > p_now - interval '7 days'
       and l.kind in ('contact', 'chat', 'phone', 'other', 'chauffeur')
       -- somebody who typed in a form and never sent it, or only looked at the site, asked us nothing: no message (CASL). The game: with consent
       -- only. A lead and those merged into it are one: one of them has to be more than that.
       and exists (select 1 from leads m where (m.id = l.id or m.merged_into = l.id)
                     and m.source not in ('email', 'expiring_booking', 'unfinished_form', 'visitor_signal') and (m.source <> 'discount_game' or m.consent_marketing))
  ), who as materialized (
    select c.*, coalesce(l.keys, app.convo_person(c.convo)) as keys, position(left(c.grp, 1) in 'orql') as rank from cand c left join list l on l.convo = c.convo
  ), whok as materialized (select distinct w.convo, w.keys, w.rank, w.since, k.key from who w cross join lateral unnest(w.keys) k(key)
  ), peer as materialized (   -- everything of the same person: joined on one email or phone, then the rule of app.same_person
    select distinct a.convo, b.convo as other, b.kind, b.rank, b.since
      from whok a join (select l.convo, l.kind, l.keys, null::integer as rank, null::timestamptz as since, k.key from list l cross join lateral unnest(l.keys) k(key)
                        union all select w.convo, 'w', w.keys, w.rank, w.since, w.key from whok w) b on b.key = a.key
     where app.same_person(a.keys, b.keys)
  ), one as materialized (   -- one line per person: the nearest to a sale, then the newest
    select w.* from who w
     where cardinality(w.keys) > 0
       and not exists (select 1 from peer o where o.convo = w.convo and o.kind = 'w' and o.other <> w.convo
                         and (o.rank < w.rank or o.rank = w.rank and (o.since > w.since or o.since = w.since and o.other > w.convo)))
       and not exists (select 1 from who o where o.convo = w.convo and o.rank < w.rank)
       and not app.convo_person_only(w.convo)
  ), never as materialized (   -- blocked, spam, STOP or do not contact: nothing is ever sent
    select distinct k.key from leads l cross join lateral (values ('e:' || lower(btrim(l.email))), ('t:' || app.phone_e164(l.phone))) k(key)
     where k.key is not null and (l.do_not_contact_at is not null or l.status = 'spam')
    union select k.key from renters r cross join lateral (values ('e:' || lower(btrim(r.email))), ('t:' || app.phone_e164(r.mobile))) k(key) where k.key is not null
     and (r.is_blocked or r.sms_opt_out_at is not null
          -- they say they paid and we are checking it, or the booking says no email
          or exists (select 1 from etransfer_reports e join bookings b on b.id = e.booking_id where b.renter_id = r.id and e.status = 'open')
          or exists (select 1 from bookings b where b.renter_id = r.id and b.do_not_email and b.status in ('requested', 'offered', 'tentative', 'pending_payment')))
  ), other as materialized (   -- no sale to look for, unless they have an open request or offer with us
    -- a car from us now or until lately (their messages are customer service), a request we declined, or a rental their insurer pays
    select k.key from bookings b join renters r on r.id = b.renter_id cross join lateral (values ('e:' || app.person_email(r.email)), ('t:' || app.person_phone(r.mobile))) k(key)
     where k.key is not null and (b.status in ('confirmed', 'on_rent') or b.status in ('returned', 'closed') and b.return_at > p_now - interval '21 days'
                                  or b.status = 'declined' and b.created_at > p_now - interval '30 days'
                                  or b.bill_to <> 'renter' and b.status in ('requested', 'offered', 'tentative', 'pending_payment'))
    -- a car owner, a supplier
    union select k.key from owners o cross join lateral (values ('e:' || lower(btrim(o.email))), ('t:' || app.phone_e164(o.phone))) k(key) where k.key is not null
    union select k.key from suppliers x cross join lateral (values ('e:' || lower(btrim(x.contact_email))), ('t:' || app.phone_e164(x.contact_phone))) k(key) where k.key is not null
    -- told us no; a bank, an insurer, a business, somebody with a car for us: an email makes a customer only from a private address
    union select k.key from leads l cross join lateral (values ('e:' || lower(btrim(l.email))), ('t:' || app.phone_e164(l.phone))) k(key)
     where k.key is not null
       and (l.sales_outcome = 'lost' and l.sales_outcome_at > p_now - interval '60 days' or app.email_is_test(l.email)
            or l.kind in ('owner_program', 'owner_recruit', 'insurer', 'finance', 'bodyshop', 'auto_service', 'detailing')
            or l.source = 'email' and l.email !~* '@(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|rogers|bell|sympatico)\.')
  ), kept as materialized (
    select o.*, array(select distinct p.other from peer p where p.convo = o.convo) as convos
      from one o
     where not exists (select 1 from never n where n.key = any (o.keys))
       and (o.rank <= 2 or not exists (select 1 from other n where n.key = any (o.keys)))
       -- said STOP, or is an insurer or a machine
       and not exists (select 1 from phone_threads t where 't:' || t.number = any (o.keys) and (t.opted_out_at is not null or t.insurer_id is not null or t.adjuster_id is not null or t.automated))
  ), seen as materialized (
    select o.*, s.*, g.runs, g.ran_today,
           -- another item of the agents, or a To do they take next, is about the same person
           exists (select 1 from agent_escalations e where e.source = 'inbox' and e.status in ('queued', 'running') and split_part(e.source_ref, '@', 1) = any (o.convos))
             or exists (select 1 from tasks t left join bookings b on b.id = t.booking_id
                         where t.status in ('open', 'in_progress', 'waiting') and app.agent_lead_todo(t.task_type) and t.task_type <> 'capture_follow_up' and t.created_at > p_now - interval '3 days'
                           and ('r:' || b.renter_id = any (o.convos) or t.related_table = 'leads' and 'l:' || t.related_id = any (o.convos))
                           and not exists (select 1 from agent_escalations e where e.source = 'todo' and e.source_ref = t.id::text and e.status not in ('queued', 'running'))) as busy
      from kept o
      cross join lateral (
        -- one try a day, whatever came of it; only a run that did its work counts to the three
        select count(*) filter (where e.status <> 'failed' and coalesce(e.outcome, '') not like 'Agents are paused%')::integer as runs,
               coalesce(bool_or(e.created_at >= v_day), false) as ran_today
          from agent_escalations e
         where e.source = 'routine' and e.source_ref like 'chase:%' and split_part(substr(e.source_ref, 7), '@', 1) = any (o.convos)
           and e.status <> 'cancelled' and e.created_at > p_now - interval '45 days') g
      cross join lateral (
        select max(i.at) filter (where i.talks) as last_out,
               count(*) filter (where i.talks and i.at > p_now - interval '24 hours' and i.at > coalesce(i.last_in, '-infinity')) as outs,
               (array_agg(i.by_whom order by i.at desc) filter (where i.talks and i.at >= v_day))[1] as by_today,
               -- an agent that read their last words and found nothing to answer has answered them
               coalesce(max(i.last_in) > coalesce(max(i.at) filter (where i.talks), '-infinity')
                 and not exists (select 1 from agent_escalations e where e.source = 'inbox' and e.status = 'done' and split_part(e.source_ref, '@', 1) = any (o.convos)
                                   and e.created_at >= max(i.last_in)), false) as theirs
          from (select q.at, app.msg_talks(q.id, q.dir, q.channel, q.body) as talks,
                       max(q.at) filter (where q.dir = 'in' and not app.msg_closer(q.body)) over () as last_in,
                       case when exists (select 1 from agent_roles r where r.user_id = coalesce(q.name_of, a.sent_by, x.sent_by)) then 'agent'
                            when coalesce(q.name_of, a.sent_by, x.sent_by) is not null or (a.id is not null and a.sms_kind is null and a.outbox_id is null) then 'person'
                            else 'code' end as by_whom
                  from unnest(o.convos) v(c)
                  cross join lateral app.msg_items_raw(v.c, 60) q
                  left join phone_activity a on 't' || a.id::text = q.id
                  left join phone_outbox x on x.id = a.outbox_id) i) s
  )
  select n.convo, n.grp, n.ref, n.last_out, n.by_today, n.runs,
         case when n.theirs then 'waits for our answer'
              when n.ran_today or n.outs >= 2 then 'done today'
              when n.busy then 'with an agent'
              when n.runs >= 3 then 'chased three times'
              -- an offer: once more after three hours. Anybody else: the next day. A new lead has its own To do first.
              when coalesce(n.last_out, n.since) > p_now - case when n.grp = 'offer' or n.last_out is null then interval '3 hours' else interval '20 hours' end then 'resting'
              else 'due' end
    from seen n;
end $$;

create or replace function app.agent_lead_todo(p_type text) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select p_type in ('booking_request', 'reoffer_booking', 'capture_follow_up', 'game_lead_follow_up', 'expired_offer_lead', 'chat_contact', 'chase_offer')
$$;

-- nor does an agent take the To do of a form that was never sent: it stays for a person, who can see what they agreed to
do $$
declare d text := pg_get_functiondef('app.agent_sweep(timestamptz)'::regprocedure); v_old text := $q$and t.task_type <> 'verify_renter'$q$;
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception '7876: app.agent_sweep has changed'; end if;
  d := replace(d, v_old, $q$and t.task_type not in ('verify_renter', 'capture_follow_up' /* 7876 */)$q$);
  -- a lead that customer service did before leads went to Sales (7875) is done: no second run
  v_old := $q$and (e.role = tr.to_role or e.status in ('queued', 'running'))$q$;
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception '7876: app.agent_sweep has changed (2)'; end if;
  d := replace(d, v_old, $q$and (e.role = tr.to_role or e.status in ('queued', 'running') or app.agent_lead_todo(t.task_type) and t.task_type <> 'booking_request' /* 7876 */)$q$);
  -- the car was sold to somebody else: that renter waits as one with a new request does, not 20 minutes with customer service
  v_old := $q$case when t.task_type = 'booking_request' then interval '3 minutes'$q$;
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception '7876: app.agent_sweep has changed (3)'; end if;
  d := replace(d, v_old, $q$case when t.task_type in ('booking_request', 'reoffer_booking') then interval '3 minutes'$q$);
  v_old := $q$order by t.task_type <> 'booking_request',$q$;
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception '7876: app.agent_sweep has changed (4)'; end if;
  d := replace(d, v_old, $q$order by t.task_type not in ('booking_request', 'reoffer_booking'),$q$);
  v_old := $q$('extend_ask', 'next_rental', 'booking_request') then$q$;
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception '7876: app.agent_sweep has changed (5)'; end if;
  d := replace(d, v_old, $q$('extend_ask', 'next_rental', 'booking_request', 'reoffer_booking') then$q$);
  v_old := $q$x.task_type in ('extend_ask', 'booking_request')$q$;
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception '7876: app.agent_sweep has changed (6)'; end if;
  execute replace(d, v_old, $q$x.task_type in ('extend_ask', 'booking_request', 'reoffer_booking')$q$);
end $$;

-- a hand-back about one customer is not folded into the next one as a daily round is
do $$
declare d text := pg_get_functiondef('app.agent_round_fold(text)'::regprocedure); v_old text := $q$and e.source = 'routine' and e.role = p_role$q$;
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception '7876: app.agent_round_fold has changed'; end if;
  execute replace(d, v_old, v_old || $q$ and e.source_ref not like 'chase:%'   -- 7876$q$);
end $$;

-- the Sales agent's queue: at most 6 waiting and 60 a day, by day only
create function app.agent_chase(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  x record; n integer := 0; v_room integer;
  v_hour integer := extract(hour from p_now at time zone 'America/Toronto');
  v_date text := to_char(p_now at time zone 'America/Toronto', 'YYYY-MM-DD');
begin
  -- what did not run by 9 pm is not run at night: it is due again tomorrow
  if v_hour < 9 or v_hour >= 21 then
    update agent_escalations set status = 'cancelled', finished_at = now(), outcome = 'Not run by 9 pm: due again tomorrow' where source = 'routine' and source_ref like 'chase:%' and status = 'queued';
    return 0;
  end if;
  if v_hour >= 20 or app.quo_paused(p_now) then return 0; end if;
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
         count(*) filter (where c.state = 'waits for our answer'), count(*) filter (where c.state = 'due'), count(*) filter (where c.state in ('resting', 'done today', 'with an agent')),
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
