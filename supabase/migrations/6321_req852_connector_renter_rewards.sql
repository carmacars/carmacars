-- 6321 (REQ-852): the Admin connector can read a renter's Rewards tier and Instant Book state (get_renter_rewards), so a
-- live check needs no browser. Read only, in the audit log (api_calls). Give renter (their id, user id, email or phone).
set local check_function_bodies = off;

create function app.comms_renter_rewards(p_by uuid, a jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_r uuid := app.comms_renter(a ->> 'renter', null);
  t reward_tiers;
begin
  if v_r is null then raise exception 'No renter %', coalesce(a ->> 'renter', '') using errcode = 'P0002'; end if;
  t := app.rewards_tier_of(v_r);
  return jsonb_build_object('renter_id', v_r, 'identity_status', (select r.identity_status::text from renters r where r.id = v_r),
    'profile_complete', app.renter_profile_complete(v_r), 'tier', t.code, 'points_12m', app.rewards_points_12m(v_r),
    'tier_held_by_profile', app.renter_profile_complete(v_r) and t.code = 'gold' and app.rewards_points_12m(v_r) < t.min_points,
    'instant_book', app.instant_book_check(v_r));
end $$;

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre6321;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_result jsonb;
begin
  if p_tool <> 'get_renter_rewards' then return app.api_call_pre6321(p_hash, p_tool, p_args, p_client); end if;
  chk := app.api_key_check(p_hash, 'admin:read', p_tool, a, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    v_result := app.comms_renter_rewards(k.user_id, a);
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, a, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client) values (k.id, k.user_id, p_tool, coalesce(a ->> 'renter', p_tool), a, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;

do $$
declare g text;
begin
  execute 'revoke all on function app.api_call(text, text, jsonb, text) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.api_call_pre6321(text, text, jsonb, text)'::regprocedure, 'execute') then execute format('grant execute on function app.api_call(text, text, jsonb, text) to %I', g); end if;
  end loop;
  revoke all on function app.api_call_pre6321(text, text, jsonb, text), app.comms_renter_rewards(uuid, jsonb) from public, anon, authenticated;
  grant execute on function app.api_call_pre6321(text, text, jsonb, text), app.comms_renter_rewards(uuid, jsonb) to service_role;
end $$;
