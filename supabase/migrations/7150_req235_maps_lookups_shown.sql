-- 7150 (REQ-235, Oct 25; built Dec 13): the address lookups are shown against Google's free monthly limit, with the cap.
-- The owner: "Are the address look ups still within the free limit?" 0113 caps each Google Maps call a Toronto day
-- (maps_daily_cap_*, 320 by default: 320 x 31 = 9,920 under the free 10,000 a month) but the count was never shown, and
-- the first call of a day deleted the earlier days' counters, so no month total existed.
--   1. app.maps_take keeps the counters of the current Toronto month (one row a day and kind) and deletes only the
--      earlier months' rows.
--   2. app.maps_usage(): for each kind (address suggestions, address details, driving distances) today's calls against the
--      daily cap and the month's calls against the free 10,000.
--   3. Admin > Settings > Usage reads it (app.usage_page carries "maps").
-- No applied migration is edited: app.maps_take is patched from its live text, app.usage_page is wrapped (_pre7150).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7150: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the month's counters are kept
select pg_temp.patch_fn('app.maps_take(text, timestamptz)'::regprocedure,
  $o$    -- the day's first call: the earlier days' counters of this SKU are not read again
    delete from app.rate_limit_hits where key like 'maps:' || p_sku || ':%' and key <> v_key;$o$,
  $n$    -- the day's first call: the earlier months' counters of this SKU are not read again (7150: the month's stay for the count)
    delete from app.rate_limit_hits where key like 'maps:' || p_sku || ':%' and key not like 'maps:' || p_sku || ':' || to_char(v_day, 'YYYY-MM') || '-%';$n$);

-- ================================================================ 2. the count against the limits
create function app.maps_usage(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select * from app.settings()),
       k(sku, label, cap, n) as (
         select 'autocomplete', 'Address suggestions', s.maps_daily_cap_autocomplete, 1 from s
         union all select 'place_details', 'Address details', s.maps_daily_cap_place_details, 2 from s
         union all select 'routes', 'Driving distances', s.maps_daily_cap_routes, 3 from s)
  select jsonb_agg(jsonb_build_object(
           'sku', k.sku, 'label', k.label, 'daily_cap', k.cap, 'free_month', 10000,
           'today', coalesce((select sum(h.hits) from app.rate_limit_hits h where h.key = 'maps:' || k.sku || ':' || to_char(app.local_date(p_now), 'YYYY-MM-DD')), 0),
           'month', coalesce((select sum(h.hits) from app.rate_limit_hits h where h.key like 'maps:' || k.sku || ':' || to_char(app.local_date(p_now), 'YYYY-MM') || '-%'), 0))
         order by k.n)
    from k
$$;
revoke all on function app.maps_usage(timestamptz) from public, anon, authenticated;
grant execute on function app.maps_usage(timestamptz) to service_role;

-- ================================================================ 3. Settings > Usage
alter function app.usage_page(uuid, timestamptz) rename to usage_page_pre7150;
create function app.usage_page(p_user uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return app.usage_page_pre7150(p_user, p_now) || jsonb_build_object('maps', app.maps_usage(p_now));
end $$;
select pg_temp.copy_grants('app.usage_page(uuid, timestamptz)'::regprocedure, 'app.usage_page_pre7150(uuid, timestamptz)'::regprocedure);
revoke all on function app.usage_page_pre7150(uuid, timestamptz) from public, anon, authenticated;
