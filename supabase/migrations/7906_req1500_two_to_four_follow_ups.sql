-- 7906 (REQ-1500, the owner, Dec 31): "They have to reach out to everything and not just reach out once. It should be 2, 3, maybe even 4 times per
-- lead and per request and per website visits and everything."
-- The list of 7876 stays one line per person. New: it counts only what was sent, from the last thing the person did; an expired offer and a known
-- customer's visit are on it; text and email take turns; a follow-up that is due may text again the same or the next day; and a late one is reported.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7906: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- nearest to a sale first
create function app.chase_rank(p_grp text) returns integer language sql immutable as $$ select array_position(array['offer', 'request', 'expired', 'quiet', 'visit', 'lead'], p_grp) $$;

-- how many follow-ups a person gets, and how long after our last message each of them goes
create function app.chase_gaps(p_grp text) returns interval[] language sql immutable as $$
  select case p_grp when 'offer' then '{3 hours,20 hours,44 hours,68 hours}' when 'expired' then '{20 hours,20 hours,44 hours,68 hours}' when 'request' then '{3 hours,20 hours,44 hours}'
                    when 'quiet' then '{20 hours,68 hours,116 hours}' when 'visit' then '{20 hours,68 hours}' else '{20 hours,20 hours,68 hours,116 hours}' end::interval[]
$$;

-- messages after a moment, those within an hour of the one before counted once
create function app.chase_touches(p_at timestamptz[], p_from timestamptz) returns integer language sql immutable as $$
  select count(*)::integer from (select t.at, lag(t.at) over (order by t.at) as before from unnest(p_at) t(at) where t.at > coalesce(p_from, '-infinity')) x
   where x.before is null or x.at - x.before > interval '1 hour'
$$;

-- did this run send the customer something? (a preview is in the log as <tool>:preview, and the log leaves out confirm)
create function app.agent_run_wrote(p_actions jsonb) returns boolean language sql immutable as $$
  select exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_actions) = 'array' then p_actions else '[]'::jsonb end) a
                  where a ->> 'ok' = 'true' and a ->> 'tool' in ('reply_message', 'send_text', 'send_offer', 'create_offer', 'revise_offer', 'reopen_offer'))
$$;

-- nothing was late before these rules were there
do $$ begin execute format('create function app.chase_from() returns timestamptz language sql immutable as $f$ select timestamptz %L $f$', now()); end $$;

