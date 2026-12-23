-- 7422: REQ-1289, turning a request into an offer is clear and charges nothing by surprise (Abbas, Dec 23: "It seems
-- like it's still not clear enough that you can turn requests into offers for customers. Please make sure that process is
-- very smooth and clear."). Found on CC-10985 and CC-10981 that day:
--   1. The licence reader moves a main driver with a licence from outside Ontario to "additional driver" (0602). With no
--      main driver yet, sending the offer charged that one person the additional driver fee and emailed them that they
--      had added themselves. Until a main driver is added they are priced as the main driver and get no driver email.
--   2. Sending an offer prices the booking again, and nobody saw which line would change. app.send_checks says, before
--      anything is sent: the lines that change, a missing Ontario main driver, and the other open requests and offers of
--      the same renter or on the same car and dates. The booking page and the connector's preview both show it.
--   3. Send an offer says when the renter picked already has a request waiting.
--   4. The connector shows each price line before and after, and may decline the request the renter dropped.
-- No applied migration is edited: the functions are wrapped.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the one driver is never an additional driver
-- the person the licence reader moved, while the booking still has no main driver (else null)
create function app.moved_main_driver(p_booking uuid) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select w.from_driver_id from booking_primary_swaps w
   where w.booking_id = p_booking and w.state = 'needed'
     and not exists (select 1 from booking_drivers d where d.booking_id = p_booking and d.role = 'renter')
$$;
revoke all on function app.moved_main_driver(uuid) from public, anon, authenticated;
grant execute on function app.moved_main_driver(uuid) to service_role;

alter function app.booking_price_spec(uuid, jsonb) rename to booking_price_spec_pre7422;
create function app.booking_price_spec(p_booking uuid, p_changes jsonb default '{}'::jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when m.driver is null or jsonb_typeof(s.spec -> 'drivers') is distinct from 'array' then s.spec
         else jsonb_set(s.spec, '{drivers}', (select coalesce(jsonb_agg(case when d ->> 'driver_id' = m.driver::text then d || '{"role": "renter"}'::jsonb else d end order by n), '[]'::jsonb)
                                                from jsonb_array_elements(s.spec -> 'drivers') with ordinality x(d, n))) end
    from (select app.booking_price_spec_pre7422(p_booking, p_changes) as spec) s,
         (select app.moved_main_driver(p_booking) as driver) m
$$;
select pg_temp.copy_grants('app.booking_price_spec(uuid, jsonb)'::regprocedure, 'app.booking_price_spec_pre7422(uuid, jsonb)'::regprocedure);

alter function app.driver_link_send(uuid, uuid, integer, text) rename to driver_link_send_pre7422;
create function app.driver_link_send(p_signer uuid, p_by uuid, p_version integer, p_url text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare g rental_agreement_signers := app.driver_link_check(p_signer, p_by);
begin
  if exists (select 1 from rental_agreements a where a.id = g.agreement_id and app.moved_main_driver(a.booking_id) = g.driver_id) then
    return jsonb_build_object('signer_id', g.id, 'sent_to', null, 'skipped', 'main_driver');
  end if;
  return app.driver_link_send_pre7422(p_signer, p_by, p_version, p_url);
end $$;
select pg_temp.copy_grants('app.driver_link_send(uuid, uuid, integer, text)'::regprocedure, 'app.driver_link_send_pre7422(uuid, uuid, integer, text)'::regprocedure);

-- a second person is on the booking from here on: price it again, so their additional driver fee is on it
alter function app.primary_driver_add(uuid, uuid, jsonb) rename to primary_driver_add_pre7422;
create function app.primary_driver_add(p_by uuid, p_booking uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r jsonb := app.primary_driver_add_pre7422(p_by, p_booking, p);  -- checks who may
begin
  if exists (select 1 from bookings where id = p_booking and status::text in ('requested', 'offered', 'pending_payment', 'confirmed')) then
    perform app.sync_booking_price(p_booking);
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.primary_driver_add(uuid, uuid, jsonb)'::regprocedure, 'app.primary_driver_add_pre7422(uuid, uuid, jsonb)'::regprocedure);

-- ================================================================ 2. what sending would do, before it is sent
-- The booking's price lines, one object per charge and driver
create function app.booking_price_rows(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', li.id, 'label', coalesce(nullif(li.description, ''), replace(li.charge_type, '_', ' ')),
                    'cents', li.amount_cents + li.hst_cents) order by li.created_at, li.charge_type, li.id), '[]'::jsonb)
    from booking_line_items li where li.booking_id = p_booking and li.stage = 'booking' and li.charged_to_renter and li.voided_at is null
$$;
revoke all on function app.booking_price_rows(uuid) from public, anon, authenticated;
grant execute on function app.booking_price_rows(uuid) to service_role;

-- The price is worked out by the same function sending uses, inside a block that is rolled back: nothing is written.
create function app.send_checks(p_booking uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_now jsonb;
  v_after jsonb;
  v_changes jsonb := '[]'::jsonb;
  v_total_now bigint;
  v_total_after bigint;
  v_problem text;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.status::text not in ('requested', 'offered') then return null; end if;
  v_now := app.booking_price_rows(b.id);
  v_total_now := b.total_due_at_booking_cents;
  begin
    perform app.sync_booking_price(b.id);
    v_after := app.booking_price_rows(b.id);
    select total_due_at_booking_cents into v_total_after from bookings where id = b.id;
    raise exception 'cc_send_checks_rollback';
  exception when others then
    if sqlerrm <> 'cc_send_checks_rollback' then v_problem := sqlerrm; end if;
  end;
  if v_problem is null then
    select coalesce(jsonb_agg(jsonb_build_object('label', coalesce(a.x ->> 'label', n.x ->> 'label'), 'now_cents', n.x -> 'cents', 'after_cents', a.x -> 'cents')), '[]'::jsonb)
      into v_changes
      from (select x from jsonb_array_elements(v_now) x) n
      full join (select x from jsonb_array_elements(v_after) x) a on a.x ->> 'key' = n.x ->> 'key'
     where (n.x -> 'cents') is distinct from (a.x -> 'cents');
  end if;
  return jsonb_build_object(
    'main_driver_needed', app.primary_ontario_needed(b.id),
    'total_now_cents', v_total_now, 'total_after_cents', coalesce(v_total_after, v_total_now), 'changes', v_changes, 'price_problem', v_problem,
    'others', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'booking_number', o.booking_number, 'status', o.status, 'renter', r.legal_name, 'car', app.vehicle_name(o.vehicle_id),
                           'pickup_at', o.pickup_at, 'return_at', o.return_at, 'total_cents', o.total_due_at_booking_cents,
                           'same_renter', coalesce(o.renter_id = b.renter_id, false), 'same_car', o.vehicle_id = b.vehicle_id and o.pickup_at < b.return_at and o.return_at > b.pickup_at) order by o.created_at)
                          from bookings o left join renters r on r.id = o.renter_id
                         where o.id <> b.id and o.status::text in ('requested', 'offered', 'tentative', 'pending_payment')
                           and (o.renter_id = b.renter_id or (o.vehicle_id = b.vehicle_id and o.pickup_at < b.return_at and o.return_at > b.pickup_at))), '[]'::jsonb));
