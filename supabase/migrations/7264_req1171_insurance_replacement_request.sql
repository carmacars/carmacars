-- 7264 (REQ-1171, Dec 18): a renter picks "Insurance replacement (I had an accident)" at the coverage step.
-- The owner (Dec 15): "When a customer is getting into an insurance placement rental, we don't know the rates up until we
-- speak to insurance. So the rates and us setting a price and customer seeing the pricing is kind of just irrelevant."
--   1. The request keeps what the renter typed about the claim (request_details.insurance_replacement: insurer, claim number,
--      adjuster, at fault, drivable), cleaned here, and raises one customer service To do: call the insurer, then Switch to
--      insurance replacement (REQ-994), which reads these fields.
--   2. No price for it: the request email has no estimate, and the renter's booking page says the insurer sets the rate.
--   3. Coverage is option 1 (the renter's own policy), as on every insurer rental; the renter is asked for no proof.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, procedure_no, completion_rule, description) values
  ('insurer_replacement_request', 'cs', 'Insurance replacement request: call the insurer', 'high', 'none', null, null, null,
   'A renter asked for an insurance replacement rental. Call the insurer or adjuster to confirm the claim and the authorized rate, then use Switch to insurance replacement on the request.')
on conflict (task_type) do nothing;

-- the claim fields as typed, each trimmed and cut to its size; anything else is dropped
create function app.insurer_request_clean(j jsonb) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'insurer', left(nullif(btrim(coalesce(j ->> 'insurer', '')), ''), 120),
    'claim_number', left(nullif(btrim(coalesce(j ->> 'claim_number', '')), ''), 60),
    'adjuster_name', left(nullif(btrim(coalesce(j ->> 'adjuster_name', '')), ''), 120),
    'adjuster_phone', left(nullif(btrim(coalesce(j ->> 'adjuster_phone', '')), ''), 40),
    'adjuster_email', case when lower(btrim(coalesce(j ->> 'adjuster_email', ''))) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then left(lower(btrim(j ->> 'adjuster_email')), 200) end,
    'at_fault', case when j ->> 'at_fault' in ('yes', 'no', 'unknown') then j ->> 'at_fault' end,
    'drivable', case when j ->> 'drivable' in ('yes', 'no') then j ->> 'drivable' end))
$$;
revoke all on function app.insurer_request_clean(jsonb) from public, anon, authenticated;
grant execute on function app.insurer_request_clean(jsonb) to service_role;

-- is this booking a renter's insurance replacement request (the renter's page and the request email show no price)
create function app.booking_is_insurer_request(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select b.request_details ? 'insurance_replacement' from bookings b where b.id = p_booking), false)
$$;
revoke all on function app.booking_is_insurer_request(uuid) from public, anon;
grant execute on function app.booking_is_insurer_request(uuid) to authenticated, service_role;