drop function app.chase_count(timestamptz);
drop function app.chase_rows(timestamptz);
create function app.chase_rows(p_now timestamptz default now())
returns table(convo text, grp text, ref text, last_out timestamptz, by_today text, runs integer, state text, due_at timestamptz, of_runs integer, via text, visit_at timestamptz, phone text)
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
           string_agg(b.booking_number, ', ' order by b.pickup_at) as ref,
           -- a booking that we made for them (an offer on another car) is not something they did
           coalesce(max(b.created_at) filter (where not b.added_by_staff and b.created_by is null or b.created_by = r.user_id), min(b.created_at)) as since, max(b.created_at) as anchor
      from bookings b join renters r on r.id = b.renter_id
     where b.status in ('requested', 'offered', 'tentative', 'pending_payment') and b.booking_type <> 'owner' and b.bill_to = 'renter' and b.renter_id is not null
       and b.return_at > p_now and b.created_at > p_now - interval '45 days' and not app.booking_is_test(b.id)
     group by b.renter_id
    union all
    -- an offer or a request that ran out in the last 14 days: the same follow-ups go on, they do not start again a week later as a lead
    select 'r:' || b.renter_id, 'expired', string_agg(b.booking_number, ', ' order by b.pickup_at),
           coalesce(max(b.created_at) filter (where not b.added_by_staff and b.created_by is null or b.created_by = r.user_id), min(b.created_at)), max(x.at)
      from bookings b join renters r on r.id = b.renter_id
      cross join lateral (select coalesce(max(e.created_at), b.updated_at) as at from booking_events e where e.booking_id = b.id and e.kind in ('offer_expired', 'request_expired')) x
     where b.status = 'expired' and b.booking_type <> 'owner' and b.bill_to = 'renter' and not b.is_placeholder and b.superseded_by is null
       and b.updated_at > p_now - interval '45 days' and x.at > p_now - interval '14 days' and x.at <= p_now and not app.booking_is_test(b.id)
     group by b.renter_id
    union all
    -- they wrote, we answered, nothing since ("ok thanks" asks nothing)
    select x.convo, 'quiet', x.ref, x.last_at, null::timestamptz from list x
     where x.kind <> 'o' and (x.last_dir <> 'in' or x.waiting_since is null) and x.last_at > p_now - interval '14 days'
       and exists (select 1 from app.msg_items_raw(x.convo, 60) i where i.dir = 'in' and i.at > p_now - interval '14 days')
    union all
    -- somebody who rented from us, sent a request or wrote to us, and looked at the site again; with only an account, whoever our offers by email may go to
    (select v.convo, 'visit', v.cars, v.started_at, v.last_seen_at from (select distinct on (c.convo) c.convo, v.renter_id, v.started_at, v.last_seen_at,
           (select string_agg(app.vehicle_name(k.id), ', ') from (select u.id from unnest(array_remove(v.current_vehicle_id || coalesce(v.cars_viewed, '{}'), null)) with ordinality u(id, n) group by u.id order by min(u.n) limit 3) k) as cars
      from visitor_sessions v
      left join lateral (select l.id from leads l where lower(btrim(l.email)) = lower(btrim(v.known_email)) and l.merged_into is null and l.created_at > p_now - interval '6 months'
                            and l.kind in ('contact', 'chat', 'phone', 'other', 'chauffeur') and l.source not in ('unfinished_form', 'visitor_signal', 'discount_game', 'email')
                          order by l.created_at desc limit 1) l on v.renter_id is null and v.known_email is not null
      cross join lateral (select coalesce('r:' || v.renter_id, 'l:' || l.id) as convo) c
     where v.last_seen_at > p_now - interval '5 days' and v.last_seen_at <= p_now and v.exclude_reason is null and v.audience is distinct from 'owner' and c.convo is not null
     order by c.convo, v.last_seen_at desc) v
     -- once a person: the check of an account is the slow part
     where (v.renter_id is null or exists (select 1 from bookings b where b.renter_id = v.renter_id and not app.booking_is_test(b.id)
                                              and (b.created_at > p_now - interval '6 months' or b.status in ('returned', 'closed') and b.return_at > p_now - interval '24 months'))
            or exists (select 1 from renters r where r.id = v.renter_id and app.marketing_can_email(r.email) and app.marketing_inquiry_ok(lower(btrim(r.email))))))
    union all
    select 'l:' || l.id, 'lead', null, l.created_at, l.created_at from leads l
     where l.status in ('new', 'contacted', 'qualified') and l.merged_into is null and l.created_at > p_now - interval '21 days'
       and l.kind in ('contact', 'chat', 'phone', 'other', 'chauffeur')
       -- somebody who typed in a form and never sent it, or only looked at the site, asked us nothing: no message (CASL). The game: with consent
       -- only. A lead and those merged into it are one: one of them has to be more than that.
       and exists (select 1 from leads m where (m.id = l.id or m.merged_into = l.id)
                     and m.source not in ('email', 'expiring_booking', 'expired_offer', 'unfinished_form', 'visitor_signal') and (m.source <> 'discount_game' or m.consent_marketing))
  ), who as materialized (
    select c.*, coalesce(l.keys, app.convo_person(c.convo)) as keys, app.chase_rank(c.grp) as rank from cand c left join list l on l.convo = c.convo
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
          or exists (select 1 from bookings b where b.renter_id = r.id and b.do_not_email and b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'expired')))
    -- unsubscribed from our offers by email
    union select 'e:' || s.email from email_suppressions s where s.lifted_at is null and s.reason <> 'bounce'
    -- turned our offers off in their account
    union select k.key from users u left join renters r on r.user_id = u.id cross join lateral (values ('e:' || app.person_email(u.email)), ('e:' || app.person_email(r.email)), ('t:' || app.person_phone(r.mobile))) k(key)
     where u.marketing_unsubscribed_at is not null and k.key is not null
    -- STOP on WhatsApp
    union select 't:+' || ltrim(w.sender, '+') from auto_replies w where w.channel = 'whatsapp' and w.question ~* '^\W*(stop|stopall|unsubscribe)\W*$'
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
    select o.*, s.*, g.ran_today, v.visit_at, greatest(o.anchor, v.visit_at) as from_at, greatest(s.last_in, case when o.grp <> 'quiet' then o.since end, v.visit_start) as round_at,   -- for a quiet one since is the last message, which is ours
           exists (select 1 from unnest(o.keys) k(key) where k.key like 't:%') as has_phone,
           exists (select 1 from unnest(o.keys) k(key) where k.key like 'e:%' and not app.email_suppressed(substr(k.key, 3), false)) as has_mail,
           -- another item of the agents, or a To do they take next, is about the same person
           exists (select 1 from agent_escalations e where e.source = 'inbox' and e.status in ('queued', 'running') and split_part(e.source_ref, '@', 1) = any (o.convos))
             or exists (select 1 from tasks t left join bookings b on b.id = t.booking_id
                         where t.status in ('open', 'in_progress', 'waiting') and app.agent_lead_todo(t.task_type) and t.task_type <> 'capture_follow_up' and t.created_at > p_now - interval '3 days'
                           and ('r:' || b.renter_id = any (o.convos) or t.related_table = 'leads' and 'l:' || t.related_id = any (o.convos))
                           and not exists (select 1 from agent_escalations e where e.source = 'todo' and e.source_ref = t.id::text and e.status not in ('queued', 'running'))) as busy
      from kept o
      cross join lateral (select max(w.anchor) as visit_at, max(w.since) as visit_start from who w where w.grp = 'visit' and w.convo = any (o.convos)) v
      cross join lateral (
        select coalesce(bool_or(e.created_at >= v_day), false) as ran_today
          from agent_escalations e
         where e.source = 'routine' and e.source_ref like 'chase:%' and split_part(substr(e.source_ref, 7), '@', 1) = any (o.convos)
           and e.status <> 'cancelled' and e.created_at > p_now - interval '2 days') g
      cross join lateral (
        select max(i.at) filter (where i.talks) as last_out, max(i.last_in) as last_in,
               (array_agg(i.channel order by i.at desc) filter (where i.talks and i.channel <> 'call'))[1] as last_channel,
               (array_agg(i.by_whom order by i.at desc) filter (where i.talks))[1] as last_by,
               count(*) filter (where i.talks and i.at > p_now - interval '24 hours' and i.at > coalesce(i.last_in, '-infinity')) as outs,
               (array_agg(i.by_whom order by i.at desc) filter (where i.talks and i.at >= v_day))[1] as by_today,
               array_agg(i.at order by i.at) filter (where i.talks and not i.notice) as touches,
               -- an agent that read their last words and found nothing to answer has answered them; words from before the waiting list began are in no other list
               coalesce(max(i.last_in) > coalesce(max(i.at) filter (where i.talks), '-infinity') and max(i.last_in) >= app.waits_from()
                 and not exists (select 1 from agent_escalations e where e.source = 'inbox' and e.status = 'done' and split_part(e.source_ref, '@', 1) = any (o.convos)
                                   and e.created_at >= max(i.last_in)), false) as theirs
          from (select z.*, max(z.at) filter (where z.dir = 'in' and not app.msg_closer(z.body)) over () as last_in
                  from (select q.at, q.dir, q.channel, q.body, app.msg_talks(q.id, q.dir, q.channel, q.body) as talks,
                               -- the site's own notice of the offer, a decline or a change: an answer, not a follow-up
                               coalesce(app.msg_code_answers(coalesce(a.sms_kind, x.kind, (select m.template_code from messages m where left(q.id, 1) = 'm' and m.id = q.message_id))), false) as notice,
                               case when exists (select 1 from agent_roles r where r.user_id = coalesce(q.name_of, a.sent_by, x.sent_by)) then 'agent'
                                    when coalesce(q.name_of, a.sent_by, x.sent_by) is not null or (a.id is not null and a.sms_kind is null and a.outbox_id is null) then 'person'
                                    else 'code' end as by_whom
                          from unnest(o.convos) v(c)
                          cross join lateral app.msg_items_raw(v.c, 60) q
                          left join phone_activity a on 't' || a.id::text = q.id
                          left join phone_outbox x on x.id = a.outbox_id
                        -- WhatsApp is in no conversation yet: ours and theirs
                        union all select w.created_at, 'out', 'whatsapp', w.body, w.status <> 'failed', false, 'code' from social_outbox w
                                   where w.channel = 'whatsapp' and w.created_at > p_now - interval '45 days' and 't:+' || ltrim(w.to_sender, '+') = any (o.keys)
                        union all select w.created_at, 'in', 'whatsapp', w.question, false, false, 'them' from auto_replies w
                                   where w.channel = 'whatsapp' and w.created_at > p_now - interval '45 days' and 't:+' || ltrim(w.sender, '+') = any (o.keys)
                        -- the site answered it there
                        union all select w.created_at + interval '1 second', 'out', 'whatsapp', w.answer, true, false, 'code' from auto_replies w
                                   where w.channel = 'whatsapp' and w.status = 'sent' and w.answer is not null and w.created_at > p_now - interval '45 days' and 't:+' || ltrim(w.sender, '+') = any (o.keys)) z
                 where z.at <= p_now) i) s
  ), counted as materialized (
    select n.*,
           -- an account that never asked us anything: by email only, as our offers
           n.grp = 'visit' and n.last_in is null and not exists (select 1 from bookings b where 'r:' || b.renter_id = any (n.convos)) as mail_only, app.chase_gaps(n.grp) as gaps,
           -- two messages within the hour are one; after words of theirs, our first message is the answer
           greatest(0, app.chase_touches(n.touches, n.round_at) - case when n.round_at = n.last_in then 1 else 0 end) as sent,
           app.chase_touches(n.touches, greatest(n.last_in, p_now - interval '30 days')) as in_month,
           (select count(*) from agent_escalations e
             where e.source = 'routine' and e.source_ref like 'chase:%' and split_part(substr(e.source_ref, 7), '@', 1) = any (n.convos) and e.created_at > n.round_at
               and e.created_at > p_now - interval '45 days' and e.status in ('done', 'handed_back') and coalesce(e.outcome, '') not like 'Agents are paused%' and not app.agent_run_wrote(e.actions)) as blank
      from seen n
  ), timed as (
    select c.*, greatest(
             -- the first one: three hours after the offer, request, lead or expiry, an hour after a visit
             c.from_at + case when c.visit_at >= c.from_at then interval '1 hour' when c.grp = 'quiet' then interval '0' else interval '3 hours' end,
             c.last_out + case when c.last_by = 'person' then greatest(c.gaps[c.sent + 1], interval '48 hours') else c.gaps[c.sent + 1] end,
             c.last_in + interval '1 hour', app.chase_from()) as due_at
      from counted c
  ), sent_to as (   -- a chat is left behind when the page closes: the same person is written to in the conversation that reaches them
    select n.*, case when left(n.convo, 2) = 'c:' then coalesce((select x from unnest(n.convos) x where left(x, 2) in ('r:', 'l:', 'p:') order by position(left(x, 1) in 'rlp') limit 1), n.convo) else n.convo end as target from timed n
  )
  select n.target, n.grp, n.ref, n.last_out, n.by_today, n.sent::integer,
         case when n.theirs then 'waits for our answer'
              when n.ran_today or n.outs >= 2 then 'done today'
              when n.busy then 'with an agent'
              when n.sent >= cardinality(n.gaps) or n.in_month >= 6 then 'followed up'
              when n.blank >= 2 or left(n.target, 2) <> 'c:' and not n.has_phone and not n.has_mail then 'nothing to send'
              when n.due_at > p_now then 'resting'
              else 'due' end,
         n.due_at, cardinality(n.gaps),
         case when n.has_phone and not n.mail_only and (n.last_channel is distinct from 'sms' or not n.has_mail or left(n.target, 2) in ('c:', 'p:')) then 'sms' when n.has_mail and left(n.target, 2) <> 'c:' then 'email' else 'chat' end,
         n.visit_at, case when not n.mail_only then (select substr(k.key, 3) from unnest(n.keys) k(key) where k.key like 't:+%' limit 1) end
    from sent_to n;
