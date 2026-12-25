-- 7712 (REQ-1391, Abbas Dec 24 2026: "Make sure every single agent is live and working"): the agents can look up a discount code.
-- A lead who won a prize code (WIN-...) got a holding reply and a To do for a person, because no connector tool could tell the
-- agent whether the code is good. find_promo_code answers for one code: what it gives, on what, its last day, whether the site
-- takes it now and if not why, and the booking and conversations it belongs to. Read only, no contact details, in the
-- audit log (api_calls). The rules are those of the site itself (app.promo_code_problem, app.promo_label, app.promo_applies_to, 0161).
set local check_function_bodies = off;

create function app.find_promo_code(p_by uuid, a jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_code text := upper(btrim(coalesce(a ->> 'code', '')));
  pc promo_codes;
  c game_claims;
  v_problem text;
begin
  perform app.assert_live_staff(p_by);
  if length(v_code) < 3 then raise exception 'Give the whole code, for example WIN-ABCD-1234' using errcode = '22023'; end if;
  select p.* into pc from promo_codes p where p.code = v_code;
  if pc.id is null then return jsonb_build_object('code', v_code, 'found', false, 'usable', false, 'problem', 'This code is not known'); end if;
  select g.* into c from game_claims g where g.promo_code_id = pc.id;
  -- the site's own answer when the code is typed in; a prize also ends on its claim's day (app.game_claim_status)
  v_problem := app.promo_code_problem(pc.code, coalesce(pc.renter_id, c.renter_id));
  if v_problem is null and c.expires_at <= now() then v_problem := 'This code has expired'; end if;
  return jsonb_build_object('code', pc.code, 'found', true, 'usable', v_problem is null, 'problem', v_problem,
    'gives', app.promo_label(pc), 'applies_to', app.promo_applies_to(pc), 'last_day', app.promo_last_day(pc),
    'prize', c.id is not null,
    'booking', (select b.booking_number from promo_redemptions r join bookings b on b.id = r.booking_id
                 where r.promo_code_id = pc.id and r.status in ('applied', 'redeemed') and c.id is not null order by r.applied_at desc limit 1),
    'for_renter', case when coalesce(pc.renter_id, c.renter_id) is not null then 'r:' || coalesce(pc.renter_id, c.renter_id) end,
    'lead', case when c.lead_id is not null then 'l:' || c.lead_id end);
end $$;

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre7712;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_result jsonb;
begin
  if p_tool <> 'find_promo_code' then return app.api_call_pre7712(p_hash, p_tool, p_args, p_client); end if;
  chk := app.api_key_check(p_hash, 'admin:read', p_tool, a, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    v_result := app.find_promo_code(k.user_id, a);
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, a, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client) values (k.id, k.user_id, p_tool, coalesce(a ->> 'code', p_tool), a, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;

do $$
declare g text;
begin
  execute 'revoke all on function app.api_call(text, text, jsonb, text) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.api_call_pre7712(text, text, jsonb, text)'::regprocedure, 'execute') then execute format('grant execute on function app.api_call(text, text, jsonb, text) to %I', g); end if;
  end loop;
  revoke all on function app.api_call_pre7712(text, text, jsonb, text), app.find_promo_code(uuid, jsonb) from public, anon, authenticated;
  grant execute on function app.api_call_pre7712(text, text, jsonb, text), app.find_promo_code(uuid, jsonb) to service_role;
end $$;
