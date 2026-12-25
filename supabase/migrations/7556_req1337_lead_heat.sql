-- 7556 (REQ-1337, Dec 24 2026): hot leads say why, and the salesperson on shift is told. The owner (Nov 30): "customers that are reaching out
-- right now ... trying to book like immediately, but the salespeople don't see that as the most immediate people."
-- app.lead_heat is the one place that says how hot an open lead is and why. "Hottest first" (app.sales_leads), a lead's row (list and page),
-- app.sl_priority and the alert all read it, so the order and the words cannot disagree. It works on many leads in one read (REQ-561), never one by one.
-- Bands, each above the sum of everything under it (ties: newest first):
--   300 and up  now: on the site, chat open, an unanswered call, text or chat, a request, an answer to an offer, or a first message just made
--   98 to 100   wants the car today or tomorrow
--   30 to 40    a request or an offer waiting
--   10 to 15    on the site or new in the last 24 hours
-- The site visit counts only with the analytics consent, as app.hot_visitor_alert.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7556: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- "4 min", "3 h", "5 days": how long ago, for a reason's words
create function app.heat_span(p_since timestamptz, p_now timestamptz) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case when m < 60 then greatest(m, 1) || ' min' when m < 2880 then round(m / 60.0) || ' h' else round(m / 1440.0) || ' days' end
    from (select floor(extract(epoch from p_now - p_since) / 60)::integer m) x
$$;

-- p_ids null: every open lead. A lead with no reason has no row (it is cold: 0). A closed, handled, won or lost lead is never hot.
-- reasons: [{code, label, since}], the strongest first; since is set when the label holds a time, so a screen can keep it current.
create function app.lead_heat(p_ids uuid[], p_now timestamptz default now())
returns table (lead_id uuid, heat integer, hot boolean, live boolean, reasons jsonb)
language plpgsql stable security definer set search_path = public, app, pg_temp set jit = off as $$   -- compiling this query took 5 s, running it takes 0.1 s
declare
  v_live timestamptz;
  v_new timestamptz;
  v_day timestamptz := p_now - interval '24 hours';
  v_track boolean;
  v_today date := app.local_date(p_now);
