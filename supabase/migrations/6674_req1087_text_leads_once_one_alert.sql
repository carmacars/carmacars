-- 6674 (REQ-1087, Dec 12): after 4y went live the text-lead job (6649) made 5 more junk leads and Abbas saw repeated alerts.
-- Causes: closing a lead let EARLIER texts of the same thread become new leads; a reply sent natively from Quo (quo_user_id, no
-- sent_by) did not count as staff answering; the job looked back 7 days. Now (Abbas Dec 12: a conversation makes a new lead
-- whenever a newer customer text goes unanswered): one OPEN lead per conversation at a time; a lead takes every text of its
-- thread up to then, so a text that already had its lead never makes another; after that lead is closed a NEW unanswered text
-- makes a fresh lead, from the newest text; the job looks back 1 day only; a human reply from Quo counts; a staff text or
-- call in the hour before, or any after, means staff are in the conversation.
-- Alerts: a text lead makes no individual alert (it is in the Leads list, like a missed call); one new request makes ONE alert:
-- the booking_requested alert of 5102 duplicated staff_booking_request_new (customer service, fleet, finance; Sales after the wait).
-- Recipients: the "Not opened" alert listed every person it went to, and "Passed to you" named the one who did not open it. 6413
-- fixed only the lead alert text; this escalation (app.job_staff_alerts, 5330) was a second code path. Now it says "Sent to All Sales"
-- (or All Customer service, All staff) from the group's staff functions, never the names; one person alone keeps their name.
-- Also (15:57): the waiting-for-an-answer list clears on any later call that connected; a lead alert masks the number.
-- SCHEMA_MARKER 6674. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6674: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create or replace function app.sales_leads_sync(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  n integer := app.sales_leads_sync_pre6630(p_now);
  r record;
  v_lead uuid;
begin
  for r in
    select distinct on (a.thread_id) a.id, a.started_at, a.body, t.id thread_id, t.number, t.name, t.renter_id
      from phone_activity a join phone_threads t on t.id = a.thread_id
     where a.kind = 'text' and a.direction = 'in' and a.lead_id is null and nullif(btrim(coalesce(a.body, '')), '') is not null
       and a.started_at > p_now - interval '1 day' and a.started_at <= p_now - interval '15 minutes'
       and t.staff_user_id is null and t.owner_id is null and t.match_kind in ('unknown', 'lead', 'renter')
       and not t.automated and t.opted_out_at is null and nullif(btrim(t.number), '') is not null
       and not app.sender_is_automated(t.number, a.body)
       and length(btrim(a.body)) >= 15 and array_length(regexp_split_to_array(btrim(a.body), '\s+'), 1) >= 3
       and not exists (select 1 from phone_activity o where o.thread_id = a.thread_id and o.started_at > a.started_at
                          and ((o.kind = 'text' and o.direction = 'out' and (o.sent_by is not null or o.quo_user_id is not null)) or (o.kind = 'call' and o.direction = 'out')
                               or (o.kind = 'call' and o.direction = 'in' and not coalesce(o.missed, false))))
       and not exists (select 1 from phone_activity o where o.thread_id = a.thread_id and o.started_at between a.started_at - interval '1 hour' and a.started_at
                          and ((o.kind = 'text' and o.direction = 'out' and (o.sent_by is not null or o.quo_user_id is not null)) or (o.kind = 'call' and o.direction = 'out')))
       and not exists (select 1 from bookings b join renters rn on rn.id = b.renter_id
                        where (b.renter_id = t.renter_id or app.phone_e164(rn.mobile) = app.phone_e164(t.number))
                          and (b.status::text in ('requested', 'offered', 'offer_sent', 'approved', 'confirmed', 'on_rent')
                               or greatest(b.pickup_at, coalesce(b.return_at, b.pickup_at)) > p_now - interval '21 days'))
       and not exists (select 1 from owners o where app.phone_e164(o.phone) = app.phone_e164(t.number))
       and not exists (select 1 from partners p where app.phone_e164(p.phone) = app.phone_e164(t.number))
       and not exists (select 1 from users u where app.phone_e164(u.phone) = app.phone_e164(t.number) and exists (select 1 from user_roles ur where ur.user_id = u.id and ur.role in ('va', 'field', 'admin')))
       and not exists (select 1 from leads x where app.phone_e164(x.phone) = app.phone_e164(t.number) and x.handled_at is null and x.status in ('new', 'contacted', 'qualified'))
     order by a.thread_id, a.started_at desc limit 200
  loop
    insert into leads (kind, name, phone, message, payload, source, status)
    values ('contact', nullif(btrim(coalesce(r.name, '')), ''), r.number,
            format('Text on %s: %s', to_char(r.started_at at time zone 'America/Toronto', 'Mon FMDD "at" FMHH12:MI am'), left(btrim(r.body), 500)),
            jsonb_build_object('form', 'text_in', 'activity_id', r.id, 'thread_id', r.thread_id, 'renter_id', r.renter_id), 'text_in', 'new')
    returning id into v_lead;
    -- every earlier text of the thread belongs to this lead, so closing it never lets an old text make another
    update phone_activity set lead_id = v_lead where thread_id = r.thread_id and kind = 'text' and direction = 'in' and lead_id is null and started_at <= p_now - interval '15 minutes';
    n := n + 1;
  end loop;
  return n;
end $$;

alter function app.lead_alert_lead(leads, text, leads) rename to lead_alert_lead_pre6674;
create function app.lead_alert_lead(l leads, p_op text, o leads) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if l.source = 'text_in' then return; end if;
  perform app.lead_alert_lead_pre6674(l, p_op, o);
end $$;
select pg_temp.copy_grants('app.lead_alert_lead(leads, text, leads)'::regprocedure, 'app.lead_alert_lead_pre6674(leads, text, leads)'::regprocedure);

-- one request, one alert: the full alert (staff_booking_request_new) stays, the duplicate rule alert goes quiet
create or replace function app.booking_requested_alert() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return null;
end $$;

-- the group a set of notifications went to, by the staff functions of the people who got it
create function app.escalation_group_label(p_code text, p_event bigint, p_title text, p_at timestamptz) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when count(distinct f) = 1 and min(f) = 'sales' then app.audience_label('staff_va_sales')
              when count(distinct f) = 1 and min(f) = 'cs' then app.audience_label('staff_va_cs')
              when count(distinct f) = 1 and min(f) = 'fleet' then app.audience_label('staff_va_fleet')
              when count(distinct f) = 1 and min(f) = 'finance' then app.audience_label('staff_va_finance')
              else app.audience_label('staff') end
    from (select coalesce(sp.va_function::text, 'other') f
            from notifications g left join staff_profiles sp on sp.user_id = g.user_id
           where g.code = p_code and not app.user_is_admin(g.user_id) and not app.staff_is_test(g.user_id)
             and ((p_event is not null and g.event_id = p_event)
               or (p_event is null and g.title = p_title and abs(extract(epoch from g.created_at - p_at)) < 600))) x
$$;
revoke all on function app.escalation_group_label(text, bigint, text, timestamptz) from public, anon, authenticated;
grant execute on function app.escalation_group_label(text, bigint, text, timestamptz) to service_role;

select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure,
  $o$else array_to_string(v_names[1:cardinality(v_names) - 1], ', ') || ' and ' || v_names[cardinality(v_names)] end,$o$,
  $n$else app.escalation_group_label(r.code, r.event_id, r.title, r.created_at) end,$n$);
