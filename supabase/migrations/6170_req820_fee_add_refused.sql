-- 6170 (REQ-820, owner Dec 6: "when they're switching or adding on fees to a booking or trying to switch coverage through
-- the money tab and pressing change coverage, the prices aren't reflecting properly and it's just skyrocketing").
-- What was found: switching coverage and changing fees never compound (99_pricing_fee_rules checks every switch and fee
-- change on daily, weekly and monthly bookings). The high prices on long bookings are the per-day fees at the full daily
-- price for every day; the owner chose to keep that (decision card, Dec 6 02:22).
-- What is fixed: a fee typed for a line the booking cannot carry (a young driver fee with no driver of that age, delivery
-- with no delivery chosen) was stored and ignored, and the screen said "Saved" with the same total. It is now refused
-- with the reason. No applied migration is edited: app.booking_fees_change is wrapped (_pre6170).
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

alter function app.booking_fees_change(uuid, jsonb) rename to booking_fees_change_pre6170;
create function app.booking_fees_change(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.booking_fees_change_pre6170(p_by, p);
  v_id uuid := (select b.id from bookings b where b.booking_number = r ->> 'booking_number');
  v_missing text;
begin
  if jsonb_typeof(p -> 'lines') = 'object' then
    select string_agg(app.line_key_label(k.key), ', ') into v_missing
      from jsonb_each(p -> 'lines') k
     where jsonb_typeof(k.value) = 'number' and (k.value #>> '{}')::numeric > 0 and app.booking_line_key_cents(v_id, k.key) is null;
    if v_missing is not null then
      raise exception '% cannot be added to this booking: it follows a choice on the booking (a driver of that age, delivery or pickup, the Protection Plan). Make that choice on the booking, or add a charge of its own', v_missing
        using errcode = '23514';
    end if;
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.booking_fees_change(uuid, jsonb)'::regprocedure, 'app.booking_fees_change_pre6170(uuid, jsonb)'::regprocedure);
revoke all on function app.booking_fees_change_pre6170(uuid, jsonb) from public, anon, authenticated;
comment on function app.booking_fees_change(uuid, jsonb) is 'REQ-820 (6170): changes fee lines; a fee typed for a line the booking cannot carry is refused with the reason instead of being ignored.';

-- The Fees card shows a driver fee's suggestion as a price a day times the days, so the amount is not a surprise:
-- the booking's billable days ride along with the fees.
alter function app.booking_fees(uuid, jsonb) rename to booking_fees_pre6170;
create function app.booking_fees(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.booking_fees_pre6170(p_by, p);
begin
  return x || jsonb_build_object('days', (select b.billable_days from bookings b where b.booking_number = x ->> 'booking_number'));
end $$;
select pg_temp.copy_grants('app.booking_fees(uuid, jsonb)'::regprocedure, 'app.booking_fees_pre6170(uuid, jsonb)'::regprocedure);
revoke all on function app.booking_fees_pre6170(uuid, jsonb) from public, anon, authenticated;
