-- 5721_holiday_price_uplift.sql
-- REQ-612 (queue sections 30 and 109): holiday pricing is final. "You should be able to figure out the dates yourself for
-- holidays" (the owner, Dec 4).
--   1. Each holiday of the rewards calendar (reward_holidays, 3001: its date rules, Easter included, give the dates every year)
--      gets an uplift in basis points (uplift_bps, 0 = none). Its window is the holiday weekend of 3001 (a Monday holiday from the
--      Saturday, a Friday or Saturday holiday to the Sunday or Monday, otherwise the day before to the day after).
--   2. A pickup (Toronto date) inside a window adds that percentage to the lead-time percentage of 0360: one line on the
--      rental charge, worded "Holiday pricing +10%" (or "Short-notice and holiday pricing +25%" when both apply), locked on the
--      request with the rest of the lead-time percentage (bookings.lead_time_holiday_bps keeps the holiday part for the words).
--      Everything 0360 and 2370 say about that line holds: not on an Owner Booking, an insurer's booking, a price staff typed,
--      or a car whose lead-time mode is off; staff set the percentage on a request; the waiver of the short-notice upcharge
--      takes the whole positive percentage away.
--   3. Christmas Eve, New Year's Eve and Valentine's Day carry 10% and nothing else (uplift_only: no rewards discount or notice).
--   4. The seeded uplifts are in the update below; an Admin changes them in place (Settings, Rewards holidays).
-- No applied migration is edited: functions are wrapped (_pre5721) or patched with pg_temp.patch_fn.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5721: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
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

-- ================================================================ 1. the uplifts
alter table reward_holidays add column if not exists uplift_bps integer not null default 0 check (uplift_bps between 0 and 5000);
comment on column reward_holidays.uplift_bps is 'Holiday pricing (5721): the rental charge of a pickup inside this holiday''s window costs this many basis points more (1000 = 10%). 0: none.';
-- days that only carry the uplift (no rewards discount, no rewards notice): Christmas Eve, New Year's Eve, Valentine's Day (10%)
alter table reward_holidays add column if not exists uplift_only boolean not null default false;
comment on column reward_holidays.uplift_only is 'A day that only carries holiday pricing (5721): the rewards discount and the rewards notices skip it.';
insert into reward_holidays (code, name, kind, month, day, enabled, sort, uplift_only, uplift_bps) values
  ('christmas_eve', 'Christmas Eve', 'fixed', 12, 24, true, 11, true, 1000),
  ('new_years_eve', 'New Year''s Eve', 'fixed', 12, 31, true, 12, true, 1000),
  ('valentines_day', 'Valentine''s Day', 'fixed', 2, 14, true, 13, true, 1000)
on conflict (code) do nothing;
alter function app.reward_holidays_between(date, date) rename to reward_holidays_between_pre5721;
create function app.reward_holidays_between(p_from date, p_to date)
returns table(code text, name text, on_date date, w_from date, w_to date)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select x.code, x.name, x.on_date, x.w_from, x.w_to from app.reward_holidays_between_pre5721(p_from, p_to) x
    join reward_holidays h on h.code = x.code where not h.uplift_only order by x.w_from, h.sort
$$;
select pg_temp.copy_grants('app.reward_holidays_between(date, date)'::regprocedure, 'app.reward_holidays_between_pre5721(date, date)'::regprocedure);

alter table bookings add column if not exists lead_time_holiday_bps integer check (lead_time_holiday_bps between 0 and 5000);
comment on column bookings.lead_time_holiday_bps is 'The holiday part of lead_time_bps (5721), kept for the words of the price line.';

-- peak holidays 15%, the others 10% (the owner's choice, Dec 4)
update reward_holidays set uplift_bps = case when code in ('christmas', 'boxing_day', 'new_year', 'thanksgiving') then 1500 else 1000 end where enabled;

-- ================================================================ 2. the money
-- {bps, name} for a pickup: the biggest uplift of the holiday windows that hold its Toronto date
create function app.holiday_uplift_for(p_pickup timestamptz) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select jsonb_build_object('bps', rh.uplift_bps, 'name', x.name)
                     from app.reward_holidays_between_pre5721(app.local_date(p_pickup), app.local_date(p_pickup)) x
                     join reward_holidays rh on rh.code = x.code
                    where rh.uplift_bps > 0 order by rh.uplift_bps desc, x.name limit 1),
                  jsonb_build_object('bps', 0, 'name', null))