end $$;

-- numbers only, for the live report
create function app.chase_count(p_now timestamptz default now())
returns table(grp text, everyone bigint, by_agent bigint, by_person bigint, by_code bigint, waits bigint, due bigint, resting bigint, finished bigint, late bigint)
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select c.grp, count(*), count(*) filter (where c.by_today = 'agent'), count(*) filter (where c.by_today = 'person'), count(*) filter (where c.by_today = 'code'),
         count(*) filter (where c.state = 'waits for our answer'), count(*) filter (where c.state = 'due'), count(*) filter (where c.state in ('resting', 'done today', 'with an agent')),
         count(*) filter (where c.state in ('followed up', 'nothing to send')), count(*) filter (where c.state = 'due' and c.due_at < p_now - interval '24 hours')
    from app.chase_rows(p_now) c group by c.grp
$$;

-- WhatsApp: the first message to somebody must be one that Meta approved. Off until the number is linked (docs/runbooks/social-connections.md).
alter table program_settings add column follow_up_whatsapp boolean not null default false;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.follow_up_whatsapp is 'REQ-1500: the third follow-up goes by WhatsApp. Needs the number id, WHATSAPP_TOKEN and the two templates approved by Meta.';
alter table social_outbox add column template text check (template in ('carmacars_offer_open', 'carmacars_still_looking')), add column template_params text[];

