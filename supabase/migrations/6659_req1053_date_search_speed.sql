-- 6659 (REQ-1053, Dec 12): the visitor date search (search_available) took 3.3 s on live for 172 cars (db-load, Dec 12
-- 12:50Z), about 19 ms a car, all of it in the per-car price quote. The inner statements of one call showed the same work
-- done twice for every car, and work that depends only on the dates done again for every car:
-- 1. app.price_quote_pre1202 asked app.quote_lead_time twice (bps, then holiday_bps): it is asked once now. That halves
--    the holiday lookups (344 calls, about 0.6 s).
-- 2. app.holiday_uplift_for depends only on the pickup day and the holiday list, the same for every car: it keeps its
--    answer for the transaction, keyed by the day, the transaction start and a fingerprint of the holiday list (the way
--    app.settings keeps the settings, 0827). A change to the list in the same transaction gives a new fingerprint.
-- 3. The quote's 'available' field ran the car's availability check again (351 calls, about 0.6 s with the turnaround
--    block). search_available already keeps only free cars, so while it prices them it marks the transaction
--    (app.quote_known_available) and the quote takes the answer as known. Every other quote checks as before.
-- 4. No JIT on the search and the quotes (as 6603, 6612 and 1080): a per-car function in a list passes the JIT cost
--    limits; locally the search took 3.0 s with JIT and 0.9 s without.
-- Patched from the live definitions (pg_get_functiondef on a database built from every migration).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text[], p_new text[]) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  for n in 1 .. array_length(p_old, 1) loop
    if position(p_old[n] in d) = 0 then raise exception '6659: the text to change was not found in %: %', p_sig, left(p_old[n], 120); end if;
    d := replace(d, p_old[n], p_new[n]);
  end loop;
  execute d;
end $$;

-- 1 and 3: the lead time once; the availability known while the search prices its free cars
select pg_temp.patch_fn('app.price_quote_pre1202(uuid, timestamptz, timestamptz, jsonb)'::regprocedure,
  array['  v_addq jsonb;
begin',
        '  v_out := app.price_lines(jsonb_build_object(',
        '''lead_time_bps'', (app.quote_lead_time(p_vehicle, p_pickup, o) ->> ''bps'')::integer,',
        '''lead_time_holiday_bps'', (app.quote_lead_time(p_vehicle, p_pickup, o) ->> ''holiday_bps'')::integer,',
        '''available'', app.vehicle_is_available(p_vehicle, p_pickup, p_return),'],
  array['  v_addq jsonb;
  v_lt jsonb;
begin',
        '  v_lt := app.quote_lead_time(p_vehicle, p_pickup, o);   -- 6659: asked once
  v_out := app.price_lines(jsonb_build_object(',
        '''lead_time_bps'', (v_lt ->> ''bps'')::integer,',
        '''lead_time_holiday_bps'', (v_lt ->> ''holiday_bps'')::integer,',
        '''available'', coalesce(current_setting(''app.quote_known_available'', true), '''') = ''on'' or app.vehicle_is_available(p_vehicle, p_pickup, p_return),']);

select pg_temp.patch_fn('app.search_available(timestamptz, timestamptz, jsonb)'::regprocedure,
  array['  return query
    select q.vehicle_id,',
        '     order by (q.quote ->> ''total_cents'')::bigint, q.slug, q.vehicle_id;
end'],
  array['  -- 6659: every car priced below is free for these dates (the where clause), so its quote need not check again
  perform set_config(''app.quote_known_available'', ''on'', true);
  return query
    select q.vehicle_id,',
        '     order by (q.quote ->> ''total_cents'')::bigint, q.slug, q.vehicle_id;
  perform set_config(''app.quote_known_available'', '''', true);
end']);

-- 2: the holiday uplift kept for the transaction
create or replace function app.holiday_uplift_for(p_pickup timestamptz)
returns jsonb
language plpgsql
stable security definer
set search_path = public, app, pg_temp
as $$
declare
  v_day date := app.local_date(p_pickup);
  v_key text := 'app.holiday_uplift_' || coalesce(to_char(v_day, 'YYYYMMDD'), 'none');
  v_tag text := now()::text || '|' || (select coalesce(md5(string_agg(h::text, ',' order by h.code)), '') from reward_holidays h) || '|';
  v_c text := current_setting(v_key, true);
  r jsonb;
begin
  if v_c is not null and left(v_c, length(v_tag)) = v_tag then
    return substr(v_c, length(v_tag) + 1)::jsonb;
  end if;
  r := coalesce((select jsonb_build_object('bps', rh.uplift_bps, 'name', x.name)
                   from app.reward_holidays_between_pre5721(v_day, v_day) x
                   join reward_holidays rh on rh.code = x.code
                  where rh.uplift_bps > 0 order by rh.uplift_bps desc, x.name limit 1),
                jsonb_build_object('bps', 0, 'name', null));
  perform set_config(v_key, v_tag || r::text, true);
  return r;
end $$;

-- 4
alter function app.search_available(timestamptz, timestamptz, jsonb) set jit = off;
alter function public.search_available(timestamptz, timestamptz, jsonb) set jit = off;
alter function app.price_quote(uuid, timestamptz, timestamptz, jsonb) set jit = off;
alter function app.price_quote_pre1202(uuid, timestamptz, timestamptz, jsonb) set jit = off;