-- ================================================================ 1. the request
alter function app.submit_booking_request(jsonb, inet, text, uuid) rename to submit_booking_request_pre7264;
create function app.submit_booking_request(p_request jsonb, p_ip inet default null, p_user_agent text default null, p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_ins jsonb := case when jsonb_typeof(p_request #> '{details,insurance_replacement}') = 'object' then app.insurer_request_clean(p_request #> '{details,insurance_replacement}') end;
  v_req jsonb := p_request;
  v_out jsonb;
  b bookings;
begin
  if v_ins is not null then
    -- the coverage is settled with the insurer: option 1 (the renter's own policy) as every insurer rental has (5120), with
    -- no OPCF 27 promise asked of the renter (the website's coverage check, 2541, is for a renter who pays); the cleaned
    -- fields only
    v_req := jsonb_set(jsonb_set(v_req - 'coverage_choice', '{details,insurance_replacement}', v_ins), '{details,source}', '"web_insurer"')
             || jsonb_build_object('coverage_option', 1);
  elsif p_request ? 'details' and jsonb_typeof(p_request -> 'details') = 'object' then
    v_req := jsonb_set(v_req, '{details}', (p_request -> 'details') - 'insurance_replacement');
  end if;
  v_out := app.submit_booking_request_pre7264(v_req, p_ip, p_user_agent, p_user);
  if v_ins is not null and coalesce((v_out ->> 'ok')::boolean, false) and coalesce((v_out ->> 'created')::boolean, true)
     and nullif(v_out ->> 'booking_id', '') is not null then
    update bookings set request_details = request_details || jsonb_build_object('source', coalesce(p_request #>> '{details,source}', 'web'))
     where id = (v_out ->> 'booking_id')::uuid;
    select * into b from bookings where id = (v_out ->> 'booking_id')::uuid;
    perform app.raise_task(p_type => 'insurer_replacement_request',
      p_title => format('Insurance replacement request %s: call %s', b.booking_number, coalesce(v_ins ->> 'insurer', 'the insurer')),
      p_detail => concat_ws(' ', 'The renter had an accident and asks for an insurance replacement rental.',
        case when v_ins ? 'claim_number' then format('Claim %s.', v_ins ->> 'claim_number') end,
        case when v_ins ? 'adjuster_name' then format('Adjuster %s.', v_ins ->> 'adjuster_name') end,
        case v_ins ->> 'at_fault' when 'yes' then 'The renter says they were at fault.' when 'no' then 'The renter says they were not at fault.' end,
        case when v_ins ->> 'drivable' = 'no' then 'Their car cannot be driven.' end,
        'Confirm the claim and the authorized rate with the insurer, then use Switch to insurance replacement. Send the renter no price.'),
      p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id,
      p_dedupe => 'insurer_replacement_request:' || b.id);
  end if;
  return v_out;
end $$;
select pg_temp.copy_grants('app.submit_booking_request(jsonb, inet, text, uuid)'::regprocedure, 'app.submit_booking_request_pre7264(jsonb, inet, text, uuid)'::regprocedure);

-- ================================================================ 2. no price for it
alter function app.notification_payload(text, app_events, jsonb) rename to notification_payload_pre7264;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.notification_payload_pre7264(p_code, p_event, p_to);
begin
  if p_code = 'renter_request_received' then
    -- the email asks for the flag every time (a request that is not an insurer one gets false, never a missing value)
    if p_event.entity = 'booking' and app.booking_is_insurer_request(p_event.entity_id) then
      return x || jsonb_build_object('insurance_replacement', true, 'estimate_amount', null);
    end if;
    return x || jsonb_build_object('insurance_replacement', false);
  end if;
  return x;
end $$;
select pg_temp.copy_grants('app.notification_payload(text, app_events, jsonb)'::regprocedure, 'app.notification_payload_pre7264(text, app_events, jsonb)'::regprocedure);

create or replace function public.my_booking(p_number text) returns jsonb
language sql stable set search_path = public, app as $$
  select case when x is null then null else x || jsonb_build_object('still_needed', app.my_still_needed((x ->> 'id')::uuid),
    'insurance_replacement', app.booking_is_insurer_request((x ->> 'id')::uuid)) end
    from (select app.my_booking_pre1203(p_number) as x) q
$$;

-- ================================================================ 3. Switch to insurance replacement reads what the renter typed
alter function app.insurer_switch_source(uuid, jsonb) rename to insurer_switch_source_pre7264;
create function app.insurer_switch_source(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.insurer_switch_source_pre7264(p_by, p);
  r jsonb;
  v_ins uuid;
begin
  select b.request_details -> 'insurance_replacement' into r from bookings b where b.id = (x ->> 'booking_id')::uuid;
  if r is null then return x; end if;
  -- the insurer typed, when it names exactly one insurer of the list
  select min(i.id::text)::uuid into v_ins from insurers i where lower(i.name) = lower(r ->> 'insurer') having count(*) = 1;
  return x || jsonb_strip_nulls(jsonb_build_object(
    'insurer_id', coalesce(x ->> 'insurer_id', v_ins::text),
    'insurer_typed', r ->> 'insurer',
    'claim_number', coalesce(x ->> 'claim_number', r ->> 'claim_number'),
    'adjuster_name', coalesce(x ->> 'adjuster_name', r ->> 'adjuster_name'),
    'adjuster_email', coalesce(x ->> 'adjuster_email', r ->> 'adjuster_email'),
    'adjuster_phone', coalesce(x ->> 'adjuster_phone', r ->> 'adjuster_phone'),
    'at_fault', r ->> 'at_fault'));
end $$;
select pg_temp.copy_grants('app.insurer_switch_source(uuid, jsonb)'::regprocedure, 'app.insurer_switch_source_pre7264(uuid, jsonb)'::regprocedure);