begin
  select p_now - make_interval(mins => ps.visitor_live_minutes), coalesce(ps.visitor_tracking_enabled, true) into v_live, v_track from app.settings_now() ps;
  select p_now - make_interval(mins => x.hot_recent_minutes) into v_new from sales_lead_settings x where x.id;
  return query
  with l as materialized (
    select x.id, nullif(lower(btrim(x.email)), '') email, app.phone_key(x.phone) phone, x.payload ->> 'chat' chat_no, x.payload ->> 'chat_id' chat_id, x.payload ->> 'visitor_id' visitor,
           x.payload ->> 'pickup_at' pickup, case when jsonb_typeof(x.payload -> 'merged') = 'array' then x.payload -> 'merged' end merged, x.created_at, x.source, x.kind, x.first_contact_at, x.replied_at,
           x.sourced_by is not null or x.generated_by is not null or x.kind = 'owner_recruit' or x.source in ('expired_offer', 'expiring_booking', 'visitor_signal', 'missed_call') as made_by_us
      from leads x
     where (p_ids is null or x.id = any (p_ids)) and x.handled_at is null and x.status in ('new', 'contacted', 'qualified')
       and coalesce(x.sales_outcome, '') not in ('won', 'lost') and x.merged_into is null
  ), c as materialized (
    select x.id, x.visitor_id, x.last_visitor_at, x.lead_id, lower(btrim(x.email)) email, x.number, x.id::text key
      from chat_conversations x where x.last_message_at > v_day and x.status <> 'closed'
  ), chat as materialized (
    select l.id, c.id chat, c.visitor_id, c.last_visitor_at from c join l on l.id = c.lead_id
    union select l.id, c.id, c.visitor_id, c.last_visitor_at from c join l on l.email = c.email
    union select l.id, c.id, c.visitor_id, c.last_visitor_at from c join l on l.chat_no = c.number
    union select l.id, c.id, c.visitor_id, c.last_visitor_at from c join l on l.chat_id = c.key
  ), ses as materialized (
    select s.id, s.visitor_id, s.user_id, s.renter_id, lower(btrim(s.known_email)) email, s.last_seen_at, s.current_path, s.last_seen_at > v_live and s.ended_at is null live
      from visitor_sessions s
     where v_track and s.last_seen_at > v_day and s.consent = 'analytics' and s.audience = 'renter' and s.exclude_reason is null
       and (s.known_email is not null or s.renter_id is not null or s.user_id is not null or s.has_contact or s.last_seen_at > v_live)
       and not exists (select 1 from user_roles r where r.user_id = s.user_id and r.role::text in ('admin', 'va', 'field'))
  ), bk as materialized (
    select k.id, k.renter_id, k.status::text status, k.requested_at, k.pickup_at from bookings k
     where k.status in ('requested', 'offered', 'pending_payment') and k.test_at is null and not coalesce(k.is_placeholder, false) and k.booking_type <> 'owner'
  ), rc as materialized (
    -- only the renters with something to say (an open request or offer, a visit): never the whole table
    select r.id, r.user_id, lower(btrim(r.email)) email, app.phone_key(r.mobile) phone from renters r
     where r.id in (select k.renter_id from bk k union select s.renter_id from ses s) or r.user_id in (select s.user_id from ses s)
  ), ren as materialized (
    select l.id, rc.id renter, rc.user_id from l join rc on rc.email = l.email
    union
    select l.id, rc.id, rc.user_id from l join rc on rc.phone = l.phone
  ), seen as (
    select l.id, s.last_seen_at, s.current_path, s.live from l join ses s on s.email = l.email
    union all
    select r.id, s.last_seen_at, s.current_path, s.live from ren r join ses s on s.renter_id = r.renter
    union all
    select r.id, s.last_seen_at, s.current_path, s.live from ren r join ses s on s.user_id = r.user_id
    union all
    select c.id, s.last_seen_at, s.current_path, s.live from chat c join ses s on s.visitor_id = c.visitor_id
    union all
    select l.id, s.last_seen_at, s.current_path, s.live from l join contact_captures k on k.lead_id = l.id join ses s on s.visitor_id = k.visitor_id
    union all
    select l.id, s.last_seen_at, s.current_path, s.live from l join ses s on s.visitor_id::text = l.visitor
  ), b as materialized (
    select r.id, k.id booking, k.status, k.requested_at, k.pickup_at from ren r join bk k on k.renter_id = r.renter
  ), un as materialized (
    select u.kind, u.waiting_since, t.lead_id, app.phone_key(t.number) phone from app.unanswered_rows(p_now) u join phone_threads t on t.id = u.thread_id where u.waiting_since > v_day
  ), f (id, code, pts, label, since) as (
    -- on the site: the booking form, an offer or the pay page first, then a car, then the rest
    select s.id, case when s.live then 'on_site' else 'visited' end,
           case when not s.live then 15 when s.current_path ~ '^/(book|pay)/|^/account/bookings/[^/]+/(offer|pay|sign)' then 345 when s.current_path ~ '^/(cars|rent)/' then 340 else 320 end,
           case when s.live then 'On the site now' || case when s.current_path ~ '^/(book|pay|cars|rent)/|^/account/bookings/[^/]+/(offer|pay|sign)' then ': ' || lower(app.path_label(s.current_path)) else '' end
                else 'On the site ' || app.heat_span(s.last_seen_at, p_now) || ' ago' end,
           case when not s.live then s.last_seen_at end
      from seen s
    union all
    select c.id, 'chat', 350, 'Chat open now', null from chat c where c.last_visitor_at > v_live
    union all
    -- a chat message nobody (a person or the assistant) answered; the rule of app.lead_unanswered
    select c.id, 'unanswered', 330, 'Chat unanswered ' || app.heat_span(m.at, p_now), m.at
      from chat c join lateral (select x.id, x.at from chat_messages x where x.conversation_id = c.chat and x.sender = 'visitor' and not app.message_is_closing(x.body) order by x.id desc limit 1) m on true
     where m.at > v_day and not exists (select 1 from chat_messages r where r.conversation_id = c.chat and r.id > m.id and r.sender in ('ai', 'staff') and not coalesce((r.meta ->> 'waiting')::boolean, false))
    union all
    -- a text or a missed call: the same list as the Unanswered page
    select x.id, 'unanswered', 330, case x.kind when 'missed_call' then 'Call' else 'Text' end || ' unanswered ' || app.heat_span(x.waiting_since, p_now), x.waiting_since
      from (select l.id, un.kind, un.waiting_since from un join l on l.phone = un.phone union select l.id, un.kind, un.waiting_since from un join l on l.id = un.lead_id) x
    union all
    select l.id, 'wrote_back', 325, 'Wrote back ' || app.heat_span(l.replied_at, p_now) || ' ago', l.replied_at from l
     where l.replied_at > v_new and not exists (select 1 from lead_contacts c where c.lead_id = l.id and c.at > l.replied_at)
    union all
    select b.id, 'request', case when b.requested_at > v_new then 335 else 40 end, 'Sent a request ' || app.heat_span(b.requested_at, p_now) || ' ago', b.requested_at
      from b where b.status = 'requested' and b.pickup_at > p_now
    union all
    select b.id, 'offer_answer', 335, case o.status when 'approved' then 'Said yes to the offer ' else 'Asked to change the offer ' end || app.heat_span(o.responded_at, p_now) || ' ago', o.responded_at
      from b join booking_offers o on o.booking_id = b.booking and o.status in ('approved', 'change_requested') and o.responded_at > v_new
    union all
    select b.id, 'offer_waiting', 30, 'Offer waiting for their answer', null
      from b join booking_offers o on o.booking_id = b.booking and o.status = 'sent' and o.expires_at > p_now
    union all
    select x.id, 'pickup', case when x.d = v_today then 100 else 98 end, case when x.d = v_today then 'Wants pickup today' else 'Wants pickup tomorrow' end, null
      from (select b.id, app.local_date(b.pickup_at) d from b union all
            select l.id, app.local_date(app.sl_try_ts(l.pickup)) from l where l.pickup is not null) x where x.d in (v_today, v_today + 1)
    union all
    select x.id, 'came_in', case when x.at > v_new and x.first_contact_at is null then 310 else 10 end, 'Came in ' || app.heat_span(x.at, p_now) || ' ago', x.at
      from (select l.id, l.first_contact_at, greatest(l.created_at, case when l.merged is not null then
                     (select max(app.sl_try_ts(m ->> 'received_at')) from jsonb_array_elements(l.merged) m) end) at
              from l where not l.made_by_us) x where x.at > v_day
  ), one as (
    select distinct on (f.id, f.code) f.* from f order by f.id, f.code, f.pts desc, f.since desc nulls first
  )
  select z.* from (
    select o.id, sum(o.pts)::integer, max(o.pts) >= 98, bool_or(o.code in ('on_site', 'chat')),
           jsonb_agg(jsonb_strip_nulls(jsonb_build_object('code', o.code, 'label', o.label, 'since', o.since)) order by o.pts desc, o.code)
      from one o group by o.id offset 0) z
   where not app.email_is_test((select l.email from l where l.id = z.id));