-- p_phone is the number the list counts and checks for STOP
create function app.chase_whatsapp(p_convo text, p_grp text, p_ref text, p_phone text) returns boolean
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  ps program_settings := app.settings();
  v_to text := ltrim(p_phone, '+'); v_name text; v_first text; v_base text := 'https://carmacars.ca'; b bookings;
begin
  if not ps.follow_up_whatsapp or nullif(btrim(ps.auto_reply_whatsapp_phone_id), '') is null then return false; end if;
  if v_to is null then return false; end if;
  -- one went today: nothing more today; Meta refused one lately: the agent writes instead
  if exists (select 1 from social_outbox w where w.channel = 'whatsapp' and w.template is not null and w.to_sender = v_to and w.created_at > now() - interval '20 hours') then return true; end if;
  if exists (select 1 from social_outbox w where w.channel = 'whatsapp' and w.template is not null and w.to_sender = v_to and w.status = 'failed' and w.created_at > now() - interval '30 days') then return false; end if;
  select coalesce((select r.legal_name from renters r where 'r:' || r.id = p_convo), (select l.name from leads l where 'l:' || l.id = p_convo)) into v_name;
  v_first := coalesce(nullif(initcap(split_part(btrim(regexp_replace(coalesce(v_name, ''), '[^[:alpha:] ''-]', '', 'g')), ' ', 1)), ''), 'there');
  if p_grp = 'offer' then select x.* into b from bookings x where x.booking_number = any (string_to_array(p_ref, ', ')) and x.status in ('offered', 'pending_payment', 'tentative') order by x.pickup_at limit 1; end if;
  if b.id is not null then
    insert into social_outbox (channel, to_sender, body, template, template_params)
    values ('whatsapp', v_to, format('Hi %s, your CarmaCars offer for the %s is still open. The first to pay gets it: %s/account/bookings/%s/offer', v_first, app.vehicle_name(b.vehicle_id), v_base, b.booking_number),
            'carmacars_offer_open', array[v_first, app.vehicle_name(b.vehicle_id), v_base || '/account/bookings/' || b.booking_number || '/offer']);
  else
    insert into social_outbox (channel, to_sender, body, template, template_params)
    values ('whatsapp', v_to, format('Hi %s, it is CarmaCars. Are you still looking for a car? See our cars and send us your dates: %s/cars', v_first, v_base), 'carmacars_still_looking', array[v_first, v_base || '/cars']);
  end if;
  return true;
