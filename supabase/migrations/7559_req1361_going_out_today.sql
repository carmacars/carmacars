-- 7559_req1361_going_out_today.sql (REQ-1361, REQ-1362)
-- Two reads for the Bookings pages, through the one door:
--   going_out_today   every car leaving today (Toronto): booked, waiting for payment, or an open offer or request. Late and
--                     unfinished ones first. What each still needs is app.pickup_needs (7452), as on Check-ins and check-outs.
--   overdue_payments  every rental whose payment date has passed, or that owes charges added after the return. Bookings > Now
--                     shows the last 120 days; this list has no cut-off.
-- Who sees what is the rule of app.bookings_now_read (0330, 0500): Admin, Fleet, Customer service and Finance everything;
-- Sales no money, phone or email; field staff no money, and the phone only on their own jobs.

create function app.going_out_today(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_full boolean := app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet', 'cs', 'finance');
  v_sales boolean := app.user_va_has(p_by, 'sales');
  v_field boolean := app.user_is_field(p_by);
  v_now timestamptz := now();
  v_today date := app.today();
  v_rows jsonb;
begin
  if not v_full and not v_field and not v_sales then raise exception 'Admins and staff only' using errcode = '42501'; end if;
  with today as (
    select b.*, b.handed_over_at is not null or b.status::text in ('on_rent', 'returned', 'closed') as gone
      from bookings b
     where not coalesce(b.is_placeholder, false) and not b.is_test and not (b.status::text = 'confirmed' and app.booking_is_placeholder(b.id))
       and ((b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent', 'returned', 'closed')
             and app.local_date(coalesce(b.handed_over_at, b.pickup_at)) = v_today)
            -- booked for an earlier day, not recorded as gone, and its rental is still running
            or (b.status::text in ('confirmed', 'pending_payment') and b.handed_over_at is null and app.local_date(b.pickup_at) < v_today and b.return_at > v_now))
  ), x as (
    select t.*, j.assigned_to as job_to, j.id as job_id, exists (select 1 from field_jobs m where m.booking_id = t.id and m.status <> 'cancelled' and m.assigned_to = p_by) as mine,
           t.pickup_at < v_now and not t.gone as late,
           app.booking_pay_schedule(t.id, v_now) as pay,
           case when t.gone then '[]'::jsonb
                when t.status::text in ('requested', 'tentative') then '["request"]'::jsonb
                when t.status::text = 'offered' then '["offer"]'::jsonb
                else app.pickup_needs(t.id) end as needs0
      from today t
      left join lateral (select f.id, f.assigned_to from field_jobs f where f.booking_id = t.id and f.kind in ('handover', 'delivery') and f.status <> 'cancelled'
                          order by (f.assigned_to is not null) desc, f.scheduled_at limit 1) j on true
  ), n as (
    select x.*,
           -- to pay before the car goes: the instalment due by the pickup, or everything while the booking waits for its payment
           not x.gone and (x.status::text = 'pending_payment' or x.status::text = 'confirmed' and coalesce((x.pay ->> 'state') in ('overdue', 'soon', 'upcoming')
             and (x.pay #>> '{next,due_at}')::timestamptz <= greatest(x.pickup_at, v_now), false)) as owes
      from x offset 0
  ), y as (
    select x.*,
           -- an ID sent and waiting for a person is not the same as no ID
           (select coalesce(jsonb_agg(case when n = 'id' and exists (select 1 from verification_uploads u where u.booking_id = x.id and u.status = 'submitted' and u.kind <> 'coverage_proof') then 'id_review' else n end order by o), '[]'::jsonb)
              from jsonb_array_elements_text(x.needs0) with ordinality e(n, o) where v_full or n <> 'deposit')
           -- Sales and field staff see no money: the car is not ready, the office knows why
           || case when v_full and x.owes then '["payment"]'::jsonb when not v_full and (x.owes or x.needs0 ? 'deposit') then '["office"]'::jsonb else '[]'::jsonb end as needs
      from n x
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'booking_id', y.id, 'number', y.booking_number, 'status', y.status, 'gone', y.gone, 'late', y.late,
           'at', y.pickup_at, 'gone_at', y.handed_over_at, 'return_at', y.return_at,
           'car', app.fleet_board_car(y.vehicle_id),
           'renter', (select jsonb_build_object('id', r.id, 'name', r.legal_name)
                        || case when v_full or (v_field and y.mine) then jsonb_build_object('phone', r.mobile, 'email', r.email) else '{}'::jsonb end
                        from renters r where r.id = y.renter_id),
           'pickup_kind', coalesce(y.pickup_location_kind, case when y.pickup_method = 'delivered' then 'delivery' else 'our_location' end),
           -- the full address (it can be an owner's home) for the office and the person on the job; others read what was typed
           'place', case when v_full or (v_field and y.mine) then app.booking_leg_place(y.id, 'pickup') else y.pickup_place end,
           'job_id', case when v_full then y.job_id end,
           'assigned', (select u.full_name from users u where u.id = y.job_to),
           'needs', y.needs)
         || case when v_full then jsonb_build_object('pay', y.pay - 'schedule') else '{}'::jsonb end
         order by y.gone, y.late desc, jsonb_array_length(y.needs) = 0, coalesce(y.handed_over_at, y.pickup_at)), '[]'::jsonb)
    into v_rows from y;
  return jsonb_build_object('at', v_now, 'today', v_today, 'scope', case when v_full then 'full' when v_field then 'field' else 'sales' end, 'rows', v_rows);
end $$;
comment on function app.going_out_today(uuid, jsonb) is 'Every car leaving today (Toronto): booked, waiting for payment or an open offer or request; late and unfinished first, gone last (7559, REQ-1361).';

create function app.overdue_payments(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet', 'cs', 'finance')) then
    raise exception 'Admin, Finance, Fleet and Customer service only' using errcode = '42501';
  end if;
  return jsonb_build_object('at', now(), 'rows', coalesce((
    select jsonb_agg(jsonb_build_object(
             'booking_id', x.id, 'number', x.booking_number, 'status', x.status, 'return_at', x.return_at,
             'car', app.fleet_board_car(x.vehicle_id),
             'renter', (select jsonb_build_object('id', r.id, 'name', r.legal_name, 'phone', r.mobile, 'email', r.email) from renters r where r.id = x.renter_id),
             'pay', x.pay - 'schedule', 'later_cents', x.later,
             'due_cents', case when x.pay ->> 'state' = 'overdue' and x.status::text not in ('cancelled', 'no_show') then (x.pay #>> '{next,cents}')::bigint else 0 end + x.later)
           -- the oldest debt first
           order by case when x.pay ->> 'state' = 'overdue' then (x.pay #>> '{next,due_at}')::timestamptz else x.return_at end)
      from (select b.*, app.booking_pay_schedule(b.id, now()) as pay, app.booking_balance_open(b.id) as later
              from bookings b
             where b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false) and not b.is_test
               and (b.status::text in ('confirmed', 'on_rent', 'returned')
                    or (b.status::text = 'pending_payment' and b.pickup_at < now())
                    -- over: only where money can still be open, so the list stays quick as they add up
                    or (b.status::text = 'closed' and b.total_due_at_booking_cents > app.booking_paid_cents(b.id))
                    or (b.status::text in ('closed', 'cancelled', 'no_show') and exists (select 1 from booking_line_items l where l.booking_id = b.id and l.stage <> 'booking'
                          and l.statement_id is not null and l.voided_at is null and l.charged_to_renter and l.amount_cents > 0)))
            offset 0) x
     where x.later > 0 or (x.pay ->> 'state' = 'overdue' and x.status::text not in ('cancelled', 'no_show'))), '[]'::jsonb));
end $$;
comment on function app.overdue_payments(uuid, jsonb) is 'Every rental with a payment past its date or charges open after the return, the oldest first, with no cut-off (7559, REQ-1362).';

create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call in ('ops_read', 'field_read') and p_name = 'going_out_today' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.going_out_today(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  if p_call = 'ops_read' and p_name = 'overdue_payments' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.overdue_payments(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);

revoke all on function app.going_out_today(uuid, jsonb), app.overdue_payments(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.going_out_today(uuid, jsonb), app.overdue_payments(uuid, jsonb) to service_role;