end $$;

create or replace function app.sl_priority(l leads, p_now timestamptz default now()) returns integer
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return coalesce((select h.heat from app.lead_heat(array[l.id], p_now) h), 0);
end $$;

-- the row's heat comes from the caller, which reads it for all its rows at once
select pg_temp.patch_fn('app.sl_row_pre2320(leads, uuid)', $o$'claim', app.sl_claim_json(l.id, p_by), 'priority', app.sl_priority(l),
    'hot', l.handled_at is null and l.status in ('new', 'contacted', 'qualified') and l.created_at > now() - make_interval(hours => (app.sl_settings()).hot_hours),
$o$, $n$'claim', app.sl_claim_json(l.id, p_by),
$n$);
create function app.lead_heat_rows(p_ids uuid[]) returns table (lead_id uuid, j jsonb)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return query select x, jsonb_build_object('priority', coalesce(h.heat, 0), 'hot', coalesce(h.hot, false), 'live', coalesce(h.live, false), 'reasons', coalesce(h.reasons, '[]'::jsonb))
                 from unnest(p_ids) x left join app.lead_heat(coalesce(p_ids, '{}')) h on h.lead_id = x;
end $$;
select pg_temp.patch_fn('app.sales_lead_pre2330(uuid, jsonb)', 'return app.sl_row(l, p_by) || jsonb_build_object(', 'return app.sl_row(l, p_by) || (select h.j from app.lead_heat_rows(array[l.id]) h) || jsonb_build_object(');
select pg_temp.patch_fn('app.sales_leads_pre1152(uuid, jsonb)', $o$select b.r, b.src, app.sl_priority(b.r) pr, (b.r).created_at at from$o$, $n$select b.r, b.src, (b.r).created_at at from$n$);
select pg_temp.patch_fn('app.sales_leads_pre1152(uuid, jsonb)', $o$  ), pg as (
    select f.r, f.pr, f.at from f
     order by case when v_sort = 'priority' then f.pr end desc nulls last,$o$, $n$  ), h as (
    select x.lead_id, x.heat from app.lead_heat(case when v_sort = 'priority' then coalesce((select array_agg((f.r).id) from f), '{}') else '{}' end) x
  ), pg as (
    select f.r, coalesce(h.heat, 0) pr, f.at from f left join h on h.lead_id = (f.r).id
     order by case when v_sort = 'priority' then coalesce(h.heat, 0) end desc nulls last,$n$);
