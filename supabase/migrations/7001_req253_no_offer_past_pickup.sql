-- 7001 (REQ-253, owner Nov 6: offers that expired at once). Rule: "Send is blocked for a past pickup time." The offer
-- composer and the review screen already block Send once the pickup has passed (web features/offers/pickup-passed.ts),
-- but the database sent it: the connector's send_offer and create_offer, or a screen left open, put out an offer that the
-- offers job could expire within 2 hours. app.send_offer now refuses a request whose pickup time has passed, with the
-- composer's words; an Admin's audited override (app.offer_override_on) still sends it. An offer already out (a resend
-- after a change of car or coverage) is not touched.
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

alter function app.send_offer(uuid, uuid, text, timestamptz) rename to send_offer_pre7001;
create function app.send_offer(p_booking uuid, p_sent_by uuid, p_message text default null, p_expires_at timestamptz default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking;
  if b.status = 'requested' and b.pickup_at <= now() and not app.offer_override_on() then
    raise exception 'Pickup time has passed: update it before you send the offer (booking %)', b.booking_number using errcode = '23514';
  end if;
  return app.send_offer_pre7001(p_booking, p_sent_by, p_message, p_expires_at);
end $$;
select pg_temp.copy_grants('app.send_offer(uuid, uuid, text, timestamptz)'::regprocedure, 'app.send_offer_pre7001(uuid, uuid, text, timestamptz)'::regprocedure);
revoke all on function app.send_offer_pre7001(uuid, uuid, text, timestamptz) from public, anon, authenticated;