$$;

revoke all on function app.holiday_uplift_for(timestamptz) from public, anon, authenticated;
grant execute on function app.holiday_uplift_for(timestamptz) to service_role;

alter function app.lead_time_for(uuid, timestamptz, timestamptz) rename to lead_time_for_pre5721;
create function app.lead_time_for(p_vehicle uuid, p_pickup timestamptz, p_at timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  r jsonb := app.lead_time_for_pre5721(p_vehicle, p_pickup, p_at);
  h jsonb;
  v_h integer;
begin
  if r ->> 'source' in ('off', 'car_off') or p_pickup is null then return r || jsonb_build_object('holiday_bps', 0); end if;
  h := app.holiday_uplift_for(p_pickup);
  v_h := coalesce((h ->> 'bps')::integer, 0);
  return r || jsonb_build_object('bps', least((r ->> 'bps')::integer + v_h, 5000), 'holiday_bps', v_h, 'holiday', h ->> 'name');
end $$;
select pg_temp.copy_grants('app.lead_time_for(uuid, timestamptz, timestamptz)'::regprocedure, 'app.lead_time_for_pre5721(uuid, timestamptz, timestamptz)'::regprocedure);

create function app.lead_time_text(p_bps integer, p_holiday integer) returns text
language sql immutable as $$
  select case when coalesce(p_holiday, 0) > 0 and coalesce(p_bps, 0) > 0
              then case when p_bps > p_holiday then 'Short-notice and holiday pricing +' else 'Holiday pricing +' end || app.fmt_pct(p_bps)
              else app.lead_time_text(p_bps) end
$$;

-- the line's words and the locks
select pg_temp.patch_fn('app.price_lines_pre1200(jsonb)'::regprocedure, $o$app.lead_time_text(v_bps)$o$,
  $n$app.lead_time_text(v_bps, nullif(p ->> 'lead_time_holiday_bps', '')::integer)$n$);
select pg_temp.patch_fn('app.price_quote_pre1202(uuid, timestamptz, timestamptz, jsonb)'::regprocedure,
  $o$'lead_time_hours', app.lead_time_hours(p_pickup),$o$,
  $n$'lead_time_hours', app.lead_time_hours(p_pickup),
    'lead_time_holiday_bps', (app.quote_lead_time(p_vehicle, p_pickup, o) ->> 'holiday_bps')::integer,   -- 5721$n$);
select pg_temp.patch_fn('app.booking_price_spec_pre1205(uuid, jsonb)'::regprocedure,
  $o$'lead_time_hours', b.lead_time_hours)$o$, $n$'lead_time_hours', b.lead_time_hours, 'lead_time_holiday_bps', b.lead_time_holiday_bps)$n$);
select pg_temp.patch_fn('app.bookings_lead_time_lock()'::regprocedure,
  $o$new.lead_time_bps := nullif((l ->> 'bps')::integer, 0);$o$,
  $n$new.lead_time_bps := nullif((l ->> 'bps')::integer, 0);
    new.lead_time_holiday_bps := nullif((l ->> 'holiday_bps')::integer, 0);$n$);
select pg_temp.patch_fn('app.booking_lead_time_set(uuid, uuid, integer, boolean)'::regprocedure,
  $o$update bookings set lead_time_bps = nullif((l ->> 'bps')::integer, 0), lead_time_hours = (l ->> 'hours')::numeric,$o$,
  $n$update bookings set lead_time_bps = nullif((l ->> 'bps')::integer, 0), lead_time_holiday_bps = nullif((l ->> 'holiday_bps')::integer, 0), lead_time_hours = (l ->> 'hours')::numeric,$n$);
select pg_temp.patch_fn('app.booking_lead_time_set(uuid, uuid, integer, boolean)'::regprocedure,
  $o$lead_time_source = 'staff' where id = b.id;$o$, $n$lead_time_source = 'staff', lead_time_holiday_bps = null where id = b.id;$n$);
