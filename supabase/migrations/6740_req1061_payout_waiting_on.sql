-- 6740 (REQ-1061 addendum, owner Dec 13 2026 00:15 UTC): "Ya but is it clear on their portal that the payout is pending the
-- signatures". The owner's home carries payout_waiting_on: every step the owner still has to do before a payout can be sent
-- (app.owner_payout_blockers, 6626/6690), each {code, label, href}; the agreement step is one row per document to sign
-- (app.owner_sign_missing, the owner's part). The portal and the app list them under "Your payout goes out once you:".
-- Display only: the gate itself is unchanged. SCHEMA_MARKER 6740. No applied migration is edited.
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

create function app.owner_payout_waiting_on(p_owner uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b text[] := app.owner_payout_blockers(p_owner);
  v_out jsonb := '[]'::jsonb;
  v_sign jsonb;
begin
  if p_owner is null then return v_out; end if;
  if 'profile' = any (b) then
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'profile', 'label', 'Complete your profile', 'href', '/owner/account'));
  end if;
  if 'agreement' = any (b) then
    select coalesce(jsonb_agg(jsonb_build_object('code', 'agreement', 'label', x ->> 'label', 'href', '/owner/sign')), '[]'::jsonb) into v_sign
      from jsonb_array_elements(app.owner_sign_missing(p_owner)) x where x ->> 'who' = 'owner' and x ->> 'code' <> 'profile';
    v_out := v_out || case when jsonb_array_length(v_sign) > 0 then v_sign
      else jsonb_build_array(jsonb_build_object('code', 'agreement', 'label', 'Sign your agreement', 'href', '/owner/sign')) end;
  end if;
  if 'bank' = any (b) then
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'bank', 'label', 'Add the bank account we pay you into', 'href', '/owner/account?tab=banking'));
  end if;
  if 'invoice_choice' = any (b) then
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'invoice_choice', 'label', 'Pick what to do with your invoices', 'href', '/owner/money?tab=invoices'));
  end if;
  return v_out;
end $$;
revoke all on function app.owner_payout_waiting_on(uuid) from public, anon, authenticated;
grant execute on function app.owner_payout_waiting_on(uuid) to service_role;

alter function app.owner_portal_home(uuid) rename to owner_portal_home_pre6740;
create function app.owner_portal_home(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.owner_portal_home_pre6740(p_by);
begin
  if v is null or not (v ? 'invoices') then return v; end if;
  return v || jsonb_build_object('payout_waiting_on', app.owner_payout_waiting_on(app.portal_owner_id(p_by)));
end $$;
select pg_temp.copy_grants('app.owner_portal_home(uuid)'::regprocedure, 'app.owner_portal_home_pre6740(uuid)'::regprocedure);
