-- 6706 (REQ-1117; Dec 12 2026): an Admin undoes a return recorded by mistake: the booking is back on rent.
-- Coordinator for the owner, Dec 12: CC-10131 shows returned but the renter still has the car; there was no Undo return
-- and change_booking refuses the status, while the wrong return raised deposit-release To dos.
-- app.booking_undo_return (door admin_do booking_undo_return; connector undo_return), Admins only, with a reason:
--   * only a booking in returned (closed is final: its deposit is settled), and only while none of its deposit was given
--     back or used;
--   * the booking goes back to on_rent: the check-out time, km, fuel, lateness and end reason are cleared (the return's
--     condition report stays and is reused by the real return);
--   * the deposit's release date and hold-back date are cleared, the tracker block is on again, the car is on rent again
--     (refused if the car is already out on another booking), the renter's "first completed booking" is cleared if it was this one;
--   * the charges assessed at the check-out (stage check_in, by the assessment) are voided, the deposit review that has not
--     started is removed, and the To dos the return raised are cancelled: release the deposit, the deposit review, schedule
--     the detail, price the findings, the photos and readings, and a deposit release prepared through the connector;
--   * logged in the booking history and the audit log. Nothing is sent to the renter.
-- The status flow gets returned -> on_rent, allowed only inside this function (a guard trigger); the handover checks are not
-- asked again for it. SCHEMA_MARKER stays 6716.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '6706: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into status_transitions (entity, from_status, to_status, note)
values ('booking', 'returned', 'on_rent', 'Undo a return recorded by mistake (Admin, REQ-1117, app.booking_undo_return only)')
on conflict do nothing;

-- returned -> on_rent only through the undo
create function app.booking_undo_return_guard() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if old.status = 'returned' and new.status = 'on_rent'
     and coalesce(current_setting('app.undo_return', true), '') is distinct from new.id::text then
    raise exception 'A returned booking goes back on rent only with Undo the return (Admin)' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger a1_bookings_undo_return_guard before update of status on bookings
  for each row when (old.status = 'returned' and new.status = 'on_rent') execute function app.booking_undo_return_guard();

