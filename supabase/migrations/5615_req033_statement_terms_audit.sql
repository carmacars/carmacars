-- 5615: REQ-033. "Owner payouts must use each owner's agreed split" / Done when: every statement matches the stored terms.
-- app.owner_terms_audit (3100) compares each car with the terms agreed; nothing compared the statements themselves. This is
-- the check of the statements: app.owner_statements_terms_audit(p) reads every live (not void) statement, or the one of
-- p.statement, or those of p.month and p.owner, and for each rental split on it compares
--   1. the share kept by CarmaCars (company_share_bps) with the Revenue Share in force for the car on the rental's day
--      (app.vehicle_terms; a shareholder car: the shareholder setting, 3100); a split the Admin overrode for the booking is
--      counted apart, not flagged; a company or partner car is not checked;
--   2. on a shareholder car, that every fee and amount kept from the deposit (company_only and pass_through) is in
--      shareholder_extra_cents, so the shareholder keeps 90% of it too (3100).
-- It returns {checked, overridden, mismatches: [...]}; a statement with no mismatch is simply not listed. Read only.
-- The Admin door ops_read 'statement_terms_audit' serves it; the statement page shows the result.
set local check_function_bodies = off;

create function app.owner_statements_terms_audit(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v_checked bigint := 0;
  v_over bigint := 0;
  v_bad jsonb := '[]'::jsonb;
  v_exp integer;
  v_sh boolean;
  v_day date;
  t vehicle_fee_history;
  v_why text;
begin
  for r in
    select st.id as statement_id, st.statement_number, o.legal_name as owner_name, sp.*, b.booking_number, b.pickup_at, v.supply_type
      from owner_statements st
      join owners o on o.id = st.owner_id
      -- the bookings on the statement; their split is the one tied to it (approved) or the open one (a draft)
      join (select distinct l.owner_statement_id, l.booking_id, l.vehicle_id from owner_statement_lines l where l.booking_id is not null) ln on ln.owner_statement_id = st.id
      join lateral (select x.* from booking_splits x where x.booking_id = ln.booking_id and x.vehicle_id = ln.vehicle_id and x.owner_id = st.owner_id
                       and x.status <> 'reversed' and (x.owner_statement_id = st.id or x.owner_statement_id is null)
                     order by (x.owner_statement_id is not null) desc, x.computed_at desc nulls last limit 1) sp on true
      join bookings b on b.id = sp.booking_id
      join vehicles v on v.id = sp.vehicle_id
     where st.status <> 'void'
       and (nullif(p ->> 'statement', '') is null or st.id::text = p ->> 'statement')
       and (nullif(p ->> 'owner', '') is null or st.owner_id::text = p ->> 'owner')
       and (nullif(p ->> 'month', '') is null or st.statement_month = app.month_start((p ->> 'month')::date))
     order by st.statement_month, st.statement_number, b.booking_number
  loop
    if r.supply_type in ('company', 'partner') then continue; end if;
    if r.booking_share_override then v_over := v_over + 1; continue; end if;
    v_checked := v_checked + 1;
    v_day := app.local_date(coalesce(r.segment_starts_at, r.pickup_at));
    v_sh := app.is_shareholder_car(r.vehicle_id, r.owner_id);
    v_why := null;
    if v_sh then
      v_exp := (app.settings(v_day)).shareholder_company_share_bps;
      if coalesce(r.shareholder_extra_cents, 0) <> coalesce(r.company_only_cents, 0) + coalesce(r.pass_through_cents, 0) then
        v_why := format('shareholder car: the fees and amounts kept from the deposit are %s, but %s is with the shareholder', (r.company_only_cents + r.pass_through_cents), r.shareholder_extra_cents);
      end if;
    else
      t := app.vehicle_terms(r.vehicle_id, v_day);
      v_exp := t.revenue_share_bps;
    end if;
    if v_why is null and v_exp is not null and r.company_share_bps is distinct from v_exp then
      v_why := format('the share kept is %s%% but the terms say %s%%', r.company_share_bps / 100.0, v_exp / 100.0);
    end if;
    if v_why is not null then
      v_bad := v_bad || jsonb_build_array(jsonb_build_object('statement_id', r.statement_id, 'statement_number', r.statement_number, 'owner', r.owner_name,
        'booking_number', r.booking_number, 'vehicle_id', r.vehicle_id, 'actual_bps', r.company_share_bps, 'expected_bps', v_exp, 'shareholder', v_sh, 'problem', v_why));
    end if;
  end loop;
  return jsonb_build_object('checked', v_checked, 'overridden', v_over, 'mismatches', v_bad);
end $$;
revoke all on function app.owner_statements_terms_audit(jsonb) from public, anon, authenticated;
grant execute on function app.owner_statements_terms_audit(jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5615;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
begin
  if p_call = 'ops_read' and p_name = 'statement_terms_audit' then
    perform app.door_begin(p_user, p_aal);
    if not (app.user_is_admin(p_user) or app.user_is_staff(p_user)) then raise exception 'Only staff read the statement check' using errcode = '42501'; end if;
    return app.owner_statements_terms_audit(coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5615(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5615(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g); end if;
  end loop;
  execute 'revoke all on function app.door_pre5615(uuid, text, text, text, jsonb) from public, anon, authenticated';
  execute 'grant execute on function app.door_pre5615(uuid, text, text, text, jsonb) to service_role';
end $$;