end $$;

do $$
declare f regprocedure;
begin
  select p.oid::regprocedure into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'server_social_outbox_claim';
  perform pg_temp.patch_fn(f, $q$'to', to_sender, 'body', body)$q$, $q$'to', to_sender, 'body', body, 'template', template, 'params', to_jsonb(template_params))$q$);
end $$;

-- the Sales agent's queue: at most 8 waiting and 150 a day, by day only
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, 'select least(6 - count(*)', 'select least(8 - count(*)');
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, '60 - count(*) filter', '150 - count(*) filter');
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $q$order by position(left(c.grp, 1) in 'orql'), c.last_out desc nulls last limit v_room loop$q$,
  $q$order by app.chase_rank(c.grp), c.due_at desc limit v_room loop
    -- the third one by WhatsApp, once it is linked: no agent is needed for it
    if x.runs = 2 and app.chase_whatsapp(x.convo, x.grp, x.ref, x.phone) then n := n + 1; continue; end if;$q$);
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $q$when 'quiet' then 'Follow up a customer who went quiet' else$q$,
  $q$when 'expired' then 'Follow up an offer that ran out: ' || x.ref when 'quiet' then 'Follow up a customer who went quiet' when 'visit' then 'Follow up a visit to our site' else$q$);
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $q$This is follow-up %s of 3.',$q$, $q$This is follow-up %s of %s. Send it with by: %s.%s',$q$);
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $q$case when x.grp = 'quiet' then 'Latest booking: ' else 'Bookings: ' end || x.ref || '.', ''), x.runs + 1)$q$,
  $q$case x.grp when 'quiet' then 'Latest booking: ' when 'visit' then 'Cars they looked at: ' else 'Bookings: ' end || x.ref || '.', ''), x.runs + 1, x.of_runs,
                case when x.via = 'email' and left(x.convo, 1) = 'r' then 'portal (they get it by email), never as a text' else x.via end,
                case when x.visit_at > coalesce(x.last_out, '-infinity') then ' They were on our site ' || to_char(x.visit_at at time zone 'America/Toronto', 'FMDay "at" FMHH12:MI am') || ', after our last message.' else '' end)$q$);

