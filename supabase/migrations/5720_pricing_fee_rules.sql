-- 5720_pricing_fee_rules.sql
-- One pricing pass (queue sections 28, 30, 109, 195, 201, 216, 141, 161). REQ-421, 612, 642, 662, 696, 702.
--   1. REQ-421 short-notice tiers: +15% when the pickup is under 12 hours away, +10% from 12 to 48 hours, nothing from 48
--      hours to 14 days, -5% from 14 days (the owner, Dec 1 and Dec 4 10:15). In place on the settings in force and any still to come;
--      the column default follows, so a new install starts so. Bookings keep the percentage they locked (0360).
--   2. REQ-696 young driver fee: each tier $5 a day lower (18 to 20: $35 to $30, 21 to 25: $20 to $15), in the fee defaults
--      and in any car's own override, in place (the audit log keeps the old value); bookings keep their terms.
--   3. REQ-702 extra kilometres cost 0.75% of the car's daily rate on every car: a rate card works it out itself
--      (round(daily rate x 0.0075) in cents, whole cents) whenever its daily rate is set, and the cards in force are
--      brought to it now. Bookings keep the overage they were made with (bookings.overage_cents_per_km).
--   4. REQ-612 Protection Plan price 10% lower in every class and age band, on all dates (the owner, Dec 1 14:21 and Dec 4):
--      every class price in force, in place (the audit log keeps the old value). A car with its own plan price keeps it.
--   5. REQ-642 a renter on card coverage with no confirmed proof is charged the Protection Plan: the coverage switch of
--      0890 does it; its state now says when no proof is confirmed (card_proof_confirmed), so the booking page offers it
--      at once with the reason filled in.
--   6. REQ-662 out-of-province or international licence: staff (not only an Admin) accept it for one booking, with a
--      reason, logged with who and when (primary_swap_decide, action override). Undo stays an Admin's.
-- No applied migration is edited: functions are wrapped (_pre5720).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5720: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. short-notice tiers
alter table program_settings alter column lead_time_tiers
  set default '[{"from_hours": 0, "bps": 1500}, {"from_hours": 12, "bps": 1000}, {"from_hours": 48, "bps": 0}, {"from_hours": 336, "bps": -500}]'::jsonb;
-- in place: the audit log (audit_row) keeps the values before; bookings keep what they locked
update program_settings set lead_time_tiers =
  '[{"from_hours": 0, "bps": 1500}, {"from_hours": 12, "bps": 1000}, {"from_hours": 48, "bps": 0}, {"from_hours": 336, "bps": -500}]'::jsonb
 where effective_from >= (select max(effective_from) from program_settings where effective_from <= app.today());

-- ================================================================ 2. young driver fee, $5 lower
update fee_defaults set amount_cents = greatest(amount_cents - 500, 0), cap_cents = case when cap_cents is null then null else greatest(cap_cents - 500, 0) end
 where fee_type_code in ('young_driver_18_20', 'young_driver_21_25') and amount_cents is not null and (effective_to is null or effective_to > app.today());
update vehicle_fee_overrides set amount_cents = greatest(amount_cents - 500, 0)
 where fee_type_code in ('young_driver_18_20', 'young_driver_21_25') and amount_cents is not null
   and effective_from <= app.today() and (effective_to is null or effective_to > app.today());

-- ================================================================ 3. extra kilometres: 0.75% of the daily rate
create or replace function app.overage_cents_for(p_daily_cents bigint) returns integer
language sql immutable as $$ select round(p_daily_cents * 0.0075)::integer $$;
comment on function app.overage_cents_for(bigint) is 'The extra-kilometre price of a car (REQ-702, 5720): 0.75% of its daily rate, in whole cents.';

create or replace function app.rate_card_overage() returns trigger
language plpgsql as $$
begin
  new.overage_cents_per_km := app.overage_cents_for(new.daily_rate_cents);
  return new;
end $$;
drop trigger if exists rate_cards_overage on rate_cards;
create trigger rate_cards_overage before insert or update of daily_rate_cents, overage_cents_per_km on rate_cards
  for each row execute function app.rate_card_overage();

-- the old per-class range of the price of a kilometre (luxury and exotic) no longer applies: the price follows the daily rate
update fee_defaults set min_cents = null, max_cents = null, note = coalesce(note, '') || ' (5720: the rate card sets it: 0.75% of the daily rate)'
 where fee_type_code = 'mileage_overage' and (min_cents is not null or max_cents is not null);

update rate_cards set overage_cents_per_km = app.overage_cents_for(daily_rate_cents)
 where (effective_to is null or effective_to > now()) and overage_cents_per_km is distinct from app.overage_cents_for(daily_rate_cents);

-- the price of a kilometre now moves with the daily rate: an ad needs updating for it by the same share as a rate, not for any change
select pg_temp.patch_fn('app.ad_change_reason(jsonb, jsonb, integer)'::regprocedure,
  $o$('overage', 'Extra km', false)$o$, $n$('overage', 'Extra km', true)$n$);

-- ================================================================ 4. Protection Plan, 10% lower on every class price in force
update coverage_prices set amount_cents = round(amount_cents * 0.9), updated_at = now()
 where vehicle_id is null and class_code is not null and (effective_to is null or effective_to > app.today());

-- ================================================================ 5. no proof of card coverage
alter function app.coverage_switch_state(uuid, jsonb) rename to coverage_switch_state_pre5720;
create function app.coverage_switch_state(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.coverage_switch_state_pre5720(p_by, p);
begin
  return v || jsonb_build_object('card_proof_confirmed', coalesce((v ->> 'option')::smallint, 0) = 2 and exists (
    select 1 from coverage_proofs cp join bookings b on b.id = cp.booking_id
     where b.booking_number = v ->> 'booking_number' and cp.coverage_option = 2 and cp.status = 'confirmed'));
end $$;
select pg_temp.copy_grants('app.coverage_switch_state(uuid, jsonb)'::regprocedure, 'app.coverage_switch_state_pre5720(uuid, jsonb)'::regprocedure);

-- ================================================================ 6. a licence from outside Ontario, accepted by staff
alter function app.primary_swap_decide(uuid, jsonb) rename to primary_swap_decide_pre5720;
create function app.primary_swap_decide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_r jsonb;
begin
  -- staff accept (override) for one booking, as they allow a debit card; undo stays with an Admin
  if p ->> 'action' = 'override' and app.user_is_staff(p_by) and not app.user_is_admin(p_by) then
    perform set_config('app.staff_view', p_by::text, true);
    v_r := app.primary_swap_decide_pre5720(p_by, p);
    perform set_config('app.staff_view', '', true);
    return v_r;
  end if;
  return app.primary_swap_decide_pre5720(p_by, p);
end $$;
select pg_temp.copy_grants('app.primary_swap_decide(uuid, jsonb)'::regprocedure, 'app.primary_swap_decide_pre5720(uuid, jsonb)'::regprocedure);
