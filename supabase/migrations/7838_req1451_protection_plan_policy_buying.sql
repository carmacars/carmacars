-- 7838 (REQ-1451, the owner Dec 26 2026): the RentalCover policy behind the Protection Plan is bought by itself.
--   * Only bookings confirmed from this migration on. Earlier ones were sorted by hand and are left alone.
--   * The job /api/jobs/cover asks public.server_cover_sweep every five minutes. With the partner key and the production
--     address set, a paid plan booking is claimed ('buying') and bought once. Otherwise, or when anything is in doubt, a
--     person gets an Admin To do with the details. A purchase is never retried by itself: it spends money.
--   * A policy is recorded on the booking (number here, the document under Photos and files).
--   * Once buying is connected, the plan is confirmed only when a policy is recorded. Until then confirmation is unchanged.

create table cover_autobuy (
  one boolean primary key default true check (one),
  from_at timestamptz not null default now(),
  connected_at timestamptz,
  -- ships off: an Admin switches it on (Settings, RentalCoverage). Nothing is bought while off.
  enabled boolean not null default false,
  daily_limit_cents bigint not null default 50000 check (daily_limit_cents >= 0),
  updated_by uuid references users(id)
);
create index cover_autobuy_updated_by on cover_autobuy (updated_by);
insert into cover_autobuy default values;

