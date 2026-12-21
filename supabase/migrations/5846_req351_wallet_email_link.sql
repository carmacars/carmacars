-- 5846 (REQ-351, the owner, Oct 27): the confirmation email carries the Wallet link. Done when: "the booking page and the
-- confirmation email carry the Wallet pass". Record: docs/changes/2026-12-04-tw6jrh-w5.md.
-- renter_booking_confirmed gets wallet_url (the booking page, where "Add to Apple Wallet" and "Add to Google Wallet"
-- are) only when a wallet is set up: the deploy passes the keys from the vault (deploy_wallet_pass_type_id for Apple,
-- deploy_google_wallet_issuer_id for Google, scripts/deploy/supabase.sh), so the same vault names say whether the
-- buttons show. Without either the email has no Wallet line (emails/src/emails/renter_booking_confirmed.mjs).
-- No applied migration is edited.

create function app.wallet_set_up() returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v boolean;
begin
  execute $q$select exists (select 1 from vault.decrypted_secrets where name in ('deploy_wallet_pass_type_id', 'deploy_google_wallet_issuer_id')
                              and coalesce(decrypted_secret, '') <> '')$q$ into v;
  return coalesce(v, false);
exception when others then
  return false;
end $$;
comment on function app.wallet_set_up() is 'REQ-351 (5846): true when the vault holds the Apple or the Google Wallet keys the deploy passes on, so the Wallet buttons show.';

alter function app.notification_payload(text, app_events, jsonb) rename to ntf_payload_pre5846;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.ntf_payload_pre5846(p_code, p_event, p_to);
begin
  -- the key is always there (empty when no wallet is set up): the email's {{#if wallet_url}} needs the value, strict rendering refuses a missing one
  if p_code = 'renter_booking_confirmed' then
    x := coalesce(x, '{}'::jsonb) || jsonb_build_object('wallet_url', case when not app.wallet_set_up() then '' else coalesce((select rtrim((app.settings()).notify_base_url, '/') || '/account/bookings/' || b.booking_number
                   from bookings b where b.id = coalesce((p_event.payload ->> 'booking_id')::uuid, case when p_event.entity = 'booking' then p_event.entity_id end)), '') end);
  end if;
  return x;
end $$;
do $$
declare g text;
begin
  revoke all on function app.notification_payload(text, app_events, jsonb), app.wallet_set_up() from public, anon, authenticated;
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.ntf_payload_pre5846(text, app_events, jsonb)'::regprocedure, 'execute') then
      execute format('grant execute on function app.notification_payload(text, app_events, jsonb) to %I', g);
    end if;
  end loop;
end $$;
grant execute on function app.wallet_set_up() to service_role;
