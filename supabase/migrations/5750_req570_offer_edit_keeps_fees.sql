-- 5750 (REQ-570, owner Dec 3: "the short notice fee just keeps disappearing" / "Updating this should update the offer" /
-- "I can't click waive because it says there's a current offer"). Two causes, both in the database:
--   1. A rental charge typed by hand (price_tax set, or rental_charge_cents in the edit) priced the booking with no
--      short-notice percentage, so the fee vanished from the offer on the first edit that typed a price. The percentage
--      locked on the booking now stays on a typed rental charge, as a percentage of that charge. A waiver (lead_time_bps
--      empty) still takes it away.
--   2. Waiving the short-notice upcharge (or taking the waiver back) was refused while an offer was out. It now opens the
--      offer for the edit, changes the charge and sends the next version, as a fee change from the Money tab does (2940).
-- No applied migration is edited: both functions are wrapped.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.booking_price_spec(uuid, jsonb) rename to booking_price_spec_pre5750;
create function app.booking_price_spec(p_booking uuid, p_changes jsonb default '{}'::jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.booking_price_spec_pre5750(p_booking, p_changes) ||
           case when coalesce(b.lead_time_bps, 0) <> 0
                     and (b.custom_price_at is not null or b.price_tax is not null or (p_changes ->> 'rental_charge_cents') is not null)
                then jsonb_build_object('lead_time_bps', b.lead_time_bps) else '{}'::jsonb end
    from bookings b where b.id = p_booking
$$;
select pg_temp.copy_grants('app.booking_price_spec(uuid, jsonb)'::regprocedure, 'app.booking_price_spec_pre5750(uuid, jsonb)'::regprocedure);

alter function app.short_notice_waive(uuid, jsonb) rename to short_notice_waive_pre5750;
create function app.short_notice_waive(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_ref jsonb := jsonb_build_object('booking', coalesce(p ->> 'booking_id', p ->> 'booking'), 'notify', p -> 'notify');
  v_was text;
  r jsonb;
begin
  -- who may waive, and the reason, are checked first (the wrapped function), never after the offer was opened
  if p_by is null or not (app.user_is_admin(p_by) or app.user_is_staff(p_by))
     or length(btrim(coalesce(p ->> 'reason', p ->> 'short_notice_waive_reason', ''))) < 3 then
    return app.short_notice_waive_pre5750(p_by, p);
  end if;
  v_was := app.offer_edit_begin(v_ref, p_by);
  r := app.short_notice_waive_pre5750(p_by, p);
  if v_was is null then return r; end if;
  return r || jsonb_build_object('offer_version', app.offer_edit_end(v_ref, p_by, 'We changed the short-notice charge on your offer: please check the new total.'), 'status', 'offered');
end $$;
select pg_temp.copy_grants('app.short_notice_waive(uuid, jsonb)'::regprocedure, 'app.short_notice_waive_pre5750(uuid, jsonb)'::regprocedure);

comment on function app.short_notice_waive(uuid, jsonb) is 'REQ-570 (5750): waives or restores the short-notice upcharge; an offer that is out is opened for the edit and the next version goes out (app.offer_edit_begin/end).';