select pg_temp.patch_fn('app.sales_leads_pre1152(uuid, jsonb)', $o$jsonb_agg(app.sl_row(pg.r, p_by) order by$o$, $n$jsonb_agg(app.sl_row(pg.r, p_by) || hr.j order by$n$);
select pg_temp.patch_fn('app.sales_leads_pre1152(uuid, jsonb)', $o$pg.at desc, (pg.r).id desc) from pg), '[]'::jsonb),$o$,
  $n$pg.at desc, (pg.r).id desc) from pg join app.lead_heat_rows((select array_agg((p2.r).id) from pg p2)) hr on hr.lead_id = (pg.r).id), '[]'::jsonb),$n$);

-- ================================================================ the alert
-- the leads that were hot at the last look: when each turned hot, whether an alert is still owed, and what the row said
create table app.lead_hot (
  lead_id uuid primary key references leads (id) on delete cascade,
  hot_at timestamptz not null,
  seen_at timestamptz not null,
  alerted_at timestamptz,
  due boolean not null default false,
  sig text not null
);
alter table app.lead_hot enable row level security;
create policy admin_all on app.lead_hot to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on app.lead_hot from public, anon, authenticated;
-- when app.job_lead_hot last ran: a lead turned hot if it was not hot at that look, however long ago the look was
create table app.lead_hot_run (id boolean primary key default true check (id), ran_at timestamptz not null);
alter table app.lead_hot_run enable row level security;
create policy admin_all on app.lead_hot_run to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on app.lead_hot_run from public, anon, authenticated;

-- on shift, for a lead alert: in the portal in the last minutes (the "on duty" of the alert rules), clocked in, or inside the Sales hours they set
create function app.lead_on_shift(p_user uuid, p_now timestamptz default now()) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return exists (select 1 from chat_staff_prefs c where c.user_id = p_user and c.last_seen_at > p_now - make_interval(mins => (select x.chat_shift_minutes from app.settings_now() x)))
      or app.location_on_shift(p_user, p_now) or app.swm_on_shift(p_user, p_now);
end $$;

-- Did this person already get an alert about this customer just now (new lead, request, chat, message, unanswered, hot visitor, another of their leads)?
create function app.lead_told(p_user uuid, p_lead uuid, p_now timestamptz default now()) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_from timestamptz := p_now - make_interval(mins => (app.sl_settings()).hot_recent_minutes);
  v_ids uuid[];
  l leads;
begin
  if not exists (select 1 from notifications n where n.user_id = p_user and n.created_at > v_from and n.entity_id is not null) then return false; end if;
  select * into l from leads x where x.id = p_lead;
  with r as (select x.id from renters x where lower(btrim(coalesce(x.email, ''))) = nullif(lower(btrim(l.email)), '') or app.phone_e164(x.mobile) = app.phone_e164(l.phone)),
  c as (select x.id, x.visitor_id from chat_conversations x where x.lead_id = l.id or x.number = l.payload ->> 'chat' or x.id::text = l.payload ->> 'chat_id'
           or x.renter_id in (select r.id from r) or (x.last_message_at > p_now - interval '1 day' and lower(btrim(x.email)) = lower(btrim(l.email)))),
  k as (select x.id, x.visitor_id from contact_captures x where x.lead_id = l.id)
  select array_agg(z.id) into v_ids from (
    select l.id union select x.id from leads x where lower(x.email) = lower(l.email) or app.phone_key(x.phone) = app.phone_key(l.phone)
    union select b.id from bookings b where b.renter_id in (select r.id from r)
    union select c.id from c union select c.visitor_id from c union select k.id from k union select k.visitor_id from k
    union select s.visitor_id from visitor_sessions s where lower(s.known_email) = lower(btrim(l.email)) or s.renter_id in (select r.id from r)
    union select t.id from phone_threads t where t.number = app.phone_e164(l.phone) or t.lead_id = l.id
    union select m.id from messages m where m.direction = 'inbound' and m.occurred_at > v_from
                                        and (m.renter_id in (select r.id from r) or (m.channel = 'email' and lower(m.from_address) = lower(btrim(l.email))))
    union select a.id from phone_activity a join phone_threads t on t.id = a.thread_id where a.started_at > v_from and t.number = app.phone_e164(l.phone)) z;
  return exists (select 1 from notifications n where n.user_id = p_user and n.created_at > v_from and n.entity_id = any (v_ids));
