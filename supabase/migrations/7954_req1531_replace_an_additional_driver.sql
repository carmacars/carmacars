-- 7954 (REQ-1531, Jan 1 2027): a renter asked on a call to change the additional driver. We said yes, and the agents told them
-- five times it was being done, but nothing on the site could do it: no button, no tool. Customer service, Sales, an Admin and
-- their agents now replace an additional driver before the pickup, with the new driver's name, date of birth, email
-- and mobile. The old driver's signature stays in the signed agreement; the new driver signs for themselves and is checked at
-- the handover like everybody else. The price moves only when the driver's age changes the young driver fee, and never up
-- before the renter agreed.
set local check_function_bodies = off;

create function app.booking_driver_replace(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  o booking_drivers;
  v_name text := left(nullif(regexp_replace(btrim(coalesce(p ->> 'full_name', '')), '\s+', ' ', 'g'), ''), 120);
  v_email text := lower(nullif(btrim(coalesce(p ->> 'email', '')), ''));
  v_mobile text := app.phone_e164(p ->> 'mobile');
  v_dob date;
  v_age integer;
  v_band text;
  v_driver uuid;
  v_bd uuid;
  v_before bigint;
  v_after bigint;
  v_n integer;
  v_ref jsonb;
  v_offer boolean := false;
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'cs', 'sales')) then raise exception 'Customer service, Sales or an Admin replaces a driver' using errcode = '42501'; end if;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  v_ref := jsonb_build_object('booking', b.id::text);
  if b.status::text not in ('requested', 'offered', 'pending_payment', 'confirmed') then
    raise exception 'Booking % is %: an additional driver is replaced before the pickup', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514';
  end if;
  select count(*) into v_n from booking_drivers d where d.booking_id = b.id and d.role = 'additional';
  if v_n = 0 then raise exception 'This booking has no additional driver to replace' using errcode = '23514'; end if;
  if nullif(btrim(coalesce(p ->> 'old_driver', '')), '') is null then
    if v_n > 1 then raise exception 'This booking has % additional drivers: say who is replaced (old_driver, the full name)', v_n using errcode = '22023'; end if;
    select * into o from booking_drivers d where d.booking_id = b.id and d.role = 'additional';
  else
    select count(*) into v_n from booking_drivers d where d.booking_id = b.id and d.role = 'additional' and lower(d.full_name) = lower(btrim(p ->> 'old_driver'));
    if v_n <> 1 then raise exception 'No single additional driver has that name on this booking' using errcode = '22023'; end if;
    select * into o from booking_drivers d where d.booking_id = b.id and d.role = 'additional' and lower(d.full_name) = lower(btrim(p ->> 'old_driver'));
  end if;

  -- a renter moved to additional driver for a licence from outside Ontario is still the renter
  if exists (select 1 from drivers x where x.id = o.driver_id and x.is_account_holder) then
    raise exception '% is the renter of this booking, not an extra driver', o.full_name using errcode = '23514';
  end if;

  if v_name is null or v_name !~ '\S\s+\S' then raise exception 'The new driver''s full name, as on the licence, is needed' using errcode = '22023'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'The new driver''s email is needed: they sign with it' using errcode = '22023'; end if;
  if v_mobile is null then raise exception 'The new driver''s mobile number is needed, with the area code' using errcode = '22023'; end if;
  begin v_dob := (p ->> 'date_of_birth')::date; exception when others then v_dob := null; end;
  if v_dob is null then raise exception 'The new driver''s date of birth is needed (YYYY-MM-DD, from the licence)' using errcode = '22023'; end if;
  v_age := app.age_on(v_dob, app.local_date(b.pickup_at));
  if v_age > 100 then raise exception 'Check the date of birth' using errcode = '22023'; end if;
  if v_age < (app.settings(app.local_date(b.pickup_at))).min_renter_age then
    raise exception 'Every driver must be % or older at pickup', (app.settings(app.local_date(b.pickup_at))).min_renter_age using errcode = '23514';
  end if;
  if exists (select 1 from booking_drivers d left join drivers x on x.id = d.driver_id where d.booking_id = b.id and lower(d.full_name) = lower(v_name) and d.date_of_birth = v_dob) then
    raise exception '% is on this booking already', v_name using errcode = '23514';
  end if;
  v_band := app.age_band(v_age);
  v_before := b.total_due_at_booking_cents;

  insert into drivers (renter_id, full_name, date_of_birth, mobile, email) values (b.renter_id, v_name, v_dob, v_mobile, v_email) returning id into v_driver;
  insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
  values (b.id, v_driver, 'additional', v_name, v_dob, v_age, v_band) returning id into v_bd;
  -- an unsigned line on the agreement becomes the new driver's, and the old link stops working; a signature already given stays as it was given
  update rental_agreement_signers g set booking_driver_id = v_bd, driver_id = v_driver, signer_name = v_name, signer_email = v_email, user_id = null,
         link_version = g.link_version + 1, link_expires_at = now() + make_interval(hours => (app.settings()).booking_driver_link_hours), link_sent_at = null, link_sent_by = null, link_sent_count = 0
   where g.booking_driver_id = o.id and g.signed_at is null;
  update rental_agreement_signers g set booking_driver_id = null where g.booking_driver_id = o.id;
  insert into rental_agreement_signers (agreement_id, signer_role, booking_driver_id, driver_id, signer_name, signer_email)
  select a.id, 'additional_driver', v_bd, v_driver, v_name, v_email from rental_agreements a
   where a.booking_id = b.id and a.status in ('open', 'signed') and not exists (select 1 from rental_agreement_signers g where g.agreement_id = a.id and g.booking_driver_id = v_bd);
  update agreement_version_signers g set status = 'void' from agreement_versions v where v.id = g.version_id and v.booking_id = b.id and g.booking_driver_id = o.id and g.status = 'waiting';
  -- the same fee lines, now in the new driver's name; the young driver fee follows the age
  update booking_line_items l set driver_id = v_driver, description = replace(l.description, o.full_name, v_name)
   where l.booking_id = b.id and l.driver_id = o.driver_id and l.voided_at is null and l.stage in ('booking', 'extension')
     and (l.stage = 'extension' or l.charge_type = 'additional_driver' or v_band is not distinct from o.age_band);
  delete from booking_drivers where id = o.id;
  if v_band is distinct from o.age_band then
    begin
      perform app.sync_booking_price(b.id);
    exception when check_violation then
      -- an offer is out: its next version goes with the new total, as when a main driver is added (7422)
      if app.offer_edit_begin(v_ref, p_by) is null then raise; end if;
      perform app.sync_booking_price(b.id);
      v_offer := true;
    end;
  end if;
  select total_due_at_booking_cents into v_after from bookings where id = b.id;
  if v_after > v_before and not coalesce((p ->> 'fee_agreed')::boolean, false) then
    raise exception 'The new driver''s age adds % to the total (young driver fee). Tell the renter, and call again with fee_agreed true once they say yes', app.money_text(v_after - v_before)
      using errcode = '23514';
  end if;
  if v_offer then perform app.offer_edit_end(v_ref, p_by, 'We changed the additional driver on your offer: please check the new total.'); end if;
  perform app.log_booking_event(b.id, 'booking_change', b.status::text, b.status::text, null, format('%s replaced %s as an additional driver', v_name, o.full_name), p_by, 'staff',
    jsonb_build_object('old_driver_id', o.driver_id, 'driver_id', v_driver, 'total_before_cents', v_before, 'total_after_cents', v_after));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'booking_driver_replace', 'bookings', b.id::text, jsonb_build_object('driver', o.full_name, 'total_cents', v_before), jsonb_build_object('driver', v_name, 'total_cents', v_after));
  return jsonb_build_object('ok', true, 'booking', b.booking_number, 'old_driver', o.full_name, 'new_driver', v_name, 'total_before_cents', v_before, 'total_after_cents', v_after,
    'next', 'The new driver signs from the link in their email. Their licence is checked at the handover: nobody uploads anything again.');
