-- 7683 (REQ-1381): a pickup or return that is missing its record, photos or readings is chased by the system.
--   Days 0 and 1: the person who did the handover, one alert and one text a day with every booking of theirs in it.
--   After that: Fleet, one alert a day. Nobody is told twice in a day, and no Admin is told or asked.
--   After 7 days with a reading still missing the To do closes by itself and nothing is charged for that reading; it can
--   still be added from the booking (7630). It stays open while only the photos are missing, while the deposit is still held
--   (an unfinished return keeps the deposit from being given back), and when the pickup or return was never recorded at all.
-- The state is the To dos themselves, so there is no new table. No applied migration is edited. SCHEMA_MARKER 7683.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7683: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, hint, sort) values
  ('handover_unfinished', 'Your pickup or return is missing its record, photos or readings', 'Field work', '{assigned}', 'normal', 'handovers', true,
   'Once a day for two days, to the person who did the handover. Then Fleet is told instead.', 16),
  ('handover_unfinished_fleet', 'Pickups and returns still missing their record, photos or readings', 'Field work', '{fn:fleet}', 'normal', 'handovers', true,
   'Once a day, one alert for all of them, after the person who did the handover was told for two days.', 17)
on conflict (rule) do nothing;

-- who did the handover: the person on its field job, else the person who recorded it. Never an Admin; null leaves it to Fleet.
create function app.handover_person(p_booking uuid, p_kind text) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select x.uid from (
    select j.assigned_to as uid, 0 as ord, j.scheduled_at as at from field_jobs j
     where j.booking_id = p_booking and j.status <> 'cancelled'
       and j.kind = any (case p_kind when 'pickup' then array['handover', 'delivery'] else array['return_check_in', 'pickup_from_renter'] end)
    union all
    select c.performed_by, 1, c.performed_at from condition_reports c where c.booking_id = p_booking and c.kind = p_kind
  ) x join users u on u.id = x.uid and u.status = 'active'
      join staff_profiles sp on sp.user_id = u.id and sp.is_active
   where not app.user_is_admin(u.id)
   order by x.ord, x.at desc nulls last limit 1
$$;

create function app.job_handover_chase(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_day date := app.local_date(p_now);
  v_hour integer := extract(hour from p_now at time zone 'America/Toronto');
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
  v_open constant text[] := array['open', 'in_progress', 'waiting'];
  r record;
  v_people integer := 0; v_fleet integer := 0; v_closed integer := 0;
begin
  if v_hour < 9 or v_hour >= 20 then return jsonb_build_object('skipped', 'outside 9 am to 8 pm'); end if;

  -- a reading nobody gave in 7 days: nothing is charged for it
  update tasks t set status = 'cancelled', completed_at = p_now,
         completion_note = 'The missing reading did not come in 7 days, so nothing is charged for it. It can still be added on the booking.'
    from bookings b
   where b.id = t.booking_id and t.status = any (v_open)
     and (t.task_type = 'return_reading_missing' and t.created_at < p_now - interval '2 days'
            and coalesce(b.checked_in_at, b.return_at) < p_now - interval '7 days'
          or t.task_type = 'handover_details' and t.created_at < p_now - interval '7 days'
            and exists (select 1 from condition_reports c where c.id = t.related_id
                           and case c.kind::text when 'pickup' then b.odometer_out_km is null or b.fuel_out_pct is null
                                                 else b.odometer_in_km is null or b.fuel_in_pct is null end)
            and not exists (select 1 from deposits d where d.booking_id = b.id and d.status in ('held', 'captured')
                               and d.amount_cents > d.applied_cents + d.released_cents));
  get diagnostics v_closed = row_count;

  for r in
    with due as (
      select distinct on (b.id, k.kind) b.booking_number, k.kind, v_day - app.local_date(t.created_at) as days, app.handover_person(b.id, k.kind) as person
        from tasks t
        join bookings b on b.id = t.booking_id and b.booking_type::text <> 'owner' and not coalesce(b.is_placeholder, false)
        left join condition_reports c on t.task_type = 'handover_details' and c.id = t.related_id
        cross join lateral (select case when t.task_type = 'pickup_unrecorded' then 'pickup' else coalesce(c.kind::text, 'return') end as kind) k
       where t.status = any (v_open) and t.task_type in ('handover_details', 'return_reading_missing', 'pickup_unrecorded', 'checkout_needed')
         and t.created_at <= p_now - interval '2 hours'
       order by b.id, k.kind, t.created_at
    )
    select x.to_person as person, count(*) as n,
           -- the newest first, 8 at most: an alert is cut at 240 characters, and the page behind the link lists every one
           array_to_string((array_agg(x.booking_number || ' ' || x.kind order by x.days, x.booking_number))[1:8], ', ')
             || case when count(*) > 8 then format(' and %s more', count(*) - 8) else '' end as list
      from (select d.*, case when d.days <= 1 then d.person end as to_person from due d) x
     -- an old one is said once a week, not every day for ever
     where x.days <= 14 or x.days % 7 = 0
     group by x.to_person
  loop
    if r.person is null then
      if app.staff_alert('handover_unfinished_fleet', 'staff', null, v_day::text,
           format('%s pickup%s or return%s to finish', r.n, case when r.n = 1 then '' else 's' end, case when r.n = 1 then '' else 's' end),
           format('Missing the record, photos or readings: %s', r.list),
           jsonb_build_object('path_staff', '/staff/fleet', 'path_admin', '/admin/field-jobs')) is not null then
        v_fleet := v_fleet + 1;
      end if;
    elsif app.staff_alert('handover_unfinished', 'staff', r.person, v_day::text,
            format('%s pickup%s or return%s of yours to finish', r.n, case when r.n = 1 then '' else 's' end, case when r.n = 1 then '' else 's' end),
            format('Add the photos, odometer and fuel: %s', r.list),
            jsonb_build_object('assigned_to', r.person, 'path_staff', case when app.is_field_person(r.person) then '/staff/field' else '/staff/fleet' end)) is not null then
      v_people := v_people + 1;
      perform app.staff_text(r.person, left(format('CarmaCars: please finish %s (photos, odometer, fuel): %s', r.list,
                v_base || case when app.is_field_person(r.person) then '/staff/field' else '/staff/fleet' end), 480),
              null, 'handover_unfinished', 'handover_unfinished:' || r.person || ':' || v_day);
    end if;
  end loop;
  return jsonb_build_object('people', v_people, 'fleet', v_fleet, 'closed', v_closed);
end $$;

revoke all on function app.handover_person(uuid, text), app.job_handover_chase(timestamptz) from public, anon, authenticated;
grant execute on function app.handover_person(uuid, text), app.job_handover_chase(timestamptz) to service_role;

-- a return whose own To do ended with no reading is not asked a second time
select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
  $o$k.dedupe_key = 'return_reading_missing:' || bk.id and k.status in ('done', 'cancelled'))$o$,
  $n$(k.dedupe_key = 'return_reading_missing:' || bk.id and k.status in ('done', 'cancelled'))
                                   or (k.booking_id = bk.id and k.task_type = 'handover_details' and k.completion_note like 'The missing reading did not come%'
                                       and exists (select 1 from condition_reports c where c.id = k.related_id and c.kind = 'return')))$n$);

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-handover-chase', '52 * * * *', $q$select app.job_handover_chase()$q$);
  end if;
end $$;