end $$;

-- Who hears that a lead turned hot. {to: [ids], who: holder | sales | admin}, or {wait: true} while it is not open to Sales yet:
-- a new lead goes to the salaried staff, then the managers, then Sales (REQ-773, app.job_lead_waves), and a request to book opens to Sales later.
create function app.lead_hot_to(l leads, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_holder uuid := coalesce(app.lead_holder(l.id), app.person_handler(null, l.email, l.phone, l.id));
  v_to uuid[];
  v_wait boolean;
begin
  -- customer service or Fleet are on a call with them right now
  if exists (select 1 from lead_holds h where h.lead_id = l.id and h.expires_at > p_now) then return '{"wait": true}'; end if;
  if v_holder is not null and app.sl_may(v_holder) and not app.staff_is_test(v_holder) and app.lead_on_shift(v_holder, p_now)
     -- the alert itself would leave them out (app.staff_alert_users): then the others hear it, so somebody always does
     and exists (select 1 from app.staff_alert_users('lead_hot', jsonb_build_object('to', jsonb_build_array(v_holder), 'lead_id', l.id))) then
    return jsonb_build_object('to', array[v_holder], 'who', 'holder');
  end if;
  -- a lead somebody claimed, or an Admin gave to one person, cannot be taken by the others: only an Admin can move it
  if not (exists (select 1 from lead_claims c where c.lead_id = l.id and c.expires_at > p_now) or (l.admin_assigned_at is not null and l.assigned_to is not null)) then
    select array_agg(x.id) filter (where x.sees and not x.waits), bool_or(x.waits or (not x.sees and l.created_at > p_now - interval '17 minutes')) into v_to, v_wait
      from (select u.id, app.sl_sees(u.id, l) sees, l.created_at > p_now - interval '17 minutes' and v_holder is null
                     or exists (select 1 from renters r join bookings b on b.renter_id = r.id and b.status = 'requested'
                                 where (lower(btrim(coalesce(r.email, ''))) = nullif(lower(btrim(l.email)), '') or app.phone_e164(r.mobile) = app.phone_e164(l.phone)) and app.request_sales_waits(b.id, u.id)) waits
              from users u join staff_profiles sp on sp.user_id = u.id and sp.staff_type = 'va' and sp.is_active
             where u.status = 'active' and u.id is distinct from v_holder and app.user_va_has(u.id, 'sales') and not app.user_is_admin(u.id) and not app.staff_is_test(u.id)
               and not coalesce(sp.lead_generator, false) and app.staff_leads_ok(u.id) and app.lead_on_shift(u.id, p_now)) x;
    if cardinality(v_to) > 0 then return jsonb_build_object('to', v_to, 'who', 'sales'); end if;
    if v_wait then return '{"wait": true}'; end if;
  end if;
  return jsonb_build_object('who', 'admin', 'to', coalesce((select array_agg(u.id) from users u where u.status = 'active' and not app.staff_is_test(u.id)
                                                               and exists (select 1 from user_roles r where r.user_id = u.id and r.role::text = 'admin')), '{}'));
end $$;

-- Every minute, after app.job_lead_waves. Screens that show leads read again only when a lead turned hot, went cold or its reasons changed.
create function app.job_lead_hot(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s sales_lead_settings := app.sl_settings();
  -- a page reload is not a new visit. Counted from the last run: after the job stood still, a lead that was hot then is not new
  v_gap timestamptz := least(p_now, (select x.ran_at from app.lead_hot_run x)) - interval '3 minutes';
  v_open boolean := app.r49_business_hours(p_now);
  v_heats integer[];
  v_ids uuid[];
  v_sigs text[];
  v_whys text[];
  v_changed boolean;
  r record;
  v_to jsonb;
  n integer := 0;
begin
  select coalesce(array_agg(h.lead_id), '{}'), coalesce(array_agg((select string_agg((x ->> 'code') || coalesce(substring(x ->> 'label' from ': .*$'), ''), ',' order by x ->> 'code') from jsonb_array_elements(h.reasons) x)), '{}'),
         coalesce(array_agg((select string_agg(x ->> 'label', '. ' order by i) from jsonb_array_elements(h.reasons) with ordinality t(x, i) where i <= 3)), '{}'), coalesce(array_agg(h.heat), '{}')
    into v_ids, v_sigs, v_whys, v_heats from app.lead_heat(null, p_now) h where h.hot;
  v_changed := exists (select 1 from unnest(v_ids, v_sigs) w(id, sig) left join app.lead_hot k on k.lead_id = w.id where k.sig is distinct from w.sig)
            or exists (select 1 from app.lead_hot k where k.sig <> '' and k.lead_id <> all (v_ids));
  insert into app.lead_hot as k (lead_id, hot_at, seen_at, due, sig) select w.id, p_now, p_now, true, w.sig from unnest(v_ids, v_sigs) w(id, sig)
  on conflict (lead_id) do update set seen_at = p_now, sig = excluded.sig,
    hot_at = case when k.seen_at < v_gap then p_now else k.hot_at end,
    due = case when k.seen_at < v_gap then coalesce(k.alerted_at <= p_now - make_interval(mins => s.hot_alert_minutes), true) else k.due end;
  insert into app.lead_hot_run (ran_at) values (p_now) on conflict (id) do update set ran_at = excluded.ran_at;
  update app.lead_hot k set sig = '' where k.sig <> '' and k.lead_id <> all (v_ids);
  if v_changed then perform app.live_add(array['staff:leads']); end if;
  for r in select l as l, k.hot_at, v_whys[array_position(v_ids, l.id)] why from app.lead_hot k join leads l on l.id = k.lead_id where k.due and k.seen_at = p_now and app.sl_listed(l)
              -- hot only for its pickup day (under the "now" band): many turn hot at midnight, so they stay due until business hours
              and (v_open or v_heats[array_position(v_ids, l.id)] >= 300) order by k.hot_at loop
    exit when n >= 20;   -- the rest in the next minute
    v_to := app.lead_hot_to(r.l, p_now);
    continue when v_to ? 'wait';
    if app.staff_alert('lead_hot', 'lead', (r.l).id, to_char(r.hot_at at time zone 'UTC', 'YYYYMMDDHH24MI'),
         'Hot lead: ' || coalesce(nullif(btrim((r.l).name), ''), 'no name yet'),
         r.why || '.'
           || case when v_to ->> 'who' = 'sales' and jsonb_array_length(v_to -> 'to') > 1 then ' Sent to Sales on shift.' else '' end,
         -- for Sales on shift it goes to the phone at once, as every lead alert; for the Admins (nobody is on shift) it keeps their quiet hours
         jsonb_build_object('lead_id', (r.l).id, 'to', v_to -> 'to', 'topic', case when v_to ->> 'who' = 'admin' then 'visitors' else 'leads' end,
                            'path_admin', '/admin/sales-leads/' || (r.l).id, 'path_staff', '/staff/sales-leads/' || (r.l).id)) is not null then n := n + 1; end if;
    update app.lead_hot k set due = false, alerted_at = p_now where k.lead_id = (r.l).id;
  end loop;
  return n;
end $$;

-- the people were chosen when the lead turned hot; here only who is told already is left out, after the notices of the same minute were made
-- (added at the top of the body: 7554 already put its own branch before the return)
select pg_temp.patch_fn('app.staff_alert_users(text, jsonb)', $o$AS $function$
begin
$o$, $n$AS $function$
begin
  if p_rule = 'lead_hot' then
    return query select u.id, case when app.user_is_admin(u.id) then 'staff_admin' else 'staff_va_' || coalesce(sp.va_function::text, 'sales') end
                   from users u left join staff_profiles sp on sp.user_id = u.id
                  where u.status = 'active' and u.id::text in (select jsonb_array_elements_text(case when jsonb_typeof(p -> 'to') = 'array' then p -> 'to' else '[]'::jsonb end))
                    and not app.staff_is_test(u.id) and app.staff_leads_ok(u.id) and not app.lead_told(u.id, (p ->> 'lead_id')::uuid);
    return;
  end if;
$n$);
-- and the other way round: "Hot visitor" does not repeat the "Hot lead" the same person got a moment ago about the same customer
select pg_temp.patch_fn('app.lead_alert_users(text, jsonb)', $o$             else x.audience = 'staff_admin' or x.user_id = v_holder or app.user_va_has(x.user_id, 'cs', 'fleet', 'finance') or not app.user_va_has(x.user_id, 'sales') end;$o$,
$n$             else x.audience = 'staff_admin' or x.user_id = v_holder or app.user_va_has(x.user_id, 'cs', 'fleet', 'finance') or not app.user_va_has(x.user_id, 'sales') end)
       and not (p_code = 'staff_hot_visitor' and exists (
             select 1 from notifications n join app_events e on e.id = n.event_id and e.payload ->> 'rule' = 'lead_hot' join leads l on l.id = n.entity_id
               join visitor_sessions s on s.id::text = p ->> 'session_id' left join renters r on r.id = s.renter_id
              where n.user_id = x.user_id and n.created_at > now() - make_interval(mins => (app.sl_settings()).hot_recent_minutes)
                and (lower(l.email) in (lower(s.known_email), lower(r.email)) or app.phone_e164(l.phone) = app.phone_e164(r.mobile)
                     or exists (select 1 from chat_conversations c where c.lead_id = l.id and c.visitor_id = s.visitor_id)
                     or exists (select 1 from contact_captures c where c.lead_id = l.id and c.visitor_id = s.visitor_id))));$n$);
select pg_temp.patch_fn('app.lead_alert_users(text, jsonb)', $o$where p_code not in ('staff_lead_new', 'staff_owner_lead_new')
        or case$o$, $n$where (p_code not in ('staff_lead_new', 'staff_owner_lead_new')
        or case$n$);
-- a lead notice: a suspended or academy-locked person gets none (app.lead_notice_fence)
select pg_temp.patch_fn('app.lead_notice_code(text)', $o$'staff_hot_visitor', 'visitor_signal',$o$, $n$'staff_hot_visitor', 'lead_hot', 'visitor_signal',$n$);

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort, pref_type) values
  ('lead_hot', 'A lead turned hot', 'Leads', '{assigned,on_duty:sales}', 'normal', 'leads', true, false,
   '7556 (REQ-1337): to the salesperson who has the lead if they are on shift, else Sales on shift, else the Admins. How often: Settings, Sales.', 13, 'staff_leads')
on conflict (rule) do nothing;

-- ================================================================ the two settings (Settings, Sales)
select pg_temp.patch_fn('app.sales_lead_settings_save(uuid, jsonb)', $o$         hot_hours = $o$, $n$         hot_recent_minutes = coalesce(nullif(p ->> 'hot_recent_minutes', '')::integer, hot_recent_minutes),
         hot_alert_minutes = coalesce(nullif(p ->> 'hot_alert_minutes', '')::integer, hot_alert_minutes),
         hot_hours = $n$);
select pg_temp.patch_fn('app.sales_lead_settings_read(uuid, jsonb)', $o$'hot_hours', s.hot_hours,$o$, $n$'hot_hours', s.hot_hours, 'hot_recent_minutes', s.hot_recent_minutes, 'hot_alert_minutes', s.hot_alert_minutes,$n$);

do $$
declare f regprocedure;
begin
  foreach f in array array['app.heat_span(timestamptz, timestamptz)', 'app.lead_heat(uuid[], timestamptz)', 'app.lead_heat_rows(uuid[])', 'app.lead_on_shift(uuid, timestamptz)',
      'app.lead_told(uuid, uuid, timestamptz)', 'app.lead_hot_to(leads, timestamptz)', 'app.job_lead_hot(timestamptz)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

alter table sales_lead_settings
  add column hot_recent_minutes integer not null default 30 check (hot_recent_minutes between 5 and 240),
  add column hot_alert_minutes integer not null default 120 check (hot_alert_minutes between 5 and 1440);
