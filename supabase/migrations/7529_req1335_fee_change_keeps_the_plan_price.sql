-- 7529: REQ-1335, a charge added, changed or taken off on a confirmed booking never moves the Protection Plan's price by itself.
--
-- app.booking_fees_change and app.booking_custom_fee price the whole booking again after the charge they were asked to change. The Protection Plan has no price
-- of its own on most bookings: it is read from the price table by the main driver's age and today's rates. So when the driver
-- or a rate had changed since the renter paid, taking off a small fee also raised the plan to its new price: the renter owed
-- more after a fee was removed, and the answer did not list the plan as changed (found Dec 24 2026 on a preview).
-- Now the price the renter agreed to stays, as an amount kept with the booking, unless the call itself changes the plan
-- ("coverage_sold": an amount, or null for the price table's). Requests and offers still follow the price table, and so does
-- Edit the booking, which shows its whole new price.
-- No live row is changed here.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7529: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.plan_price_hold(p_by uuid, p_booking uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_plan bigint;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.status::text not in ('confirmed', 'on_rent', 'returned') or b.coverage_option is distinct from 3 then return; end if;
  v_plan := app.booking_line_key_cents(b.id, 'coverage_sold');
  if coalesce(v_plan, 0) = 0 or v_plan is not distinct from (app.coverage_plan_line(b.id) ->> 'amount_cents')::bigint then return; end if;
  insert into booking_line_overrides as o (booking_id, line_key, total_cents, reason, set_by)
  values (b.id, 'coverage_sold', v_plan, 'The price the renter agreed to, kept when another charge changed', p_by)
  on conflict (booking_id, line_key) do update set total_cents = excluded.total_cents, reason = excluded.reason, set_by = excluded.set_by, set_at = now();
end $$;
revoke all on function app.plan_price_hold(uuid, uuid) from public, anon, authenticated;
grant execute on function app.plan_price_hold(uuid, uuid) to service_role;

-- a fee changed, taken off or added by its name (a change of car is its own step: the plan follows the new car)
select pg_temp.patch_fn('app.booking_fees_change(uuid, jsonb)'::regprocedure,
  E'  r := app.booking_fees_change_pre7000(p_by, p);\n',
  E'  if coalesce(current_setting(\'cc.staff_edit\', true), \'\') <> \'1\' and p ->> \'price_step\' is distinct from \'true\' then perform app.plan_price_hold(p_by, b.id); end if;\n'
  || E'  r := app.booking_fees_change_pre7000(p_by, p);\n');
-- a charge of its own
select pg_temp.patch_fn('app.booking_custom_fee(uuid, jsonb)'::regprocedure,
  E'  r := app.booking_custom_fee_pre2940(p_by, p);\n',
  E'  perform app.plan_price_hold(p_by, b.id);\n  r := app.booking_custom_fee_pre2940(p_by, p);\n');
