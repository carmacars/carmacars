-- REQ-1563: the Protection Plan was sold on rentals with an 18 year old driver, although it covers drivers aged 19 to 75. Only the
-- policy step noticed, after the renter had paid. Now the plan cannot be put on such a booking at all: not by a request, an
-- offer, a switch or an added driver. Bookings that have it already are not changed. The age range is in one place.
create function app.plan_age_ok(p_age integer) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$ select p_age is null or p_age between 19 and 75 $$;

-- what stops the plan on this booking because of a driver's age (every driver named, and the renter), or null
create function app.plan_age_block(b bookings) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select 'The Protection Plan covers drivers aged 19 to 75: choose your own policy with OPCF 27, or credit card coverage.'
   where exists (select 1 from unnest(app.cover_ages(b)) a where not app.plan_age_ok(a))
      or exists (select 1 from booking_drivers d where d.booking_id = b.id
                  and not app.plan_age_ok(coalesce(d.age_at_pickup, app.age_on(d.date_of_birth, app.local_date(b.pickup_at)))))
$$;

-- a driver added, or a date of birth corrected, on a booking that has the plan and is not handed over
create function app.booking_driver_plan_age() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  select * into b from bookings where id = new.booking_id;
  -- a date of birth first filled in, or corrected for a driver who was outside the ages already, is never blocked: it is the record
  if tg_op = 'UPDATE' and (coalesce(old.age_at_pickup::text, old.date_of_birth::text) is null
       or not app.plan_age_ok(coalesce(old.age_at_pickup, app.age_on(old.date_of_birth, app.local_date(b.pickup_at))))) then return new; end if;
  if b.coverage_option = 3 and b.booking_type <> 'owner' and b.status::text not in ('on_rent', 'returned', 'closed', 'cancelled', 'expired', 'declined', 'no_show')
     and not app.plan_age_ok(coalesce(new.age_at_pickup, app.age_on(new.date_of_birth, app.local_date(b.pickup_at)))) then
    raise exception 'The Protection Plan covers drivers aged 19 to 75: change the coverage of this booking first, to their own policy with OPCF 27 or credit card coverage.'
      using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function app.plan_age_ok(integer), app.plan_age_block(bookings), app.booking_driver_plan_age() from public, anon, authenticated;
grant execute on function app.plan_age_ok(integer), app.plan_age_block(bookings), app.booking_driver_plan_age() to service_role;
create trigger booking_drivers_plan_age before insert or update of date_of_birth, age_at_pickup on booking_drivers
  for each row execute function app.booking_driver_plan_age();

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- every way the plan gets on a booking; a rental that is out or over is only recorded as it was
select pg_temp.patch_fn('app.bookings_rentalcover_cap()'::regprocedure, '  return new;
end', $q$  if new.coverage_option = 3 and new.booking_type <> 'owner' and (tg_op = 'INSERT' or old.coverage_option is distinct from 3)
     and new.status::text not in ('on_rent', 'returned', 'closed') and app.plan_age_block(new) is not null then   -- 8019
    raise exception '%', app.plan_age_block(new) using errcode = '23514';
  end if;
  return new;
end$q$);

-- the switch says why before it is pressed
select pg_temp.patch_fn('app.protection_block(bookings,integer,text)'::regprocedure, '    if not app.protection_plan_priced(b.id) then',
  '    if app.plan_age_block(b) is not null then return app.plan_age_block(b); end if;   -- 8019
    if not app.protection_plan_priced(b.id) then');
select pg_temp.patch_fn('app.cover_excluded(bookings)'::regprocedure, 'unnest(app.cover_ages(b)) a where a < 19 or a > 75)', 'unnest(app.cover_ages(b)) a where not app.plan_age_ok(a))');

-- the request form shows it at the coverage
select pg_temp.patch_fn('app.request_refusal(text,text,jsonb)'::regprocedure, $q$  elsif m ~* 'how damage to the car will be covered' then$q$,
  $q$  elsif m ~* 'Protection Plan covers drivers aged' then
    v_code := 'coverage_age'; v_field := 'coverage'; v_msg := 'The Protection Plan covers drivers aged 19 to 75: choose your own policy with OPCF 27, or credit card coverage.';
  elsif m ~* 'how damage to the car will be covered' then$q$);
