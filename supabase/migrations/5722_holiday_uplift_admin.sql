-- 5722 (REQ-612): Admin > Settings > Rewards lists each holiday with its price uplift and lets an Admin change it
-- (rewards_holiday_save takes uplift_bps, 0 to 5000 = 0% to 50%). Nothing is edited in place: the two functions are wrapped.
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

alter function app.rewards_occasions_admin(uuid) rename to rewards_occasions_admin_pre5722;
create function app.rewards_occasions_admin(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v jsonb := app.rewards_occasions_admin_pre5722(p_by);
begin
  return jsonb_set(v, '{holidays}', (
    select coalesce(jsonb_agg(h || jsonb_build_object('uplift_bps', r.uplift_bps, 'uplift_only', r.uplift_only) order by r.sort, r.code), '[]'::jsonb)
      from jsonb_array_elements(v -> 'holidays') h join reward_holidays r on r.code = h ->> 'code'));
end $$;
select pg_temp.copy_grants('app.rewards_occasions_admin(uuid)'::regprocedure, 'app.rewards_occasions_admin_pre5722(uuid)'::regprocedure);

alter function app.rewards_occasions_admin_do(uuid, text, jsonb) rename to rewards_occasions_admin_do_pre5722;
create function app.rewards_occasions_admin_do(p_by uuid, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v_code text := nullif(btrim(coalesce(p ->> 'code', '')), ''); v_bps integer; v jsonb;
begin
  perform app.assert_admin(p_by);
  if p_name = 'rewards_holiday_save' and p ? 'uplift_bps' and not coalesce((p ->> 'remove')::boolean, false) then
    v_bps := nullif(p ->> 'uplift_bps', '')::integer;
    if v_bps is null or v_bps not between 0 and 5000 then
      raise exception 'The holiday price increase is 0%% to 50%%' using errcode = '22023';
    end if;
  end if;
  -- only the increase of a holiday that exists: change it alone (the older function upserts the whole date rule)
  if v_bps is not null and v_code is not null and (p - 'uplift_bps' - 'code') = '{}'::jsonb and exists (select 1 from reward_holidays where code = v_code) then
    v := '{}'::jsonb;
  else
    v := app.rewards_occasions_admin_do_pre5722(p_by, p_name, p - 'uplift_bps');
  end if;
  if v_bps is not null then
    -- a new holiday gets its code from its name, so find it the same way when no code was sent
    if v_code is null then
      v_code := btrim(left(regexp_replace(lower(btrim(coalesce(p ->> 'name', ''))), '[^a-z0-9]+', '_', 'g'), 30), '_');
      if v_code !~ '^[a-z]' then v_code := 'h_' || v_code; end if;
    end if;
    update reward_holidays set uplift_bps = v_bps, updated_by = p_by, updated_at = now() where code = v_code;
    if not found then raise exception 'Unknown holiday' using errcode = 'P0002'; end if;
    v := app.rewards_occasions_admin(p_by);
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.rewards_occasions_admin_do(uuid, text, jsonb)'::regprocedure, 'app.rewards_occasions_admin_do_pre5722(uuid, text, jsonb)'::regprocedure);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('rewards_occasions_admin_pre5722', 'rewards_occasions_admin_do_pre5722') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
