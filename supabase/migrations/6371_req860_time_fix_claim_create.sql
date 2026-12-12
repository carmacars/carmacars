-- 6371: two connector gaps that block closing out bookings (REQ-860 follow-up, Dec 11):
--   1. correct_handover_time: the connector tool for the Admin screen's existing action ops_do handover_time_correct (0130):
--      which out (the pickup, car handed to the renter) or in (the return), at, reason; Admin only, old and new time logged,
--      late-return lines follow the corrected return time.
--   2. booking_claim_create {booking, kind?, description, damage_cost_cents, payments?}: an Admin opens the incident and the
--      claim on a booking (also a returned one), with the damage cost as the repair invoice, and each damage payment received
--      recorded in the claim ledger (renter_at_cost by default). One transaction. The connector tool is create_claim.
-- SCHEMA_MARKER 6371. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function app.booking_claim_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_kind text := coalesce(nullif(p ->> 'kind', ''), 'damage_found_later');
  v_desc text := nullif(btrim(coalesce(p ->> 'description', '')), '');
  v_cost bigint := coalesce(nullif(p ->> 'damage_cost_cents', '')::bigint, 0);
  v_inc uuid;
  v_claim uuid;
  x jsonb;
  v_paid bigint := 0;
  v_entry text;
begin
  if p_by is null or not app.user_is_admin(p_by) then raise exception 'An Admin opens a claim' using errcode = '42501'; end if;
  select * into b from bookings
   where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', p ->> 'booking_number', ''))) for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_kind not in ('accident', 'theft', 'vandalism', 'damage_at_return', 'damage_found_later', 'breakdown', 'other') then
    raise exception 'kind is accident, theft, vandalism, damage_at_return, damage_found_later, breakdown or other' using errcode = '22023';
  end if;
  if v_desc is null then raise exception 'Describe what happened' using errcode = '22023'; end if;
  if v_cost <= 0 then raise exception 'damage_cost_cents is the damage cost, more than zero' using errcode = '22023'; end if;
  if exists (select 1 from claims c where c.booking_id = b.id and c.status not in ('denied', 'withdrawn', 'closed')) then
    raise exception 'Booking % already has an open claim: record the payment on it', b.booking_number using errcode = '23505';
  end if;
  v_inc := app.open_incident(v_kind, b.vehicle_id, p_by, jsonb_build_object('description', v_desc, 'occurred_at', p ->> 'occurred_at'), b.id, 'staff', now());
  insert into incident_costs (incident_id, kind, description, amount_cents, approved_shop, created_by)
  values (v_inc, 'repair_invoice', coalesce(nullif(btrim(p ->> 'cost_note'), ''), v_desc), v_cost, false, p_by);
  v_claim := app.open_claim(v_inc, p_by);
  for x in select * from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) loop
    if coalesce((x ->> 'amount_cents')::numeric, 0) <= 0 then raise exception 'A payment amount is more than zero' using errcode = '22023'; end if;
    v_entry := coalesce(nullif(x ->> 'ledger_kind', ''), 'renter_at_cost');
    if v_entry not in ('insurer_payment', 'renter_deductible', 'renter_at_cost', 'renter_coverage_payment') then
      raise exception 'ledger_kind is insurer_payment, renter_deductible, renter_at_cost or renter_coverage_payment' using errcode = '22023';
    end if;
    insert into claim_ledger_entries (claim_id, entry_date, kind, amount_cents, description, created_by)
    values (v_claim, coalesce(nullif(x ->> 'received_on', '')::date, app.today()), v_entry, (x ->> 'amount_cents')::bigint,
            concat_ws(' ', 'Damage payment received', nullif(x ->> 'method', ''), nullif(x ->> 'reference', ''), nullif(x ->> 'note', '')), p_by);
    v_paid := v_paid + (x ->> 'amount_cents')::bigint;
  end loop;
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
    format('Claim opened by %s: %s, damage %s cents, %s cents received', coalesce((select full_name from users where id = p_by), 'an Admin'), v_desc, v_cost, v_paid),
    p_by, 'staff');
  return jsonb_build_object('booking_number', b.booking_number, 'incident_id', v_inc, 'claim_id', v_claim,
    'claim_number', (select claim_number from claims where id = v_claim), 'received_cents', v_paid);
end $$;
revoke all on function app.booking_claim_create(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_claim_create(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6371;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_do' and p_name = 'booking_claim_create' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.booking_claim_create(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6371(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6371(uuid, text, text, text, jsonb)'::regprocedure);

alter function app.api_action(text) rename to api_action_pre6371;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'correct_handover_time' then '{"call":"ops_do","name":"handover_time_correct","target":"booking"}'::jsonb
    when 'create_claim'          then '{"call":"ops_do","name":"booking_claim_create","target":"booking"}'::jsonb
    else app.api_action_pre6371(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre6371(text)'::regprocedure);
