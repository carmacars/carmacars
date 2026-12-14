-- 7113 (REQ-201, BR-7): a charge typed into the Blind Spot agreement updates the booking.
-- The owner: "There should be a way to type directly into the agreement and it updates your data." / "I want to add a
-- winter tire fee to this booking but I can't and the blindspot agreement I can't manually type in the winter tire charge
-- into it". Done when: "typing in the form updates the booking" and the totals match the booking.
-- Until now (0544, 5561) a typed charge box only replaced the printed value: the booking, its total, the insurer invoice
-- and the agreement's own totals (boxes 49, 50, 55) kept the old figures. Now a typed charge box with a home on the
-- booking goes back to the booking through the same functions the booking page uses, and the form then prints the
-- booking's figures again (the typed box is cleared, its change stays in the edit log of 5561):
--   VLF (43), LDW (45), T&LDW (46), PAP/PEC (47), Waiver Saver: app.booking_insurer_fees_set, the rate a day (an
--     insurance replacement only; the database refuses them on a booking the renter pays);
--   Winter tires (44): app.booking_winter_tire_set, the rate a day.
--   The rate box ("<box>-rate") gives the rate a day. The amount box ("<box>-amount") gives it when the amount divides
--   exactly by the booking's billable days; otherwise the amount stays a correction on the form only, as before, and the
--   answer says so (charges_kept_on_form), so nothing is billed at a rate the form does not show.
-- Only a box typed in this save is applied (one sent again unchanged is not), and only the applied box is cleared. The
-- renter who pays is told by the function that writes the charge back: booking_winter_tire_set sends
-- renter_winter_tire_changed (5142) with the new total, and booking_insurer_fees_set refuses a booking the renter pays
-- (0191), so no second notice (renter_charge_added, 7000) is sent here. A write-back the booking refuses (a closed booking, no right to change fees) keeps the typed value on the
-- form and says why. Money stays in the existing functions: their checks, their history lines and the insurer invoice's next version
-- (5561 insurer_follow_booking) apply unchanged. No applied migration is edited: app.blindspot_boxes_save is wrapped.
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

-- the booking charge a typed box belongs to: the insurer fee code, or winter_tire; null for any other box
create function app.blindspot_charge_box(p_box text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case regexp_replace(coalesce(p_box, ''), '-(rate|amount)$', '')
    when '43' then 'vlf' when '45' then 'ldw' when '46' then 'tldw' when '47' then 'pap_pec' when 'waiver' then 'waiver_saver'
    when '44' then 'winter_tire' end
   where p_box ~ '-(rate|amount)$'
$$;

alter function app.blindspot_boxes_save(uuid, jsonb) rename to blindspot_boxes_save_pre7113;
create function app.blindspot_boxes_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_was jsonb := '{}'::jsonb;
  v_out jsonb;
  k text;
  v text;
  v_code text;
  v_cents bigint;
  v_rate bigint;
  v_back jsonb := '[]'::jsonb;
  v_kept jsonb := '[]'::jsonb;
  v_reason text := 'Typed into the Blind Spot agreement';
begin
  if jsonb_typeof(p -> 'boxes') = 'object' then
    select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  end if;
  -- the values already typed before this save: a box sent again unchanged is not typed now, so it is never applied again
  if b.id is not null then
    select coalesce(jsonb_object_agg(o.box, o.value), '{}'::jsonb) into v_was from blindspot_box_overrides o where o.booking_id = b.id;
  end if;
  v_out := app.blindspot_boxes_save_pre7113(p_by, p);
  if b.id is null then return v_out; end if;
  for k, v in select e.key, nullif(btrim(e.value), '') from jsonb_each_text(p -> 'boxes') e order by e.key loop
    v_code := app.blindspot_charge_box(k);
    if v_code is null or v is null or v !~ '^\$?\s*[0-9][0-9,]*(\.[0-9]{1,2})?$' or v = v_was ->> k then continue; end if;
    v_cents := round(replace(regexp_replace(v, '[$\s]', '', 'g'), ',', '')::numeric * 100)::bigint;
    if k like '%-rate' then v_rate := v_cents;
    elsif coalesce(b.billable_days, 0) > 0 and v_cents % b.billable_days = 0 then v_rate := v_cents / b.billable_days;
    else
      v_kept := v_kept || jsonb_build_object('box', k, 'why', format('%s does not divide by the %s day(s) of the booking: type the rate a day to bill it', app.fmt_money(v_cents), coalesce(b.billable_days, 0)));
      continue;
    end if;
    begin
      if v_code = 'winter_tire' then
        perform app.booking_winter_tire_set(p_by, jsonb_build_object('booking', b.id, 'rate_cents', v_rate, 'reason', v_reason));
      else
        perform app.booking_insurer_fees_set(p_by, b.id, jsonb_build_object(v_code, v_rate), v_reason);
      end if;
      -- the booking holds it now: the form prints the booking's figure in this box again (the change stays in the edit log);
      -- a sibling box of the same charge that was not applied keeps its typed value
      perform set_config('app.override_by', p_by::text, true);
      delete from blindspot_box_overrides where booking_id = b.id and box = k;
      perform set_config('app.override_by', '', true);
      v_back := v_back || jsonb_build_object('box', k, 'charge', v_code, 'rate_cents', v_rate);
    exception when others then
      v_kept := v_kept || jsonb_build_object('box', k, 'why', sqlerrm);
    end;
  end loop;
  return v_out || jsonb_build_object('charges_written_back', v_back, 'charges_kept_on_form', v_kept);
end $$;
select pg_temp.copy_grants('app.blindspot_boxes_save(uuid, jsonb)'::regprocedure, 'app.blindspot_boxes_save_pre7113(uuid, jsonb)'::regprocedure);
revoke all on function app.blindspot_boxes_save_pre7113(uuid, jsonb), app.blindspot_charge_box(text) from public, anon, authenticated;
grant execute on function app.blindspot_boxes_save_pre7113(uuid, jsonb), app.blindspot_charge_box(text) to service_role;
