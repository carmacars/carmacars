-- 7529: REQ-1335, a charge added, changed or taken off on a confirmed booking never moves the Protection Plan's price by itself.
--
-- app.booking_fees_change and app.booking_custom_fee price the whole booking again after the charge they were asked to change. The Protection Plan has no price
-- of its own on most bookings: it is read from the price table by the main driver's age and today's rates. So when the driver
-- or a rate had changed since the renter paid, taking off a small fee also raised the plan to its new price: the renter owed
-- more after a fee was removed, and the answer did not list the plan as changed (found Dec 24 2026 on a preview).
-- Now the price on the booking is kept while such a call runs (a charge changed, added or taken off, an add-on taken off, the
-- winter tires), unless the call itself changes the plan ("coverage_sold": an amount, or null for the price table's). Nothing
-- is stored: new dates, another car or another coverage still price the plan afresh, and so do requests, offers and Edit the
-- booking, which shows its whole new price.
-- No live row is changed here.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7529: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

-- the plan's price of one booking, kept for the rest of this call: "<booking>:<cents>" in app.plan_hold
create function app.plan_hold_begin(p_booking uuid, p jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_plan bigint;
begin
  perform set_config('app.plan_hold', '', true);
  if coalesce(current_setting('cc.staff_edit', true), '') = '1' or p ->> 'price_step' = 'true'
     or (jsonb_typeof(p -> 'lines') = 'object' and (p -> 'lines') ? 'coverage_sold')
     or not exists (select 1 from bookings where id = p_booking and status::text in ('confirmed', 'on_rent', 'returned', 'closed') and coverage_option = 3) then return; end if;
  v_plan := app.booking_line_key_cents(p_booking, 'coverage_sold');
  if v_plan > 0 then perform set_config('app.plan_hold', p_booking::text || ':' || v_plan, true); end if;
end $$;
create function app.plan_hold_end() returns void language sql security definer set search_path = public, app, pg_temp as $$
  select set_config('app.plan_hold', '', true) $$;
revoke all on function app.plan_hold_begin(uuid, jsonb), app.plan_hold_end() from public, anon, authenticated;
grant execute on function app.plan_hold_begin(uuid, jsonb), app.plan_hold_end() to service_role;

-- a price typed by hand for this booking still wins, and a preview of other dates or another car never sees the hold
select pg_temp.patch_fn('app.booking_price_spec(uuid, jsonb)'::regprocedure,
  'from (select app.booking_price_spec_pre7422(p_booking, p_changes) as spec) s,',
  $new$from (select x.spec || case when coalesce(p_changes, '{}'::jsonb) = '{}'::jsonb and split_part(current_setting('app.plan_hold', true), ':', 1) = p_booking::text
                     then jsonb_build_object('line_overrides', jsonb_build_object('coverage_sold', split_part(current_setting('app.plan_hold', true), ':', 2)::bigint)
                                                               || coalesce(x.spec -> 'line_overrides', '{}'::jsonb)) else '{}'::jsonb end as spec
            from (select app.booking_price_spec_pre7422(p_booking, p_changes) as spec) x) s,$new$);

select pg_temp.patch_fn('app.booking_fees_change(uuid, jsonb)'::regprocedure,
  E'  r := app.booking_fees_change_pre7000(p_by, p);\n',
  E'  perform app.plan_hold_begin(b.id, p);\n  r := app.booking_fees_change_pre7000(p_by, p);\n  perform app.plan_hold_end();\n');
select pg_temp.patch_fn('app.booking_custom_fee(uuid, jsonb)'::regprocedure,
  E'  r := app.booking_custom_fee_pre2940(p_by, p);\n',
  E'  perform app.plan_hold_begin(b.id);\n  r := app.booking_custom_fee_pre2940(p_by, p);\n  perform app.plan_hold_end();\n');
select pg_temp.patch_fn('app.booking_winter_tire_set(uuid, jsonb)'::regprocedure,
  E'  r := app.booking_winter_tire_set_pre7525(p_by, p);\n',
  E'  perform app.plan_hold_begin(b.id);\n  r := app.booking_winter_tire_set_pre7525(p_by, p);\n  perform app.plan_hold_end();\n');
select pg_temp.patch_fn('app.booking_addon_remove(uuid, uuid, text)'::regprocedure,
  E'  r := app.booking_addon_remove_pre7525(p_by, p_row, p_reason);\n',
  E'  perform app.plan_hold_begin((v_ref ->> \'booking\')::uuid);\n  r := app.booking_addon_remove_pre7525(p_by, p_row, p_reason);\n  perform app.plan_hold_end();\n');
