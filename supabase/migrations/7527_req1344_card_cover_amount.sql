-- 7527: REQ-1344, a renter who picks a card for coverage in the request form reads whether it includes rental cover and up to
-- what amount. The check answered only a sentence; it now carries the card's value limit, its days and the car's value, as the
-- card checker of the booking page does (REQ-761). No live row is changed. SCHEMA_MARKER 7527.
set local check_function_bodies = off;

create or replace function public.server_coverage_choice_check(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_check jsonb;
  v_days integer;
begin
  v_days := public.calc_billable_days((p ->> 'pickup_at')::timestamptz, (p ->> 'return_at')::timestamptz);
  v_check := app.card_cover_for_car((p ->> 'vehicle_id')::uuid, v_days, nullif(p ->> 'card', '')::uuid);
  return v_check || jsonb_build_object('problem', app.coverage_choice_problem(nullif(p ->> 'option', '')::integer, v_check,
    coalesce((p ->> 'card_ack')::boolean, false), coalesce((p ->> 'opcf27_ack')::boolean, false)),
    'rental_days', v_days, 'vehicle_value_cents', (app.vehicle_value((p ->> 'vehicle_id')::uuid) ->> 'cents')::bigint)
    || coalesce((select jsonb_build_object('has_cover', c.cdw_included, 'max_msrp_cents', c.max_msrp_cents, 'max_days', c.max_days)
                   from card_rental_coverage c where c.id = nullif(p ->> 'card', '')::uuid), '{}'::jsonb);
end $$;
