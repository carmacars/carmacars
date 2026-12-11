-- 5523 (REQ-684, second half; Dec 4): "if information is left blank for a long time, then that should be the default."
-- A check-in or check-out recorded now with the photos later (0195: details_pending, no photos) that stays blank for
-- program_settings.handover_autofill_hours (24; 0 turns it off) fills itself from the other side, as the Reuse button does
-- (5520): a check-out from its booking's own finished check-in; a check-in from the car's last finished check-out of an earlier
-- booking. app.handover_autofill copies the photo rows (the same files, no licence, signature or selfie), the odometer and
-- the fuel where the report has none, writes "Filled in by itself ..." in the report's notes and a booking event
-- (handover_autofill) as the audit mark, and adds the same line to the open Fleet task. The report stays "details pending":
-- staff still check it and sign, so nothing is closed or charged by the fill. Runs hourly (pg_cron carmacars-handover-autofill).
-- SCHEMA_MARKER 5523.
set local check_function_bodies = off;

alter table program_settings
  add column handover_autofill_hours integer not null default 24 check (handover_autofill_hours between 0 and 720);
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.handover_autofill_hours is 'A check-in or check-out recorded with no photos fills itself from the other side after this many hours; 0 is off (5523)';

do $$
declare
  c record;
  v_kinds text[];
begin
  select conname, pg_get_constraintdef(oid) as def into strict c from pg_constraint
   where conrelid = 'public.booking_events'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%';
  select array_agg(distinct m[1]) into v_kinds from regexp_matches(c.def, '[''{,]([a-z_0-9]+)(?=[''},])', 'g') m;
  select array_agg(distinct x order by x) into v_kinds from unnest(v_kinds || array['handover_autofill']) x;
  execute format('alter table public.booking_events drop constraint %I', c.conname);
  execute format('alter table public.booking_events add constraint booking_events_kind_check check (kind in (%s))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v_kinds) x));
end $$;

create function app.handover_autofill(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_hours integer := coalesce((app.settings()).handover_autofill_hours, 24);
  r record;
  s condition_reports;
  v_note text;
  v_n integer := 0;
begin
  if v_hours <= 0 then return 0; end if;
  for r in
    select c.id, c.kind, c.booking_id, c.vehicle_id, c.odometer_km, c.fuel_pct, c.recorded_now, c.performed_at, b.booking_number, b.status::text bstatus
      from condition_reports c join bookings b on b.id = c.booking_id
     where c.details_pending and c.completed_at is null and b.status::text <> 'cancelled'
       and coalesce((c.recorded_now ->> 'at')::timestamptz, c.performed_at) <= p_now - make_interval(hours => v_hours)
       and not exists (select 1 from condition_report_photos ph where ph.condition_report_id = c.id)
     order by c.performed_at
     limit 200
     for update of c skip locked
  loop
   begin   -- one bad report never stops the others
    if r.kind = 'return' then
      select * into s from condition_reports x
       where x.booking_id = r.booking_id and x.kind = 'pickup' and x.completed_at is not null
       order by x.completed_at desc limit 1;
    else
      select * into s from condition_reports x
       where x.vehicle_id = r.vehicle_id and x.kind = 'return' and x.completed_at is not null and x.booking_id <> r.booking_id
         and x.completed_at < coalesce((r.recorded_now ->> 'at')::timestamptz, r.performed_at)
       order by x.completed_at desc limit 1;
    end if;
    if s.id is null then continue; end if;
    insert into condition_report_photos (condition_report_id, seq, shot, angle, storage_bucket, storage_path, taken_at)
      select r.id, ph.seq, ph.shot, ph.angle, ph.storage_bucket, ph.storage_path, ph.taken_at
        from condition_report_photos ph
       where ph.condition_report_id = s.id and ph.storage_path is not null
         and ph.shot <> 'licence' and ph.shot !~ '^signature' and coalesce(ph.angle, '') <> 'selfie' and ph.damage_id is null
       order by ph.seq limit 40
      on conflict (condition_report_id, seq) do nothing;
    if not found then continue; end if;
    v_note := format('Filled in by itself after %s hours with no photos: %s of %s (%s).', v_hours,
                     case r.kind when 'return' then 'the check-in' else 'the last check-out' end,
                     (select x.booking_number from bookings x where x.id = s.booking_id), to_char(s.completed_at at time zone 'America/Toronto', 'Mon DD HH24:MI'));
    update condition_reports
       set odometer_km = coalesce(odometer_km, s.odometer_km), fuel_pct = coalesce(fuel_pct, s.fuel_pct),
           notes = left(concat_ws(' ', nullif(btrim(coalesce(notes, '')), ''), v_note), 2000)
     where id = r.id;
    update tasks set detail = left(concat_ws(' ', nullif(detail, ''), v_note, 'Check it and sign.'), 1000)
     where dedupe_key = 'handover_details:' || r.id and status in ('open', 'in_progress', 'waiting');
    perform app.log_booking_event(r.booking_id, 'handover_autofill', r.bstatus, r.bstatus, null, v_note, null, 'system',
      jsonb_build_object('condition_report_id', r.id, 'source_report_id', s.id));
    v_n := v_n + 1;
   exception when others then raise warning 'handover autofill of report % failed: %', r.id, sqlerrm;
   end;
  end loop;
  return v_n;
end $$;
revoke all on function app.handover_autofill(timestamptz) from public, anon, authenticated;
grant execute on function app.handover_autofill(timestamptz) to service_role;

create function app.job_handover_autofill() returns integer
language sql security definer set search_path = public, app, pg_temp as $$ select app.handover_autofill(now()) $$;
revoke all on function app.job_handover_autofill() from public, anon, authenticated;
grant execute on function app.job_handover_autofill() to service_role;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not here: handover autofill is not scheduled';
    return;
  end if;
  perform cron.schedule('carmacars-handover-autofill', '27 * * * *', 'select app.job_handover_autofill()');
end $$;
