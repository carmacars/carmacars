-- 7111 (REQ-482, REQ-449, REQ-448): every owner's terms in one list, with the owner accounts that hold shareholder cars.
-- The owner (Nov 7): "I'm going to do a full audit for all the owners myself and get back to you with the figures." (REQ-449)
-- The owner (Nov 8): "The only 2 owners accounts for shareholder cars are [the partner]'s and mine." / "Has every owner been
-- updated to the details that I provided you" (REQ-482). REQ-448: "the list of custom owner agreements is published".
--   1. app.owner_terms_list: one row per car of every program owner (retired cars left out): the owner, the car, the
--      shareholder flag, how the owner is paid (revenue share, a flat monthly amount or a fleet lease tier with its amount),
--      the current Insurance Fee, Tracker Fee and share (vehicle_fee_history), the management mode and the owner's
--      enrollment agreement (its variant: standard, flat rate or fleet lease, and its status). Admin and Finance read it
--      (ops_read owner_terms_list): Admin > Owners > Terms list, Finance > Owner money > Terms. Nothing is hard-coded: every
--      figure comes from the owner's own records.
--   2. The list counts the owner accounts that hold shareholder cars, so a third account shows at once. The live check
--      of REQ-482 (docs/owner/requirements.md) runs the same count on the live data every day.
-- No applied migration is edited.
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

-- ================================================================ 1. the terms list
create function app.owner_terms_list(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.user_runs_finance(p_by) then raise exception 'The owner terms list is for Admins and Finance' using errcode = '42501'; end if;
  return jsonb_build_object(
    'today', app.today(),
    'shareholder_accounts', (select count(distinct v.owner_id) from vehicles v where v.is_shareholder_owned and v.retired_at is null and v.owner_id is not null),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'owner_id', o.id, 'owner', coalesce(nullif(o.corporation_name, ''), o.legal_name), 'is_test', o.is_test,
               'vehicle_id', v.id, 'car', app.vehicle_name(v.id), 'shareholder', v.is_shareholder_owned,
               'mode', v.management_mode::text,
               'pay', coalesce(ar.kind, 'revenue_share'), 'lease_tier', ar.lease_tier, 'monthly_cents', ar.monthly_cents,
               'insurance_fee_cents', f.insurance_fee_cents, 'tracker_fee_cents', f.tracker_fee_cents, 'revenue_share_bps', f.revenue_share_bps,
               'terms_from', f.effective_from,
               'agreement', ag.variant, 'agreement_status', ag.status)
             order by coalesce(nullif(o.corporation_name, ''), o.legal_name), app.vehicle_name(v.id))
        from vehicles v
        join owners o on o.id = v.owner_id
        left join lateral (select h.insurance_fee_cents, h.tracker_fee_cents, h.revenue_share_bps, h.effective_from from vehicle_fee_history h
                            where h.vehicle_id = v.id and h.effective_from <= app.today() and (h.effective_to is null or h.effective_to > app.today())
                            order by h.effective_from desc limit 1) f on true
        left join lateral (select a.kind, a.lease_tier, a.monthly_cents from vehicle_owner_arrangements a
                            where a.vehicle_id = v.id and a.cancelled_at is null and a.starts_on <= app.today() and (a.ends_on is null or a.ends_on >= app.today())
                            order by a.starts_on desc limit 1) ar on true
        left join lateral (select a.variant, a.status from owner_agreements a
                            where a.owner_id = o.id and a.kind = 'enrollment' and a.status in ('draft', 'sent', 'signed')
                            order by a.created_at desc limit 1) ag on true
       where v.retired_at is null), '[]'::jsonb));
end $$;
revoke all on function app.owner_terms_list(uuid) from public, anon, authenticated;
grant execute on function app.owner_terms_list(uuid) to service_role;

-- ================================================================ 2. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre7111;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('ops_read', 'admin_read', 'va_read') and p_name = 'owner_terms_list' then
    perform app.door_begin(p_user, p_aal);
    return app.owner_terms_list(p_user);
  end if;
  return app.door_pre7111(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre7111(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre7111(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre7111(uuid, text, text, text, jsonb) to service_role;