end $$;
revoke all on function app.booking_driver_replace(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_driver_replace(uuid, jsonb) to service_role;
comment on function app.booking_driver_replace(uuid, jsonb) is 'REQ-1531 (7954): replaces an additional driver before the pickup; the new one signs and is checked, the price follows only the young driver fee.';

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7954: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.door(uuid,text,text,text,jsonb)'::regprocedure, $o$  if p_call = 'admin_do' and p_name = 'staff_message' then$o$,
  $n$  if p_call = 'ops_do' and p_name = 'booking_driver_replace' then   -- 7954
    perform app.door_begin(p_user, p_aal);
    return app.booking_driver_replace(p_user, coalesce(p, '{}'::jsonb));
  end if;
  if p_call = 'admin_do' and p_name = 'staff_message' then$n$);
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, 'select case p_tool', $n$select case p_tool
    when 'replace_driver' then '{"call":"ops_do","name":"booking_driver_replace","target":"booking"}'::jsonb$n$);

-- The same day: a renter paid $15 a day for winter tires on a car that is on all-season tires. The add-on was offered on
-- every car with no tire record, as if it had a winter set. It is offered now only where a winter set is on record, on the
-- car or stored (Admin > Maintenance > the car > Tires).
select pg_temp.patch_fn('app.addon_applies(addons,vehicles,timestamptz)'::regprocedure, $o$app.maint_winter_state(v.id) = 'none')$o$, $n$app.maint_winter_state(v.id) in ('none', 'unknown'))$n$);
