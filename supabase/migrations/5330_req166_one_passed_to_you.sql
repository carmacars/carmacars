-- REQ-166 follow-up (review): the on-duty hand-off "Passed to you" is also one per request (grouped like the Admin alert: by event_id, else same title and code within 10 minutes), and notifications.event_id gets an index for the group lookups.
-- Only app.job_staff_alerts changes against 5300: the group is found before the hand-off and all three dedupe keys use its first notification.
create index if not exists notifications_event_id_idx on notifications (event_id) where event_id is not null;
create or replace function app.job_staff_alerts(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings(app.local_date(p_now));
  r record;
  v_hour integer := app.local_hour(p_now);
  v_day text := app.local_date(p_now)::text;
  v_today date := app.local_date(p_now);
  n_late integer := 0; n_offer integer := 0; n_esc integer := 0; n_brief integer := 0; n_more integer := 0;
  v_p integer; v_r integer; v_o integer; v_q integer; v_money bigint; v_cnt integer; v_made integer; v_urgent integer;
  v_next uuid; v_fns text[]; v_a integer; v_b integer; v_first timestamptz;
  bk bookings; v_grp uuid; v_names text[];
begin
  -- field jobs 15 minutes past their time and not started
  for r in select j.* from field_jobs j where j.status in ('scheduled', 'acknowledged') and j.scheduled_at < p_now - interval '15 minutes' and j.scheduled_at > p_now - interval '1 day' loop
    if app.staff_alert('job_late', 'field_job', r.id, 'late', 'Job running late: ' || replace(r.kind, '_', ' ') || coalesce(', ' || app.vehicle_name(r.vehicle_id), ''),
         'Was due ' || app.fmt_at(r.scheduled_at) || ' and has not started.', jsonb_build_object('assigned_to', r.assigned_to, 'job_kind', r.kind, 'path_admin', '/admin/staff', 'path_staff', '/staff/field')) is not null then n_late := n_late + 1; end if;
  end loop;
  -- offers that expire within the hour and are unanswered
  for bk in select b.* from bookings b where b.status = 'offered' and b.offer_expires_at > p_now and b.offer_expires_at <= p_now + interval '1 hour' and not coalesce(b.is_placeholder, false) loop
    if app.sa_booking_ok(bk) and app.staff_alert('offer_expiring', 'booking', bk.id, to_char(bk.offer_expires_at, 'YYYYMMDDHH24MI'), 'Offer expires within the hour: ' || app.sa_booking_line(bk),
         'Expires ' || app.fmt_at(bk.offer_expires_at), app.sa_booking_paths(bk) || jsonb_build_object('call', app.sa_phone(bk))) is not null then n_offer := n_offer + 1; end if;
  end loop;
  -- an urgent alert nobody opened: the next person on duty, then the Admins (a snooze holds it)
  if s.alert_escalate_enabled then
    for r in select n.id, n.title, n.body, n.code, n.user_id, u.full_name, coalesce(n.snoozed_until, n.created_at) since, e.payload, n.event_id, n.created_at, e.entity ent, e.entity_id ent_id
               from notifications n join users u on u.id = n.user_id left join app_events e on e.id = n.event_id
              where n.code in ('staff_alert_urgent', 'staff_lead_new', 'staff_owner_lead_new', 'staff_request_unfinished', 'staff_hot_visitor') and n.read_at is null
                and coalesce(e.payload ->> 'rule', '') not in ('escalation', 'escalation_duty')
                and coalesce(n.snoozed_until, n.created_at) < p_now - make_interval(mins => s.alert_escalate_minutes) and n.created_at > p_now - interval '1 day'
                and not app.user_is_admin(n.user_id) and not app.staff_is_test(n.user_id)
                -- REQ-166: one request goes to several people; once any of them opened it, none of it escalates
                and not exists (select 1 from notifications g where g.read_at is not null and g.code = n.code
                                  and ((n.event_id is not null and g.event_id = n.event_id)
                                    or (n.event_id is null and g.title = n.title and abs(extract(epoch from g.created_at - n.created_at)) < 600)))
                -- and none once the request was answered (it is no longer waiting for an offer)
                and not (coalesce(e.payload ->> 'rule', '') = 'booking_requested' and e.entity = 'booking'
                         and exists (select 1 from bookings b where b.id = e.entity_id and b.status <> 'requested')) loop
      -- REQ-166: one "Not opened" alert for the whole request, naming everyone it went to, found first so the hand-off and the Admin alert both dedupe on the first notification of the group
      select (array_agg(g.id order by g.created_at, g.id))[1], array_agg(distinct u2.full_name order by u2.full_name) into v_grp, v_names
        from notifications g join users u2 on u2.id = g.user_id
       where g.code = r.code and not app.user_is_admin(g.user_id) and not app.staff_is_test(g.user_id)
         and ((r.event_id is not null and g.event_id = r.event_id)
           or (r.event_id is null and g.title = r.title and abs(extract(epoch from g.created_at - r.created_at)) < 600));
      if not exists (select 1 from app_events x where x.dedupe_key in ('staff_alert_urgent:' || coalesce(v_grp, r.id) || ':escalation_duty:esc1', 'staff_alert_urgent:' || coalesce(v_grp, r.id) || ':escalation:esc')) then
        select array_agg(split_part(w, ':', 2)) into v_fns from staff_alert_rules x, unnest(x.who) w
         where x.rule = coalesce(r.payload ->> 'rule', r.code) and w like '%on_duty:%';
        select u.id into v_next from users u join staff_profiles sp on sp.user_id = u.id and sp.is_active and sp.staff_type = 'va'
          join chat_staff_prefs cp on cp.user_id = u.id and cp.last_seen_at > p_now - make_interval(mins => s.chat_shift_minutes)
         where u.status = 'active' and u.id <> r.user_id and not app.staff_is_test(u.id) and not app.user_is_admin(u.id)
           and (sp.va_function::text = any (coalesce(v_fns, '{}')) or exists (select 1 from unnest(sp.cover_functions) c where c::text = any (coalesce(v_fns, '{}'))))
         order by cp.last_seen_at desc limit 1;
        if v_next is not null then
          if app.staff_alert('escalation_duty', 'notification', coalesce(v_grp, r.id), 'esc1', 'Passed to you: ' || r.title,
               format('%s did not open it in %s minutes. %s', r.full_name, s.alert_escalate_minutes, coalesce(r.body, '')),
               jsonb_build_object('assigned_to', v_next, 'path_admin', r.payload ->> 'path_admin', 'path_staff', r.payload ->> 'path_staff', 'call', r.payload ->> 'call')) is not null then n_esc := n_esc + 1; end if;
          continue;
        end if;
      elsif not exists (select 1 from app_events x where x.dedupe_key = 'staff_alert_urgent:' || coalesce(v_grp, r.id) || ':escalation:esc')
            and r.since < p_now - make_interval(mins => 2 * s.alert_escalate_minutes) then
        null;  -- passed on once and still not opened: the Admins below
      else
        continue;
      end if;
      if app.staff_alert('escalation', 'notification', coalesce(v_grp, r.id), 'esc', 'Not opened: ' || r.title,
           format('Sent to %s and not opened. %s',
                  case when coalesce(cardinality(v_names), 0) < 2 then r.full_name
                       else array_to_string(v_names[1:cardinality(v_names) - 1], ', ') || ' and ' || v_names[cardinality(v_names)] end,
                  coalesce(r.body, '')),
           jsonb_build_object('path_admin', r.payload ->> 'path_admin', 'call', r.payload ->> 'call')) is not null then n_esc := n_esc + 1; end if;
    end loop;
  end if;
  -- the morning brief (each person's own) and the evening wrap
  if s.alert_brief_enabled and v_hour in (8, 21) then
    select count(*) filter (where b.status = 'confirmed' and app.local_date(b.pickup_at) = v_today),
           count(*) filter (where b.status = 'on_rent' and app.local_date(b.return_at) = v_today),
           count(*) filter (where b.status = 'on_rent' and b.return_at < p_now),
           count(*) filter (where b.status = 'requested'),
           count(*) filter (where app.local_date(b.created_at) = v_today)
      into v_p, v_r, v_o, v_q, v_made from bookings b where not coalesce(b.is_placeholder, false) and b.booking_type <> 'owner' and not coalesce(app.booking_is_test(b.id), false);
    if v_hour = 8 then
      if app.staff_alert('morning_brief_admin', 'brief', null, v_day, 'Good morning: ' || v_p || ' pickups, ' || v_r || ' returns today',
           format('%s cars overdue. %s open requests.', v_o, v_q), jsonb_build_object('path_admin', '/admin/bookings')) is not null then n_brief := n_brief + 1; end if;
      for r in select sp.user_id, sp.staff_type, sp.va_function::text fn from staff_profiles sp join users u on u.id = sp.user_id and u.status = 'active'
                where sp.is_active and (sp.staff_type = 'field' or sp.va_function::text in ('cs', 'sales', 'fleet')) and not app.staff_is_test(sp.user_id)
                  and not app.user_is_admin(sp.user_id) loop
        if r.staff_type = 'field' then
          select count(*), min(j.scheduled_at) into v_a, v_first from field_jobs j where j.assigned_to = r.user_id and j.status in ('scheduled', 'acknowledged') and app.local_date(j.scheduled_at) = v_today;
          if v_a = 0 then continue; end if;
          if app.staff_alert('morning_brief_staff', 'brief', r.user_id, v_day, format('Good morning: %s %s today', v_a, case when v_a = 1 then 'job' else 'jobs' end),
               'The first at ' || app.fmt_at(v_first) || '.', jsonb_build_object('assigned_to', r.user_id, 'path_staff', '/staff/field')) is not null then n_brief := n_brief + 1; end if;
        elsif r.fn = 'sales' then
          select count(*) into v_a from leads l where l.assigned_to = r.user_id and l.status in ('new', 'contacted', 'qualified');
          select count(*) into v_b from bookings b join booking_offers o on o.booking_id = b.id and o.status = 'sent' where b.status = 'offered' and o.sent_by = r.user_id;
          if app.staff_alert('morning_brief_staff', 'brief', r.user_id, v_day, format('Good morning: %s open leads are yours', v_a),
               format('%s of your offers wait for an answer. %s new requests.', v_b, v_q), jsonb_build_object('assigned_to', r.user_id, 'path_staff', '/staff/leads')) is not null then n_brief := n_brief + 1; end if;
        elsif r.fn = 'cs' then
          select count(*) into v_a from chat_conversations c where c.status = 'waiting' and c.closed_at is null;
          select count(*) into v_b from tasks t where t.assigned_to = r.user_id and t.status in ('open', 'in_progress');
          if app.staff_alert('morning_brief_staff', 'brief', r.user_id, v_day, format('Good morning: %s open requests', v_q),
               format('%s chats waiting for a person. %s tasks are yours.', v_a, v_b), jsonb_build_object('assigned_to', r.user_id, 'path_staff', '/staff')) is not null then n_brief := n_brief + 1; end if;
        else
          if app.staff_alert('morning_brief_staff', 'brief', r.user_id, v_day, format('Good morning: %s pickups, %s returns today', v_p, v_r),
               format('%s cars overdue.', v_o), jsonb_build_object('assigned_to', r.user_id, 'path_staff', '/staff/fleet')) is not null then n_brief := n_brief + 1; end if;
        end if;
      end loop;
    else
      select coalesce(sum(p.amount_cents), 0), count(*) into v_money, v_cnt from payments p
       where p.status = 'succeeded' and p.kind in ('charge', 'capture') and app.local_date(p.created_at) = v_today;
      select count(*) into v_urgent from tasks t where t.status in ('open', 'in_progress') and t.priority = 'urgent';
      if app.staff_alert('evening_wrap', 'brief', null, v_day, 'Evening wrap: ' || app.fmt_money(v_money) || ' in, ' || v_made || ' bookings made',
           format('%s overdue cars. %s urgent tasks open.', v_o, v_urgent), jsonb_build_object('path_admin', '/admin/overview')) is not null then n_brief := n_brief + 1; end if;
      perform app.staff_alert('cash_summary', 'brief', null, v_day, 'Cash today: ' || app.fmt_money(v_money), v_cnt || ' payments received', jsonb_build_object('path_admin', '/admin/payments'));
    end if;
  end if;
  -- the checks of 0465 (documents before pickup, insurer claims, Sales hours, wins)
  n_more := app.sa_scheduled(p_now);
  delete from sign_in_events where at < p_now - interval '90 days';
  return format('late jobs %s, offers %s, escalated %s, briefs %s, checks %s', n_late, n_offer, n_esc, n_brief, n_more);
end $$;