select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure,
  $o$'Sent to %s and not opened. %s',$o$,
  $n$case when coalesce(r.body, '') like '%Sent to All %' then 'Not opened. %.0s%s' else 'Sent to %s and not opened. %s' end,$n$);
select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure,
  $o$'%s did not open it in %s minutes. %s', r.full_name, s.alert_escalate_minutes,$o$,
  $n$'Not opened in %s minutes. %s', s.alert_escalate_minutes,$n$);

-- Abbas Dec 12 15:57: "Geovanni is waiting for an answer" fired after he had called him and talked. The waiting list
-- (app.unanswered_rows, 6141) cleared only on a later OUTBOUND record; a call that connected (an answered call from the
-- customer, any later call that was not missed) did not clear it. Now any later outbound text or call, or any later call
-- that connected, answers the conversation.
create or replace function app.unanswered_rows(p_now timestamptz default now()) returns table (thread_id uuid, waiting_since timestamptz, kind text, preview text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select t.id, x.at, x.kind, x.preview
    from phone_threads t
    join lateral (select a.started_at at, case when a.kind = 'call' then 'missed_call' else 'text' end kind,
                         case when a.kind = 'call' then coalesce('Voicemail: ' || left(a.voicemail_text, 140), 'Missed call') else left(a.body, 160) end preview
                    from phone_activity a
                   where a.thread_id = t.id and a.direction = 'in' and (a.kind = 'text' or (a.missed and not a.missed_handled))
                   order by a.started_at desc limit 1) x on true
   where t.last_at > p_now - interval '14 days' and t.match_kind <> 'staff' and t.opted_out_at is null and not t.automated
     and x.at > coalesce(t.answered_mark_at, '-infinity'::timestamptz)
     and not exists (select 1 from phone_activity o where o.thread_id = t.id and o.started_at >= x.at
                       and (o.direction = 'out' or (o.kind = 'call' and not coalesce(o.missed, false))))
$$;

-- a lead's alert shows the number masked, like every other alert ("(647) •••-••56"), never the full number
create or replace function app.lead_alert_who(l leads) returns text
language sql stable set search_path = public, app, pg_temp as $$
  select coalesce(nullif(btrim(coalesce(l.name, '')), ''), 'Someone')
         || coalesce(': ' || nullif(concat_ws(', ', nullif(coalesce(app.phone_mask_display(app.phone_e164(l.phone)), l.phone), ''), nullif(l.email, '')), ''), '')
$$;