end $$;
revoke all on function app.send_checks(uuid) from public, anon, authenticated;
grant execute on function app.send_checks(uuid) to service_role;

create function public.server_send_checks(p_booking uuid) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.send_checks(p_booking) $$;
revoke all on function public.server_send_checks(uuid) from public, anon, authenticated;
grant execute on function public.server_send_checks(uuid) to service_role;

-- ================================================================ 3. the connector
alter function app.api_booking_row(uuid) rename to api_booking_row_pre7422;
create function app.api_booking_row(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.api_booking_row_pre7422(p_id) || jsonb_build_object(
           'price_lines', (select coalesce(jsonb_agg(x - 'key'), '[]'::jsonb) from jsonb_array_elements(app.booking_price_rows(p_id)) x),
           'main_driver_needed', app.primary_ontario_needed(p_id))
$$;
select pg_temp.copy_grants('app.api_booking_row(uuid)'::regprocedure, 'app.api_booking_row_pre7422(uuid)'::regprocedure);

alter function app.api_action(text) rename to api_action_pre7422;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'decline_request' then '{"call":"admin_do","name":"decline_request","target":"booking"}'::jsonb
    else app.api_action_pre7422(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre7422(text)'::regprocedure);

-- the preview of an offer being sent or revised carries the checks; after the key, scope and Admin checks passed (ok)
alter function app.api_call(text, text, jsonb, text) rename to api_call_pre7422;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.api_call_pre7422(p_hash, p_tool, p_args, p_client);
  v_id uuid;
begin
  if p_tool not in ('send_offer', 'revise_offer') or not coalesce((r ->> 'ok')::boolean, false) or not coalesce((r #>> '{result,preview}')::boolean, false) then return r; end if;
  select id into v_id from bookings where booking_number = r #>> '{result,before,booking_number}';
  -- with an edit in the same call, result.before and result.after carry the price: the checks know only the booking as it is
  return jsonb_set(r, '{result,before_you_send}', coalesce(case when coalesce(p_args -> 'changes', '{}'::jsonb) <> '{}'::jsonb or p_args ? 'vehicle_id'
    then app.send_checks(v_id) - array['changes', 'total_now_cents', 'total_after_cents'] else app.send_checks(v_id) end, 'null'::jsonb));
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre7422(text, text, jsonb, text)'::regprocedure);

-- ================================================================ 4. staff picking a renter who already has a request
-- Send an offer says so, so the request is turned into the offer instead of a second booking beside it.
alter function app.renter_profile_staff(uuid, jsonb) rename to renter_profile_staff_pre7422;
create function app.renter_profile_staff(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare r jsonb := app.renter_profile_staff_pre7422(p_by, p);  -- checks the role first
begin
  return r || jsonb_build_object('open_requests', coalesce((select jsonb_agg(jsonb_build_object('booking_number', b.booking_number,
      'car', app.vehicle_name(b.vehicle_id), 'pickup_at', b.pickup_at, 'return_at', b.return_at) order by b.created_at)
    from bookings b where b.renter_id = (p ->> 'renter')::uuid and b.status::text = 'requested'), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.renter_profile_staff(uuid, jsonb)'::regprocedure, 'app.renter_profile_staff_pre7422(uuid, jsonb)'::regprocedure);

revoke all on function app.renter_profile_staff_pre7422(uuid, jsonb), app.booking_price_spec_pre7422(uuid, jsonb), app.driver_link_send_pre7422(uuid, uuid, integer, text), app.api_booking_row_pre7422(uuid),
  app.api_action_pre7422(text), app.primary_driver_add_pre7422(uuid, uuid, jsonb), app.api_call_pre7422(text, text, jsonb, text) from public, anon, authenticated;

-- ================================================================ guides
-- GUIDES 7422 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)

-- GUIDES 7422 END
