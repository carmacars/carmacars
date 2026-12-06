-- 6090 (REQ-804): a fleet role does the check-in or check-out for a field staff member.
-- Abbas, Dec 6: "fleet staff, like a VA or an agent, should be able to upload the check-in or check-out photos and do the
-- check-in, check-out process for a field staff member for them."
-- The one-screen handover (app.handover_one_screen) takes an optional on_behalf_of (a field person). The caller must be an
-- Admin or run Fleet. Every gate stays the caller's own (deposit, renter signature, Admin reason, tracker): the work is done
-- as the caller, then credited to the field person. The audit keeps both: condition_reports.entered_by (who typed it in),
-- performed_by (the field person), handover_readings.on_behalf_of, and a booking event naming both. The selfie is the one the
-- field person sent (not taken live by the caller), marked as such instead of "no fresh capture time".

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter table condition_reports add column if not exists entered_by uuid references users (id);
comment on column condition_reports.entered_by is 'Fleet or Admin who entered this report for the field person in performed_by (6090); null when performed_by entered it.';
alter table handover_readings add column if not exists on_behalf_of uuid references users (id);
comment on column handover_readings.on_behalf_of is 'The field person this reading was entered for by recorded_by (6090).';

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort) values
  ('handover_on_behalf', 'Fleet recorded your check-in or check-out', 'Handovers', '{assigned}', 'normal', 'handovers', true, false,
   'Fleet entered the photos you sent. You still get the credit.', 60)
on conflict (rule) do nothing;

-- The field people a fleet role may enter a handover for (active, field function).
create or replace function app.handover_field_people(p_by uuid) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select case when app.user_runs_fleet(p_by)
    then coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.full_name) order by u.full_name)
                     from users u where app.is_field_person(u.id) and u.id <> p_by), '[]'::jsonb)
    else '[]'::jsonb end
$$;
revoke all on function app.handover_field_people(uuid) from public, anon, authenticated;
grant execute on function app.handover_field_people(uuid) to service_role;

create or replace function public.server_handover_field_people(p_user uuid) returns jsonb
language sql security definer set search_path = public, app as $$ select app.handover_field_people(p_user) $$;
revoke all on function public.server_handover_field_people(uuid) from public, anon, authenticated;
grant execute on function public.server_handover_field_people(uuid) to service_role;

alter function app.handover_one_screen(uuid, jsonb) rename to handover_one_screen_pre6090;
create function app.handover_one_screen(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  v_on uuid := nullif(p ->> 'on_behalf_of', '')::uuid;
  v_q jsonb := p - 'on_behalf_of';
  r jsonb;
  v_b bookings;
  v_report uuid;
  v_kind text := p ->> 'kind';
  v_job_to uuid;
  v_actor text := (select full_name from users where id = p_by);
  v_name text;
  v_note text;
begin
  if v_on is null then return app.handover_one_screen_pre6090(p_by, v_q); end if;
  if not app.user_runs_fleet(p_by) then raise exception 'Only an Admin or Fleet records a check-in or check-out for a field person' using errcode = '42501'; end if;
  if v_on = p_by then raise exception 'Pick the field person, not yourself' using errcode = '22023'; end if;
  if not app.is_field_person(v_on) then raise exception 'That person is not active field staff' using errcode = '22023'; end if;
  select * into v_b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if v_b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  -- an open job of this booking that belongs to someone else keeps its owner: the credit never moves from one field person to another
  select x.assigned_to into v_job_to from field_jobs x
   where x.booking_id = v_b.id and x.kind = any (case v_kind when 'pickup' then array['handover', 'delivery'] else array['return_check_in', 'pickup_from_renter'] end)
     and x.status not in ('done', 'cancelled') and x.assigned_to is not null and x.assigned_to <> v_on limit 1;
  if v_job_to is not null then
    raise exception 'That job is assigned to %: pick them, or reassign the job first', coalesce((select full_name from users where id = v_job_to), 'someone else') using errcode = '23514';
  end if;
  v_name := (select full_name from users where id = v_on);
  r := app.handover_one_screen_pre6090(p_by, v_q);
  v_report := nullif(r ->> 'report_id', '')::uuid;
  if v_report is not null then
    -- credit: the field person did the job; the audit keeps who entered it
    -- a report that was already recorded only gets more photos: its credit stays where it was
    update condition_reports set performed_by = v_on, entered_by = p_by,
           notes = left(concat_ws(' ', notes, format('[Entered by %s for %s from the photos and readings they sent]', coalesce(v_actor, 'Fleet'), coalesce(v_name, 'the field person'))), 4000)
     where id = v_report and not coalesce((r ->> 'added')::boolean, false);
    -- an unassigned job the report closed now counts for the field person (field pay counts done jobs by assigned_to)
    update field_jobs set assigned_to = v_on where assigned_to is null and id = (select field_job_id from condition_reports where id = v_report) and not coalesce((r ->> 'added')::boolean, false);
    update condition_report_photos set uploaded_by = v_on
     where condition_report_id = v_report and uploaded_by = p_by
       and storage_path in (select x ->> 'path' from jsonb_array_elements(coalesce(p -> 'photos', '[]'::jsonb)) x);
    if (r ->> 'reading_id') is not null then
      select staff_note into v_note from handover_readings where id = (r ->> 'reading_id')::uuid;
      update handover_readings set on_behalf_of = v_on,
             staff_note = format('Selfie sent by %s, uploaded by %s', coalesce(v_name, 'the field person'), coalesce(v_actor, 'Fleet')),
             selfie_live = false
       where id = (r ->> 'reading_id')::uuid;
      if v_note is not null then
        update condition_reports set notes = replace(notes, '[' || v_note || ']', '') where id = v_report;
      end if;
    end if;
    if not coalesce((r ->> 'added')::boolean, false) then
    perform app.log_booking_event(v_b.id, 'handover_taken', null, null, null,
      format('%s recorded the %s for %s (photos and readings they sent)', coalesce(v_actor, 'Fleet'), case v_kind when 'pickup' then 'check-in (pickup)' else 'check-out (return)' end, coalesce(v_name, 'a field person')),
      p_by, 'staff', jsonb_build_object('kind', v_kind, 'condition_report_id', v_report, 'on_behalf_of', v_on, 'entered_by', p_by));
    perform app.staff_alert('handover_on_behalf', 'condition_reports', v_report, 'to:' || v_on || ':' || v_report,
      format('%s recorded your %s for %s', coalesce(v_actor, 'Fleet'), case v_kind when 'pickup' then 'check-in' else 'check-out' end, v_b.booking_number),
      'The photos and readings you sent are on the report, and the job counts as yours.',
      jsonb_build_object('assigned_to', v_on, 'path_staff', '/staff/bookings/' || v_b.booking_number));
    end if;
  end if;
  return r || jsonb_build_object('on_behalf_of', v_on);
end $$;
select pg_temp.copy_grants('app.handover_one_screen(uuid, jsonb)'::regprocedure, 'app.handover_one_screen_pre6090(uuid, jsonb)'::regprocedure);
revoke all on function app.handover_one_screen_pre6090(uuid, jsonb) from public, anon, authenticated;