-- REQ-1459 lets an agent text a number once in 24 hours without an answer. A follow-up that the list above found due goes out: three hours after the text
-- before at least, two in 24 hours and six in 30 days at most, counted over all agents and since the person last wrote.
create function app.chase_text_ok(p_by uuid, p_number text) returns boolean
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if not exists (select 1 from agent_escalations e where e.status = 'running' and e.claimed_by = p_by and e.source = 'routine' and e.source_ref like 'chase:%'
                    and 't:' || p_number = any (app.convo_person(split_part(substr(e.source_ref, 7), '@', 1)))) then return false; end if;
  perform pg_advisory_xact_lock(7906, hashtext(p_number));   -- two sends at once: the second counts the first
  return (select coalesce(max(o.created_at) <= now() - interval '3 hours', true) and count(*) filter (where o.created_at > now() - interval '24 hours') < 2 and count(*) < 6
            from phone_outbox o
           where o.to_number = p_number and o.created_at > now() - interval '30 days' and o.status <> 'skipped' and exists (select 1 from agent_roles r where r.user_id = o.sent_by)
             and not exists (select 1 from phone_activity p join phone_threads t on t.id = p.thread_id where t.number = p_number and p.direction = 'in' and p.started_at > o.created_at));
end $$;
do $$
declare f regprocedure;
begin   -- the layer names differ between databases: found by its words
  select p.oid::regprocedure into strict f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.prosrc like '%An agent already texted this number in the last 24 hours%';
  perform pg_temp.patch_fn(f, $q$if v_number is not null and not app.staff_number(v_number)$q$, $q$if v_number is not null and not app.staff_number(v_number) and not app.chase_text_ok(p_by, v_number)   -- 7906$q$);