-- the handover checks (drivers verified, coverage, deposit, pickup report) are for a car going out: a booking whose return
-- is undone already went out, so they are not asked again (the car's own status is still checked)
-- the handover gates of booking_app_before (calendar, drivers accepted, deposit) were met at the
-- real pickup; an undo of a mistaken return does not ask for them again
select pg_temp.patch_fn('app.booking_app_before()'::regprocedure,
$o$    if new.status = 'on_rent' then$o$,
$n$    if new.status = 'on_rent' and coalesce(current_setting('app.undo_return', true), '') is distinct from new.id::text then$n$);

select pg_temp.patch_fn('app.booking_before_write()'::regprocedure,
$o$    elsif new.status = 'on_rent' then$o$,
$n$    elsif new.status = 'on_rent' and coalesce(current_setting('app.undo_return', true), '') is distinct from new.id::text then$n$);

create function app.booking_undo_return(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings := app.booking_by_ref(p ->> 'booking');
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_before jsonb;
  v_lines integer;
  v_tasks integer;
  v_money integer;
  v_review integer := 0;
begin
  perform app.assert_admin(p_by);
  if b.id is null then raise exception 'No such booking' using errcode = 'P0002'; end if;
  if v_reason is null or length(v_reason) < 5 then raise exception 'Say why the return is undone (5 characters or more)' using errcode = '22023'; end if;
  select * into b from bookings where id = b.id for update;
  if b.status <> 'returned' then
    raise exception 'Booking % is %: only a returned booking goes back on rent', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514';
  end if;
  if exists (select 1 from deposits d where d.booking_id = b.id and (coalesce(d.released_cents, 0) > 0 or coalesce(d.applied_cents, 0) > 0 or d.released_at is not null)) then
    raise exception 'Part of the deposit on % was already given back or used: the return cannot be undone', b.booking_number using errcode = '23514';
  end if;
  v_before := jsonb_build_object('status', b.status, 'checked_in_at', b.checked_in_at, 'odometer_in_km', b.odometer_in_km, 'fuel_in_pct', b.fuel_in_pct,
                'minutes_late', b.minutes_late, 'extra_days', b.extra_days, 'end_reason', b.end_reason);

  -- the tracker block of the rental is on again (before the status: the on_rent trigger then finds it open)
  update tracker_access_blocks set ends_at = null, ended_by = null
   where id = (select t.id from tracker_access_blocks t where t.booking_id = b.id and t.ends_at is not null order by t.starts_at desc limit 1)
     and not exists (select 1 from tracker_access_blocks o where o.booking_id = b.id and o.ends_at is null);
  -- nothing is sent: the renter is not told the rental started again
  perform set_config('app.silent', 'on', true);
  perform set_config('app.undo_return', b.id::text, true);
  update bookings set status = 'on_rent', checked_in_at = null, odometer_in_km = null, fuel_in_pct = null,
         minutes_late = null, extra_days = 0, end_reason = null
   where id = b.id;
  perform set_config('app.undo_return', '', true);

  update deposits set release_due_on = null, held_back_until = null where booking_id = b.id;
  update renters set first_completed_booking_id = null where id = b.renter_id and first_completed_booking_id = b.id;

  update booking_line_items set voided_at = now(), voided_by = p_by, void_reason = left('Return undone: ' || v_reason, 500)
   where booking_id = b.id and stage = 'check_in' and assessment_key is not null and voided_at is null;
  get diagnostics v_lines = row_count;

  if exists (select 1 from deposit_reviews r where r.booking_id = b.id and r.fleet_done_at is null and r.finance_done_at is null) then
    delete from deposit_review_items where booking_id = b.id and fleet_at is null and finance_at is null;
    delete from deposit_reviews where booking_id = b.id;
    v_review := 1;
  end if;

  v_tasks := app.resolve_tasks(array['release_deposit', 'deposit_review_fleet', 'deposit_review_finance', 'schedule_detail', 'price_findings',
                                     'handover_details', 'price_damage'], b.id, p_by, 'Return undone: the car is still on rent', true);
  update tasks set status = 'cancelled', completed_at = now(), completed_by = p_by, completion_note = 'Return undone: the car is still on rent'
   where booking_id = b.id and task_type = 'api_prepared_money' and status in ('open', 'in_progress', 'waiting')
     and title ilike '%deposit release%';
  get diagnostics v_money = row_count;

  perform app.log_booking_event(b.id, 'adjusted', 'returned', 'on_rent', b.current_offer_version,
    format('Return undone, back on rent: %s', v_reason), p_by, 'staff', jsonb_build_object('undo_return', true));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'booking_undo_return', 'bookings', b.id::text, v_before,
          jsonb_build_object('status', 'on_rent', 'reason', v_reason, 'charges_voided', v_lines, 'todos_cancelled', v_tasks + v_money, 'deposit_review_removed', v_review = 1));
  return jsonb_build_object('ok', true, 'booking_number', b.booking_number, 'status', 'on_rent', 'charges_voided', v_lines,
    'todos_cancelled', v_tasks + v_money, 'deposit_review_removed', v_review = 1);
end $$;
revoke all on function app.booking_undo_return(uuid, jsonb), app.booking_undo_return_guard() from public, anon, authenticated;
grant execute on function app.booking_undo_return(uuid, jsonb), app.booking_undo_return_guard() to service_role;

-- the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6706;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_do' and p_name = 'booking_undo_return' then
    perform app.door_begin(p_user, p_aal);
    return app.booking_undo_return(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6706(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6706(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre6706(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre6706(uuid, text, text, text, jsonb) to service_role;

-- the connector's name for it
alter function app.api_action(text) rename to api_action_pre6706;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'undo_return' then '{"call":"admin_do","name":"booking_undo_return","target":"booking"}'::jsonb
    else app.api_action_pre6706(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre6706(text)'::regprocedure);