create table cover_policies (
  booking_id uuid primary key references bookings(id) on delete cascade,
  status text not null check (status in ('buying', 'pending', 'bought', 'manual', 'cancel')),
  reason text,
  reference text,
  policy_number text,
  wording_url text,
  cost_cents bigint check (cost_cents is null or cost_cents >= 0),
  from_at timestamptz not null,
  to_at timestamptz not null,
  bought_by uuid references users(id),
  -- what the policy was bought for: a change raises a To do; sent: a purchase may exist at RentalCover
  sent boolean not null default false,
  sent_at timestamptz,
  -- passed every check: with the switch on and the key set it would have been bought
  would_buy boolean not null default false,
  vehicle_id uuid references vehicles(id),
  ages integer[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cover_policies_bought_by on cover_policies (bought_by);
create index cover_policies_vehicle on cover_policies (vehicle_id);
alter table cover_autobuy enable row level security;
alter table cover_policies enable row level security;
revoke all on cover_autobuy, cover_policies from anon, authenticated;
grant all on cover_autobuy, cover_policies to service_role;
grant select on cover_policies to authenticated;
create policy admin_all on cover_policies for select to authenticated using (app.is_admin());
create policy admin_all on cover_autobuy for select to authenticated using (app.is_admin());
grant select on cover_autobuy to authenticated;
create trigger audit_cover_autobuy after insert or update or delete on cover_autobuy for each row execute function app.audit_row();
create trigger audit_cover_policies after insert or update or delete on cover_policies for each row execute function app.audit_row();
comment on table cover_policies is 'The RentalCover policy of a Protection Plan booking (REQ-1451): bought by the job or recorded by an Admin.';
comment on table cover_autobuy is 'REQ-1451: bookings confirmed from from_at need a recorded policy; connected_at is set while automatic buying is connected.';

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('cover_buy', 'admin', 'Buy the RentalCover policy', 'high', 'opening_minutes', 240,
   'REQ-1451: a paid Protection Plan has no RentalCover policy and it was not bought by itself. Buy it, then record the number on the booking.', 'person', 'Closes itself when the policy is recorded', 'Buying a policy spends money at RentalCover: only an Admin pays.'),
  ('cover_missing', 'admin', 'Pickup within 24 hours with no RentalCover policy', 'urgent', 'opening_minutes', 60,
   'REQ-1451: the car goes out within a day and no policy is recorded for its Protection Plan.', 'person', 'Closes itself when the policy is recorded', 'Buying a policy spends money at RentalCover: only an Admin pays.'),
  ('cover_fix', 'admin', 'Change or cancel a RentalCover policy', 'high', 'opening_minutes', 240,
   'REQ-1451: the booking changed after its policy was bought. Change or cancel the policy at RentalCover.', 'person', 'Closes itself when the policy is recorded again', 'Buying a policy spends money at RentalCover: only an Admin pays.')
on conflict (task_type) do update set queue = excluded.queue, title = excluded.title, priority = excluded.priority,
  due_kind = excluded.due_kind, due_amount = excluded.due_amount, description = excluded.description,
  auto_close = excluded.auto_close, auto_close_note = excluded.auto_close_note, admin_only = excluded.admin_only;

-- the booking has a Protection Plan that is still to run
create function app.cover_applies(b public.bookings) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.coverage_option = 3 and b.booking_type <> 'owner' and not b.is_placeholder and not b.is_test and not app.booking_is_test(b.id)
     and b.status in ('confirmed', 'on_rent')
     and exists (select 1 from booking_line_items li where li.booking_id = b.id and li.charge_type = 'coverage_sold' and li.voided_at is null)
$$;

-- paid in full, so a plan added after the payment waits for its difference
create function app.cover_paid(b public.bookings) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  -- less what was refunded
  select coalesce(x.net, 0) > 0 and x.net >= b.renter_due_at_booking_cents
    from (select sum(case p.kind when 'refund' then -p.amount_cents else p.amount_cents end) as net from payments p
           where p.booking_id = b.id and p.purpose = 'booking_total' and p.kind in ('charge', 'refund') and p.status = 'succeeded') x
$$;

-- every driver's age at pickup, the renter first
create function app.cover_ages(b public.bookings) returns integer[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select array_agg(x.age order by x.first desc, x.age) from (
    select true as first, extract(year from age((b.pickup_at at time zone 'America/Toronto')::date, r.date_of_birth))::integer as age
      from renters r where r.id = b.renter_id and r.date_of_birth is not null
    union all
    select false, coalesce(d.age_at_pickup, extract(year from age((b.pickup_at at time zone 'America/Toronto')::date, d.date_of_birth))::integer)
      from booking_drivers d where d.booking_id = b.id and d.role <> 'renter' and coalesce(d.age_at_pickup::text, d.date_of_birth::text) is not null
  ) x
$$;

-- why RentalCover's own terms exclude this booking (null: they do not). rentalcover.com/en/restricted-vehicle-types,
-- rentalcover.com/policy-wording/intact-cdi and
-- files.rentalcover.com/terms/RC_Policy_Terms.pdf, read Dec 26 2026. A quote carries no car, so this is checked here.
create function app.cover_excluded(b public.bookings) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when exists (select 1 from vehicles v where v.id = b.vehicle_id and (v.class::text in ('luxury', 'exotic')
         or lower(v.make) ~ '^(alfa romeo|aston martin|bentley|corvette|ferrari|jaguar|lamborghini|lotus|maserati|porsche|rolls[ -]?royce)'
         or lower(v.model) like '%corvette%' or (lower(v.make) = 'bmw' and lower(v.model) ~ '^m[0-9]')))
      then 'RentalCover''s rules exclude this car (luxury, exotic or high-performance). Do not buy it there without their written yes: arrange other cover.'
    when exists (select 1 from vehicles v where v.id = b.vehicle_id and v.class::text = 'pickup')
      then 'RentalCover''s policy wording excludes trucks. Arrange other cover.'
    when b.return_at > b.pickup_at + interval '365 days'
      then 'RentalCover covers a rental of at most 365 days. Arrange other cover.'
    when exists (select 1 from unnest(app.cover_ages(b)) a where a < 19 or a > 75)
      then 'RentalCover covers drivers aged 19 to 75 only, and a driver is outside that. Arrange other cover.'
    when exists (select 1 from renters r where r.id = b.renter_id and upper(btrim(coalesce(r.province, ''))) in ('QC', 'QUEBEC', 'QUÉBEC'))
      then 'RentalCover is not sold to Québec residents. Arrange other cover.'
  end
$$;

-- the To do: everything needed to buy the policy by hand
create function app.cover_todo(p_booking uuid, p_type text default 'cover_buy') returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; c cover_policies; r renters; v vehicles; v_plan bigint;
begin
  select * into b from bookings where id = p_booking;
  select * into c from cover_policies where booking_id = p_booking;
  select * into r from renters where id = b.renter_id;
  select * into v from vehicles where id = b.vehicle_id;
  select coalesce(sum(li.amount_cents), 0) into v_plan from booking_line_items li where li.booking_id = b.id and li.charge_type = 'coverage_sold' and li.voided_at is null;
  perform app.raise_task(p_type => p_type,
    p_title => left(format(case p_type when 'cover_missing' then '%s: pickup %s and no RentalCover policy' else '%s: buy the RentalCover policy before %s' end,
                           b.booking_number, app.fmt_at(b.pickup_at)), 200),
    p_detail => concat_ws(E'\n',
      coalesce(c.reason, 'No policy is recorded.'),
      'After buying: record the policy number on the booking page (Protection Plan policy) and add the document under Photos and files.',
      format('Renter: %s, born %s, %s, %s', r.legal_name, coalesce(r.date_of_birth::text, 'unknown'), coalesce(r.email, 'no email'), coalesce(r.mobile, 'no phone')),
      'Address: ' || coalesce(nullif(concat_ws(', ', r.address_line1, r.address_line2, r.city, r.province, r.postal_code, r.country), ''), 'not on file'),
      'Driver ages at pickup: ' || coalesce(array_to_string(app.cover_ages(b), ', '), 'unknown'),
      format('Cover from %s to %s (Toronto)', app.fmt_at(b.pickup_at), app.fmt_at(b.return_at)),
      format('Car: %s', concat_ws(' ', v.year::text, v.make, v.model)),
      format('The plan on the booking: %s.', app.fmt_money(v_plan))),
    p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id,
    p_due_at => greatest(least(b.pickup_at - interval '24 hours', now() + interval '4 hours'), now() + interval '30 minutes'),
    p_priority => case when b.pickup_at < now() + interval '24 hours' then 'urgent' else 'high' end,
    p_dedupe => p_type || ':' || b.id);
end $$;

-- a policy is now on the booking: the To dos close and the plan is confirmed
create function app.cover_recorded(p_booking uuid, p_by uuid, p_by_hand boolean) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.resolve_tasks(array['cover_buy', 'cover_missing'], p_booking, p_by, 'The RentalCover policy is recorded');
  -- a change or cancellation is closed only by a person recording the policy; the insurer's answer closes only the wait
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'The RentalCover policy is recorded'
   where booking_id = p_booking and task_type = 'cover_fix' and status in ('open', 'in_progress', 'waiting')
     and (p_by_hand or dedupe_key = 'cover_fix:' || p_booking || ':pending');
  perform app.protection_plan_autoconfirm(p_booking);
end $$;

-- the job's one call: what to buy now and what to look up, and the To dos kept true
create function public.server_cover_sweep(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_connected boolean := coalesce((p ->> 'connected')::boolean, false);
  v_on boolean; v_would boolean; v_from timestamptz; b bookings; c cover_policies; r renters; v_reason text; v_buy jsonb := '[]'; v_key text;
begin
  update cover_autobuy set connected_at = case when v_connected and enabled then coalesce(connected_at, now()) end where one
    returning from_at, enabled into v_from, v_on;

  -- a purchase that never answered: a person looks before anything is bought again
  for c in update cover_policies set status = 'manual', updated_at = now(),
             reason = case when sent then 'The purchase was sent and no answer was recorded. Look in RentalCover before buying, so it is not bought twice.'
                           else 'The purchase was not sent: buy it by hand.' end
            where status = 'buying' and updated_at < now() - interval '15 minutes' returning * loop
    perform app.cover_todo(c.booking_id);
  end loop;

  -- new paid plan bookings, a few a tick
  for b in select x.* from bookings x
            where x.confirmed_at >= v_from and x.coverage_option = 3 and x.status in ('confirmed', 'on_rent') and x.return_at > now()
              -- bought once paid; an unpaid one (pay later, another way of paying) reaches a person a day before pickup
              and app.cover_applies(x) and (app.cover_paid(x) or x.pickup_at < now() + interval '24 hours') and not exists (select 1 from cover_policies y where y.booking_id = x.id)
            order by x.pickup_at limit 5 loop
    select * into r from renters where id = b.renter_id;
    v_reason := coalesce(app.cover_excluded(b),
      case when not app.cover_paid(b) then 'The booking is not paid in full: check the money, then buy it by hand.'
           when exists (select 1 from booking_drivers d where d.booking_id = b.id and d.role <> 'renter' and d.age_at_pickup is null and d.date_of_birth is null)
             then 'A driver has no date of birth on file.'
           when cardinality(app.cover_ages(b)) > 3 then 'There are more than three drivers: RentalCover''s quote takes three.'
           when r.date_of_birth is null or coalesce(btrim(r.email), '') = '' or coalesce(btrim(r.address_line1), '') = ''
             or coalesce(btrim(r.city), '') = '' or coalesce(btrim(r.postal_code), '') = '' or position(' ' in btrim(r.legal_name)) = 0
             then 'The renter''s full name, date of birth, email or address is missing.' end);
    v_would := v_reason is null;
    v_reason := coalesce(v_reason, case when not v_on then 'Automatic buying is switched off: buy it by hand.'
                                        when not v_connected then 'Automatic buying is not connected yet: buy it by hand.' end);
    insert into cover_policies (booking_id, status, reason, from_at, to_at, would_buy, vehicle_id, ages)
    values (b.id, case when v_reason is null then 'buying' else 'manual' end, v_reason, b.pickup_at, b.return_at, v_would, b.vehicle_id, app.cover_ages(b))
    on conflict (booking_id) do nothing;
    continue when not found;
    if v_reason is not null then perform app.cover_todo(b.id); continue; end if;
    v_buy := v_buy || jsonb_build_object('booking', b.id, 'number', b.booking_number,
      'from_date', to_char(b.pickup_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI:SS'),
      'to_date', to_char(b.return_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI:SS'),
      'ages', to_jsonb(app.cover_ages(b)),
      'first_name', split_part(btrim(r.legal_name), ' ', 1), 'last_name', btrim(substr(btrim(r.legal_name), position(' ' in btrim(r.legal_name)) + 1)),
      'email', r.email, 'phone', r.mobile, 'address1', r.address_line1, 'address2', r.address_line2, 'city', r.city, 'region', r.province,
      'postal_code', r.postal_code,
      'car', (select concat_ws(' ', v.year::text, v.make, v.model) from vehicles v where v.id = b.vehicle_id),
      'value_cents', (app.vehicle_cover_value(b.vehicle_id) ->> 'value_cents')::bigint,
      'paid_cents', (select coalesce(sum(li.amount_cents), 0) from booking_line_items li where li.booking_id = b.id and li.charge_type = 'coverage_sold' and li.voided_at is null));
  end loop;

  -- rows whose booking moved on
  for c in select * from cover_policies where status <> 'buying' loop
    select * into b from bookings where id = c.booking_id;
    v_key := null;
    if b.status in ('cancelled', 'declined', 'expired') or (b.status in ('confirmed', 'on_rent') and b.coverage_option is distinct from 3) then
      if c.status <> 'cancel' then
        perform app.resolve_tasks(array['cover_buy', 'cover_missing'], b.id, null, 'The booking no longer has the plan', true);
        -- never sent: forget it. Sent: the row stays, so it is never bought by itself again.
        if not c.sent then delete from cover_policies where booking_id = c.booking_id; continue; end if;
        v_reason := 'The booking was cancelled or no longer has the plan: cancel the policy at RentalCover.';
        update cover_policies set status = 'cancel', reason = v_reason, updated_at = now() where booking_id = c.booking_id;
        perform app.raise_task(p_type => 'cover_fix', p_title => format('%s: check the RentalCover policy', b.booking_number),
          p_detail => concat_ws(E'\n', v_reason, 'Policy: ' || coalesce(c.policy_number, c.reference, 'no number recorded')),
          p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_dedupe => 'cover_fix:' || b.id || ':cancel');
      end if;
      continue;
    end if;
    if c.status = 'cancel' then
      -- the plan came back: the old policy may be cancelled by now, so a person looks
      if app.cover_applies(b) then
        update tasks set status = 'done', completed_at = now(), completion_note = 'The plan is on the booking again'
         where booking_id = b.id and task_type = 'cover_fix' and status in ('open', 'in_progress', 'waiting');
        update cover_policies set status = 'manual', updated_at = now(),
               reason = 'The plan is on the booking again. Check at RentalCover whether the old policy is still in force: record it, or buy a new one.'
         where booking_id = c.booking_id;
        perform app.cover_todo(b.id);
      end if;
      continue;
    end if;
    if b.status in ('confirmed', 'on_rent') and c.status in ('bought', 'pending')
          and (b.return_at > c.to_at or b.pickup_at < c.from_at or b.vehicle_id is distinct from c.vehicle_id or app.cover_ages(b) is distinct from c.ages) then
      v_key := 'cover_fix:' || b.id || ':' || md5(concat_ws('|', b.pickup_at, b.return_at, b.vehicle_id, app.cover_ages(b)));
      v_reason := format('The dates, car or drivers changed after the policy was bought (now %s to %s). Change it at RentalCover, then record it again.', app.fmt_at(b.pickup_at), app.fmt_at(b.return_at));
    end if;
    if v_key is null and c.status = 'pending' and (c.created_at < now() - interval '24 hours' or b.pickup_at < now() + interval '24 hours') then
      v_key := 'cover_fix:' || b.id || ':pending';
      v_reason := 'The policy was bought but the insurer has not confirmed it. Check it in RentalCover. Do not buy it again.';
    end if;
    if v_key is not null and not exists (select 1 from tasks t where t.dedupe_key = v_key) then
      perform app.raise_task(p_type => 'cover_fix', p_title => format('%s: check the RentalCover policy', b.booking_number),
        p_detail => concat_ws(E'\n', v_reason, 'Policy: ' || coalesce(c.policy_number, c.reference, 'no number recorded')),
        p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_dedupe => v_key);
    end if;
    -- the warning: the car goes out within a day, or is out, with no policy (once)
    if c.status = 'manual' and b.pickup_at < now() + interval '24 hours' and b.return_at > now() and app.cover_applies(b)
       and not exists (select 1 from tasks t where t.dedupe_key = 'cover_missing:' || b.id) then
      perform app.cover_todo(b.id, 'cover_missing');
    end if;
  end loop;

  return jsonb_build_object('buy', v_buy, 'check', coalesce((select jsonb_agg(jsonb_build_object('booking', y.booking_id, 'reference', y.reference, 'cost_cents', y.cost_cents))
    from cover_policies y where y.status = 'pending' and y.reference is not null), '[]'));
end $$;

-- the last word before money is spent: null to go ahead (the row is then marked sent), else why not. The settings row is
-- locked, so two purchases cannot pass the day's limit together.
create function public.server_cover_approve(p jsonb) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare a cover_autobuy; c cover_policies; b bookings; v_cost bigint := (p ->> 'cost_cents')::bigint; v_today bigint;
begin
  select * into a from cover_autobuy where one for update;
  select * into c from cover_policies where booking_id = (p ->> 'booking')::uuid for update;
  select * into b from bookings where id = c.booking_id;
  if c.booking_id is null or c.status <> 'buying' or c.sent then return 'a policy was already sent or recorded for this booking'; end if;
  if not a.enabled then return 'automatic buying is switched off'; end if;
  if not app.cover_applies(b) or b.pickup_at <> c.from_at or b.return_at <> c.to_at or b.vehicle_id <> c.vehicle_id then return 'the booking changed'; end if;
  if not app.cover_paid(b) then return 'the booking is not paid'; end if;
  if app.cover_excluded(b) is not null then return 'RentalCover''s rules exclude it'; end if;
  if v_cost is null or v_cost > (select coalesce(sum(li.amount_cents), 0) from booking_line_items li
                                   where li.booking_id = b.id and li.charge_type = 'coverage_sold' and li.voided_at is null) then
    return format('it costs %s, more than the renter paid for the plan', coalesce(app.fmt_money(v_cost), 'an unknown amount'));
  end if;
  select coalesce(sum(cost_cents), 0) into v_today from cover_policies
   where sent and (sent_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date;
  if v_today + v_cost > a.daily_limit_cents then return 'it would pass the daily limit of ' || app.fmt_money(a.daily_limit_cents); end if;
  update cover_policies set sent = true, sent_at = now(), cost_cents = v_cost, updated_at = now() where booking_id = c.booking_id;
  return null;
end $$;

-- the switch and the daily limit, and what would have been bought while it could not be
create function public.cover_autobuy_set(p_by uuid, p_enabled boolean, p_limit_cents bigint) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin changes automatic buying' using errcode = '42501'; end if;
  if p_limit_cents is null or p_limit_cents < 0 or p_limit_cents > 1000000 then raise exception 'The daily limit is between $0 and $10,000' using errcode = '22023'; end if;
  update cover_autobuy set enabled = coalesce(p_enabled, false), daily_limit_cents = p_limit_cents, updated_by = p_by,
         connected_at = case when p_enabled then connected_at end where one;
end $$;
create function public.cover_autobuy_get(p_by uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('enabled', a.enabled, 'daily_limit_cents', a.daily_limit_cents,
    'would_buy', coalesce((select jsonb_agg(jsonb_build_object('booking_number', b.booking_number, 'pickup_at', b.pickup_at, 'status', c.status) order by b.pickup_at)
       from cover_policies c join bookings b on b.id = c.booking_id where c.would_buy and not c.sent), '[]'))
    from cover_autobuy a where app.user_is_admin(p_by)
$$;

-- the answer to a purchase or a look-up
create function public.server_cover_result(p jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid := (p ->> 'booking')::uuid; v_status text := p ->> 'status';
begin
  update cover_policies set status = v_status, updated_at = now(), reason = p ->> 'reason',
         reference = coalesce(p ->> 'reference', reference), policy_number = coalesce(p ->> 'policy_number', policy_number),
         cost_cents = coalesce((p ->> 'cost_cents')::bigint, cost_cents), wording_url = coalesce(p ->> 'wording_url', wording_url)
   where booking_id = v_id and status in ('buying', 'pending');
  if not found then return; end if;
  if v_status = 'bought' then perform app.cover_recorded(v_id, null, false);
  elsif v_status = 'manual' then perform app.cover_todo(v_id);
  end if;
end $$;

-- an Admin records a policy bought (or changed) by hand
create function public.cover_policy_record(p_by uuid, p_booking uuid, p_number text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; v_number text := nullif(btrim(coalesce(p_number, '')), '');
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin records a policy' using errcode = '42501'; end if;
  select * into b from bookings where id = p_booking;
  if b.id is null or b.coverage_option is distinct from 3 then raise exception 'This booking has no Protection Plan' using errcode = '23514'; end if;
  if exists (select 1 from cover_policies y where y.booking_id = b.id and y.status = 'buying') then
    raise exception 'This policy is being bought right now: look again in a few minutes' using errcode = '55000';
  end if;
  if v_number is null or length(v_number) > 80 then raise exception 'Enter the policy number' using errcode = '22023'; end if;
  insert into cover_policies (booking_id, status, policy_number, from_at, to_at, bought_by, sent, vehicle_id, ages)
  values (b.id, 'bought', v_number, b.pickup_at, b.return_at, p_by, true, b.vehicle_id, app.cover_ages(b))
  on conflict (booking_id) do update set status = 'bought', reason = null, policy_number = excluded.policy_number,
    from_at = excluded.from_at, to_at = excluded.to_at, bought_by = excluded.bought_by, sent = true, vehicle_id = excluded.vehicle_id,
    ages = excluded.ages, updated_at = now();
  perform app.log_booking_event(b.id, 'verification', b.status::text, b.status::text, null, 'RentalCover policy recorded: ' || v_number,
    p_by, 'staff', jsonb_build_object('kind', 'protection_plan_policy'));
  perform app.cover_recorded(b.id, p_by, true);
end $$;

-- the booking page's card: the row of a tracked booking (null: nothing to show)
create function public.cover_policy_get(p_by uuid, p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(
      (select to_jsonb(c) - 'bought_by' from cover_policies c where c.booking_id = p_booking),
      -- not paid yet, so no row: a policy bought by hand early is still recorded here, and then never bought again
      (select jsonb_build_object('status', 'none') from bookings b, cover_autobuy a
        where b.id = p_booking and b.confirmed_at >= a.from_at and app.cover_applies(b)))
   where app.user_is_admin(p_by)
$$;

revoke all on function app.cover_applies(public.bookings), app.cover_paid(public.bookings), app.cover_ages(public.bookings), app.cover_excluded(public.bookings), app.cover_todo(uuid, text),
  app.cover_recorded(uuid, uuid, boolean), public.server_cover_approve(jsonb), public.cover_autobuy_set(uuid, boolean, bigint),
  public.cover_autobuy_get(uuid), public.server_cover_sweep(jsonb), public.server_cover_result(jsonb), public.cover_policy_record(uuid, uuid, text),
  public.cover_policy_get(uuid, uuid) from public, anon, authenticated;
grant execute on function public.server_cover_approve(jsonb), public.cover_autobuy_set(uuid, boolean, bigint), public.cover_autobuy_get(uuid), public.server_cover_sweep(jsonb), public.server_cover_result(jsonb), public.cover_policy_record(uuid, uuid, text),
  public.cover_policy_get(uuid, uuid) to service_role;
grant execute on function app.cover_applies(public.bookings), app.cover_paid(public.bookings), app.cover_ages(public.bookings), app.cover_excluded(public.bookings),
  app.cover_todo(uuid, text), app.cover_recorded(uuid, uuid, boolean) to service_role;

-- once buying is connected, the payment alone no longer confirms the plan by itself: the policy does (staff can still
-- confirm by hand, app.confirm_protection_plan)
do $patch$
declare d text := pg_get_functiondef('app.protection_plan_autoconfirm(uuid)'::regprocedure);
  o constant text := 'if not exists (select 1 from coverage_proofs c where c.booking_id = b.id and c.coverage_option = 3';
begin
  if position(o in d) = 0 then raise exception '7838: protection_plan_autoconfirm has changed'; end if;
  execute replace(d, o, $n$if exists (select 1 from cover_autobuy a where a.connected_at is not null and b.confirmed_at >= a.from_at)
     and not (b.is_test or b.is_placeholder or app.booking_is_test(b.id))
     and not exists (select 1 from cover_policies y where y.booking_id = b.id and y.status = 'bought') then
    return false;
  end if;
  $n$ || o);
end $patch$;
