-- 7717 (REQ-1219, REQ-1381): what the reviews of 7630 and 7683 left.
-- 1. On a return older than deposit_auto_max_age_days, a statement nobody asked for (a toll charged by the job) leaves out
--    the km and fuel waiting there: Finance bills or waives them (To do "return charges never billed", at any age).
-- 2. A closed booking: Finance's To do about its readings stays open until what it names is charged or waived.
-- 3. The note after a correction says when a charge waits for its evidence.
-- 4. The alert about one pickup or return opens that booking (field staff: its job), not a home page.
-- No applied migration is edited. SCHEMA_MARKER 7717.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7717: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. an old return: km and fuel wait for Finance
create function app.reading_line_waits(p_booking uuid, p_charge_type text, p_by uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_by is null and p_charge_type in ('mileage_overage', 'fuel', 'recharging', 'fuel_service_fee') and coalesce(app.return_old(p_booking), false)
$$;
revoke all on function app.reading_line_waits(uuid, text, uuid) from public, anon, authenticated;
grant execute on function app.reading_line_waits(uuid, text, uuid) to service_role;

-- the total and the lines of the statement (both places)
select pg_temp.patch_fn('app.issue_booking_statement_pre3270(uuid, uuid, timestamptz)'::regprocedure,
  $o$     and not (v_gate and li.evidence_status is not distinct from 'needs_evidence');$o$,
  $n$     and not (v_gate and li.evidence_status is not distinct from 'needs_evidence')
     and not app.reading_line_waits(p_booking, li.charge_type, p_by);$n$);

-- what is left out is told to Finance (the hourly job tells it only for the last 90 days)
select pg_temp.patch_fn('app.issue_booking_statement_pre3270(uuid, uuid, timestamptz)'::regprocedure,
  $o$  return v_id;$o$,
  $n$  if exists (select 1 from booking_line_items li where li.booking_id = p_booking and li.statement_id is null and li.voided_at is null and li.charged_to_renter and li.amount_cents > 0
               and li.stage in ('check_in', 'after_return', 'on_decline') and app.reading_line_waits(p_booking, li.charge_type, p_by)) then
    perform app.raise_task(p_type => 'recover_charge_review',
        p_title => left(format('Booking %s: return charges never billed', b.booking_number), 200),
        p_detail => 'The return is old, so its km or fuel was left out of the statement that just went out. Bill it (Money, Charge after the rental) or waive it with the reason.',
        p_booking => b.id, p_renter => b.renter_id, p_dedupe => 'recover_charge_review:' || b.id);
  end if;
  return v_id;$n$);

-- only km or fuel is waiting: nothing to issue by itself, and no error for the caller
select pg_temp.patch_fn('app.charge_after_rental_pre3190(uuid, uuid, timestamptz)'::regprocedure,
  $o$    v_stmt := app.issue_booking_statement(p_booking, p_by, p_now);$o$,
  $n$    if exists (select 1 from booking_line_items li where li.booking_id = p_booking and li.statement_id is null and li.voided_at is null and li.charged_to_renter
                 and li.stage in ('check_in', 'after_return', 'on_decline') and app.reading_line_waits(p_booking, li.charge_type, p_by))
       and not exists (select 1 from booking_line_items li where li.booking_id = p_booking and li.statement_id is null and li.voided_at is null and li.charged_to_renter
                 and li.stage in ('check_in', 'after_return', 'on_decline') and not app.reading_line_waits(p_booking, li.charge_type, p_by)
                 and not (coalesce((app.settings()).fee_evidence_gate, true) and li.evidence_status is not distinct from 'needs_evidence')) then
      return jsonb_build_object('statement_id', null, 'settlement', null, 'waiting_for', 'finance');
    end if;
    v_stmt := app.issue_booking_statement(p_booking, p_by, p_now);$n$);

-- ================================================================ 2. a closed booking keeps its To do right; none is raised for it
select pg_temp.patch_fn('app.readings_owed(uuid)'::regprocedure,
  $o$b.status::text <> 'returned' or$o$, $n$b.status::text not in ('returned', 'closed') or$n$);
select pg_temp.patch_fn('app.readings_owed_todo(uuid, text)'::regprocedure,
  $o$  if p_raise = 'no' or ($o$, $n$  if p_raise = 'no' or b.status::text = 'closed' or ($n$);

-- ================================================================ 3. the note
select pg_temp.patch_fn('app.booking_readings_write(uuid, jsonb, uuid, text, boolean)'::regprocedure,
  $o$else 'The hourly job bills the charge a day after the return.' end;$o$,
  $n$when exists (select 1 from booking_line_items li where li.booking_id = b.id and li.voided_at is null and li.statement_id is null and li.amount_cents > 0
                                       and li.assessment_key in ('mileage_overage', 'fuel', 'recharging', 'fuel_service_fee') and li.evidence_status = 'needs_evidence')
                       then 'The charge is billed once its photos are on the booking.'
                     else 'The hourly job bills the charge a day after the return.' end;$n$);

-- ================================================================ 4. where the alert opens
-- one pickup or return: that booking (field staff: their job when it is still open, else Add old photos on it). Several: the list they are on
create function app.handover_chase_path(p_person uuid, p_bookings text[]) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p_person is not null and app.is_field_person(p_person) then coalesce(
                (select '/staff/field/jobs/' || j.id from field_jobs j join bookings b on b.id = j.booking_id
                  where cardinality(p_bookings) = 1 and b.booking_number = p_bookings[1] and j.assigned_to = p_person and j.status not in ('done', 'cancelled')
                    and j.kind in ('handover', 'delivery', 'return_check_in', 'pickup_from_renter') order by j.scheduled_at limit 1),
                '/staff/field/old-photos' || case when cardinality(p_bookings) = 1 then '?booking=' || p_bookings[1] else '' end)
              when cardinality(p_bookings) = 1 then '/staff/bookings/' || p_bookings[1] || '/report'
              else '/staff/fleet' end
$$;
revoke all on function app.handover_chase_path(uuid, text[]) from public, anon, authenticated;
grant execute on function app.handover_chase_path(uuid, text[]) to service_role;

select pg_temp.patch_fn('app.job_handover_chase(timestamptz)'::regprocedure,
  $o$    select x.to_person as person, count(*) as n,$o$,
  $n$    select x.to_person as person, count(*) as n, app.handover_chase_path(x.to_person, array_agg(distinct x.booking_number)) as path,$n$);
select pg_temp.patch_fn('app.job_handover_chase(timestamptz)'::regprocedure,
  $o$jsonb_build_object('path_staff', '/staff/fleet', 'path_admin'$o$, $n$jsonb_build_object('path_staff', r.path, 'path_admin'$n$);
select pg_temp.patch_fn('app.job_handover_chase(timestamptz)'::regprocedure,
  $o$'path_staff', case when app.is_field_person(r.person) then '/staff/field' else '/staff/fleet' end)$o$, $n$'path_staff', r.path)$n$);
select pg_temp.patch_fn('app.job_handover_chase(timestamptz)'::regprocedure,
  $o$v_base || case when app.is_field_person(r.person) then '/staff/field' else '/staff/fleet' end)$o$, $n$v_base || r.path)$n$);
