-- 7303 (REQ-1206 follow-up, Dec 18): when the days the insurer covers change, a per-day fee line of the invoice's next
-- version (VLF, winter tires, CDW: the lines whose days were the rental line's days) follows them, as the rental line
-- does. CC-10858: the days went from 30 to 13 and only the rental line moved. A line with other days (typed by hand, a
-- one-off fee) stays as it is. From the live definition (7262).

create or replace function app.insurer_refresh_days(p_booking uuid, w jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s record;
  fb jsonb := app.insurer_from_booking(p_booking);
  l jsonb;
  m jsonb;
  v_out jsonb := '[]'::jsonb;
  v_rate bigint;
  v_rental boolean := false;
  v_line jsonb;
  v_old numeric; -- the rental line's days before this refresh
  v_l jsonb;
begin
  select * into b from bookings where id = p_booking;
  select * into s from app.booking_insurer_share(p_booking);
  select case when e ->> 'quantity' ~ '^[0-9]+(\.[0-9]+)?$' then (e ->> 'quantity')::numeric end into v_old from jsonb_array_elements(coalesce(w -> 'lines', '[]'::jsonb)) e
   where e ->> 'description' ilike 'Replacement rental%' limit 1;
  for l in select value from jsonb_array_elements(coalesce(w -> 'lines', '[]'::jsonb)) loop
    if not v_rental and l ->> 'description' ilike 'Replacement rental%' then
      v_rental := true;
      v_rate := coalesce(nullif(l ->> 'rate_cents', '')::bigint, b.insurer_authorized_daily_rate_cents);
      v_out := v_out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('description', 'Replacement rental',
        'quantity', s.covered_days, 'rate_cents', v_rate, 'amount_cents', case when v_rate is not null then v_rate * s.covered_days else s.rental_share_cents end,
        'taxable', coalesce((l ->> 'taxable')::boolean, true))));
    else
      select x into m from jsonb_array_elements(fb -> 'lines') x
       where x ->> 'description' = app.insurer_line_plain(l) ->> 'description' and x ->> 'description' not ilike 'Replacement rental%' limit 1;
      v_l := case when m is not null
        then app.insurer_line_plain(l) - 'quantity' - 'rate_cents' || jsonb_strip_nulls(jsonb_build_object('quantity', m -> 'quantity', 'rate_cents', m -> 'rate_cents', 'amount_cents', m -> 'amount_cents'))
        else l end;
      -- REQ-1206 (7303): a per-day line (its days were the rental line's days) follows the days the insurer covers, as the rental line does
      -- more than one day, so a one-off fee (quantity 1) never reads as per-day
      if v_old > 1 and s.covered_days is not null and (case when l ->> 'quantity' ~ '^[0-9]+(\.[0-9]+)?$' then (l ->> 'quantity')::numeric = v_old else false end)
         and v_l ->> 'rate_cents' ~ '^-?[0-9]+$' then
        v_l := v_l || jsonb_build_object('quantity', s.covered_days, 'amount_cents', (v_l ->> 'rate_cents')::bigint * s.covered_days);
      end if;
      v_out := v_out || jsonb_build_array(v_l);
    end if;
  end loop;
  if not v_rental then
    v_rate := b.insurer_authorized_daily_rate_cents;
    v_line := jsonb_strip_nulls(jsonb_build_object('description', 'Replacement rental', 'quantity', s.covered_days, 'rate_cents', v_rate,
      'amount_cents', case when v_rate is not null then v_rate * s.covered_days else s.rental_share_cents end, 'taxable', true));
    v_out := jsonb_build_array(v_line) || v_out;
  end if;
  return w || jsonb_build_object('lines', v_out,
    'hst_cents', round((select coalesce(sum((e ->> 'amount_cents')::bigint), 0) from jsonb_array_elements(v_out) e where coalesce((e ->> 'taxable')::boolean, true)) * b.hst_bps / 10000.0)::bigint,
    'period_start', coalesce(w -> 'period_start', fb -> 'period_start'), 'period_end', fb -> 'period_end');
end $$;