end $$;

-- the "Win back" To do a week after an offer ran out: the list follows it from the first hours. The lead is still made.
select pg_temp.patch_fn('app.expired_offers_to_leads(timestamptz)'::regprocedure, $q$      v_task := app.raise_task(p_type => 'expired_offer_lead',$q$,
  $q$      if exists (select 1 from agent_roles a where a.role = 'sales' and a.enabled and a.user_id is not null) and not app.convo_person_only('r:' || r.renter_id) then n := n + 1; continue; end if;   -- 7906
      v_task := app.raise_task(p_type => 'expired_offer_lead',$q$);

-- the monitor: a follow-up that is a day late is one Admin To do, which closes by itself
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('follow_ups_late', 'admin', 'Follow-ups are late', 'high', 'none', null, 'REQ-1500: people who are due for their next follow-up for more than a day.', 'person',
   'Closes by itself when nobody is late', 'The agents'' limits and switches are handled by an Admin.');
create function app.chase_watch(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_late integer; v_groups text; v_why text; v_off boolean;
begin
  v_off := not exists (select 1 from agent_roles r where r.role = 'sales' and r.enabled and r.user_id is not null);
  select coalesce(sum(c.late), 0), string_agg(c.late || ' ' || case c.grp when 'offer' then 'unpaid offers' when 'request' then 'requests' when 'expired' then 'expired offers' when 'quiet' then 'customers who went quiet'
           when 'visit' then 'site visits' else 'leads' end, ', ' order by app.chase_rank(c.grp)) filter (where c.late > 0) into v_late, v_groups from app.chase_count(p_now) c;
  if v_late = 0 and not v_off then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Nobody is late any more' where task_type = 'follow_ups_late' and status in ('open', 'in_progress', 'waiting');
    return 0;
  end if;
  v_why := case when v_off then 'The Sales agent is off or has no account.' when app.quo_paused(p_now) then 'Texts are paused: the phone provider is failing.'
                when exists (select 1 from agent_escalations e where e.source_ref like 'chase:%' and e.created_at > p_now - interval '1 day' and e.outcome like 'Agents are paused%') then 'The agents are paused, or today''s money for them is used.'
                when not exists (select 1 from agent_escalations e where e.source_ref like 'chase:%' and e.created_at > p_now - interval '1 day') then 'No follow-up was started in the last day.'
                else 'The Sales agent has more to do than it gets through.' end;
  perform app.raise_task('follow_ups_late', 'Follow-ups are late', format('%s. %s Look at Settings, Site health, Agent desk.', coalesce('More than a day late: ' || v_groups, 'Nobody is followed up'), v_why), p_dedupe => 'follow_ups_late');
  return v_late;
end $$;

revoke all on function app.chase_rank(text), app.chase_gaps(text), app.chase_touches(timestamptz[], timestamptz), app.agent_run_wrote(jsonb), app.chase_from(), app.chase_rows(timestamptz), app.chase_count(timestamptz),
  app.chase_whatsapp(text, text, text, text), app.chase_text_ok(uuid, text), app.chase_watch(timestamptz) from public, anon, authenticated;
grant execute on function app.chase_rank(text), app.chase_gaps(text), app.chase_touches(timestamptz[], timestamptz), app.agent_run_wrote(jsonb), app.chase_from(), app.chase_rows(timestamptz), app.chase_count(timestamptz),
  app.chase_whatsapp(text, text, text, text), app.chase_text_ok(uuid, text), app.chase_watch(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-follow-ups-late', '25 15,19,23 * * *', $q$select app.chase_watch()$q$);
  end if;
end $$;
