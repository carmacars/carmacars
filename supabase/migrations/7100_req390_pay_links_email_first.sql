-- REQ-390 (Oct 30, answered Nov 29 13:41: "email"): offers, payment links and sign codes go by email by default when the
-- renter has an email; texts only for the short text-only list of REQ-124.
-- Before: the booking's Money tab (web and app) chose "A payment link by text" and "Deposit hold by text" first whenever the
-- renter had a mobile number, a later charge link went by text the same way, and the staff offer form had Text on and Email
-- off. The deposit link sent by itself already went by email first (5642).
-- Now: app.booking_money also says whether the renter has an email (renter_has_email); the screens choose email first, text
-- only when there is no email, and the offer form starts with Email on and Text off.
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

alter function app.booking_money(uuid, jsonb) rename to booking_money_pre7100;
create function app.booking_money(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.booking_money_pre7100(p_by, p);
begin
  if v is null or nullif(v ->> 'booking_id', '') is null then return v; end if;
  return v || jsonb_build_object('renter_has_email', exists (
    select 1 from bookings b join renters r on r.id = b.renter_id
     where b.id = (v ->> 'booking_id')::uuid and nullif(btrim(coalesce(r.email, '')), '') like '%_@_%'));
end $$;
select pg_temp.copy_grants('app.booking_money(uuid, jsonb)'::regprocedure, 'app.booking_money_pre7100(uuid, jsonb)'::regprocedure);
revoke all on function app.booking_money_pre7100(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_money_pre7100(uuid, jsonb) to service_role;
