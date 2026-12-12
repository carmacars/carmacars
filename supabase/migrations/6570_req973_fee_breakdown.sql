-- 6570 (REQ-973, Mahad doc 2 edit 12; Abbas Dec 11 2026: "He meant shareholders"): every fee on a booking, per booking, per car and
-- per statement, each figure tied to its booking and the payments behind it. A shareholder owner sees it in the owner portal and the
-- app; an Admin (or Finance) sees it for any owner. CSV and PDF from the same read.
-- One function for every view (build-once rule): app.booking_fee_breakdown also feeds REQ-974 (per-car monthly earnings).
--   Rows:   one per booking and car (a booking moved to another car has one row a car; charges are shared out the way the split does,
--           app.booking_line_allocation).
--   Picked: by statement (its rental lines), by booking, or by the booking's return date (Toronto) between p_from and p_to,
--           optionally one owner or one car. Bookings that do not count for the owner (insurer rentals off the calendar, 2480) and
--           owner-use bookings are left out (p_company: Admin's company view keeps the first kind, with counts_for_owner false). A cancelled or no-show booking shows only when it kept a charge.
--   Money:  charged before tax per fee, HST, paid (app.booking_paid_cents: payments less refunds paid), deposit applied to charges,
--           balance; then the split (booking_splits): Owner Revenue, what comes off before the owner's share, the company's share and
--           the owner's payout (what comes off before the owner's share: the company's fees, kickbacks and booking expenses). On a statement, the amounts the statement itself carries (a rental spread over two months is part).
-- Regular owners keep the 1830 privacy rule: they never reach this read (refused in the database).

-- ---------------------------------------------------------------- 1. a fee's group
create function app.fee_bucket(p_code text, p_class revenue_class, p_extension boolean default false) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case
    when p_code in ('rental_charge', 'late_return_extra_days', 'lead_time', 'non_refundable_discount', 'occasion_discount', 'price_limit', 'promo_discount', 'staff_discount')
      then case when p_extension then 'extension' else 'rental' end
    when p_code = 'mileage_overage' then 'extra_km'
    when p_code in ('coverage_sold', 'ldw', 'tldw', 'pap_pec', 'waiver_saver') then 'protection'
    when p_code like 'young_driver%' then 'young_driver'
    when p_code in ('delivery', 'pickup') then 'delivery'
    when p_code = 'winter_tire' then 'winter_tires'
    when p_code in ('additional_driver', 'addon', 'baby_seat') then 'extras'
    when p_code in ('late_return_fee', 'non_return_fee', 'improper_return_fee') then 'late_return'
    when p_code in ('toll_amount', 'ticket_amount', 'toll_admin_fee', 'ticket_admin_fee') then 'tolls_fines'
    when p_code in ('fuel', 'fuel_service_fee', 'recharging') then 'fuel'
    when p_code in ('cleaning', 'cleaning_heavy', 'pet_cleaning', 'smoking') then 'cleaning'
    when p_class = 'claim_funds' or p_code in ('damage_at_cost', 'deductible', 'loss_of_use') then 'damage'
    else 'other' end
$$;

-- ---------------------------------------------------------------- 2. the rows
create function app.booking_fee_breakdown(p_from date default null, p_to date default null, p_owner uuid default null, p_vehicle uuid default null,
                                          p_statement uuid default null, p_booking uuid default null, p_company boolean default false)
returns table (booking_id uuid, booking_number text, vehicle_id uuid, vehicle_name text, plate text, owner_id uuid, status text,
               pickup_at timestamptz, return_at timestamptz, ends_on date, in_progress boolean, shareholder boolean,
               fees jsonb, buckets jsonb, charged_cents bigint, hst_cents bigint, total_cents bigint,
               paid_cents bigint, deposit_applied_cents bigint, owing_cents bigint, payments jsonb,
               has_split boolean, owner_revenue_cents bigint, kept_before_share_cents bigint, company_share_bps integer, company_share_cents bigint,
               owner_payout_cents bigint, kickback_cents bigint, owner_expense_cents bigint, partner_cost_cents bigint,
               statement_id uuid, statement_number text, on_statement_owner_revenue_cents bigint, on_statement_share_cents bigint,
               on_statement_cents bigint, on_statement_partial boolean, earned_days integer, rental_days integer, counts_for_owner boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with st as (
    -- a statement's own rental lines: the booking and car, and what the statement carries for it
    select l.booking_id, l.vehicle_id, sum(l.owner_revenue_cents)::bigint as rev, sum(l.revenue_share_cents)::bigint as share,
           sum(l.amount_cents)::bigint as amt, bool_or(l.partial) as partial, sum(l.earned_days)::integer as earned, max(l.rental_days)::integer as days
      from owner_statement_lines l
     where p_statement is not null and l.owner_statement_id = p_statement and l.line_type = 'rental' and l.booking_id is not null and l.vehicle_id is not null
     group by l.booking_id, l.vehicle_id
  ),
  bk as (
    select b.* from bookings b
     where (p_statement is not null and b.id in (select st.booking_id from st))
        or (p_statement is null
            and (p_booking is null or b.id = p_booking)
            and (p_booking is not null or p_from is null or app.local_date(b.return_at) >= p_from)
            and (p_booking is not null or p_to is null or app.local_date(b.return_at) <= p_to)
            and (p_booking is not null or p_from is not null or p_to is not null or p_owner is not null or p_vehicle is not null)
            and b.booking_type::text <> 'owner'
            and (p_company or app.booking_counts_for_owner(b))
            and (b.status::text in ('confirmed', 'on_rent', 'returned', 'closed')
                 or (b.status::text in ('cancelled', 'no_show')
                     and exists (select 1 from booking_line_items x where x.booking_id = b.id and x.voided_at is null and x.charged_to_renter and x.amount_cents <> 0))))
  ),
  seg as (
    select b.id as bid, s.vehicle_id as vid, (array_agg(s.owner_id order by s.seq))[1] as oid, min(s.seq) as ord
      from bk b cross join lateral app.booking_segments(b.id) s
     group by b.id, s.vehicle_id
  ),
  rows0 as (
    select seg.bid, seg.vid, seg.oid, seg.ord from seg
     where (p_statement is null or exists (select 1 from st where st.booking_id = seg.bid and st.vehicle_id = seg.vid))
       and (p_vehicle is null or seg.vid = p_vehicle)
       and (p_owner is null or p_statement is not null
            or coalesce((select sp.owner_id from booking_splits sp where sp.booking_id = seg.bid and sp.vehicle_id = seg.vid), seg.oid) = p_owner)
  ),
  li as (
    -- each charge to the renter, shared out to its car the way the split shares it (every car of the booking, so the shares add up)
    select r.bid, r.vid, x.charge_type, coalesce(ft.label, x.charge_type) as label, x.revenue_class,
           app.fee_bucket(x.charge_type, x.revenue_class, x.extension_id is not null) as bucket,
           app.cut(x.amount_cents, a.w_lo, a.w_hi, a.w_sum) as amt, app.cut(x.hst_cents, a.w_lo, a.w_hi, a.w_sum) as hst
      from seg r
      join booking_line_items x on x.booking_id = r.bid and x.voided_at is null and x.charged_to_renter
      join lateral (select al.* from app.booking_line_allocation(r.bid) al where al.line_id = x.id and al.vehicle_id = r.vid) a on true
      left join fee_types ft on ft.code = x.charge_type
  ),
  fee as (
    select f.bid, f.vid,
           jsonb_agg(jsonb_build_object('code', f.charge_type, 'label', f.label, 'bucket', f.bucket, 'revenue_class', f.revenue_class,
                                        'amount_cents', f.amt, 'hst_cents', f.hst) order by f.bucket, f.charge_type) as fees,
           sum(f.amt)::bigint as amt, sum(f.hst)::bigint as hst
      from (select bid, vid, charge_type, min(label) as label, bucket, revenue_class, sum(amt)::bigint as amt, sum(hst)::bigint as hst
              from li group by bid, vid, charge_type, bucket, revenue_class
            having sum(amt) <> 0 or sum(hst) <> 0) f
     group by f.bid, f.vid
  ),
  bkt as (
    select q.bid, q.vid, jsonb_object_agg(q.bucket, q.amt) as buckets
      from (select bid, vid, bucket, sum(amt)::bigint as amt from li group by bid, vid, bucket having sum(amt) <> 0) q
     group by q.bid, q.vid
  ),
  money as (
    -- the booking's money, shared out to its cars by what each was charged (one car: all of it)
    select r.bid, r.vid, r.oid, r.ord, count(*) over (partition by r.bid) as cars, coalesce(fee.amt, 0) as amt, coalesce(fee.hst, 0) as hst,
           app.booking_paid_cents(r.bid) as paid,
           coalesce((select sum(d.applied_cents) from deposits d where d.booking_id = r.bid), 0)::bigint as dep,
           coalesce(sum(greatest(coalesce(fee.amt, 0) + coalesce(fee.hst, 0), 0)) over (partition by r.bid order by r.ord rows between unbounded preceding and 1 preceding), 0)::bigint as lo,
           (sum(greatest(coalesce(fee.amt, 0) + coalesce(fee.hst, 0), 0)) over (partition by r.bid order by r.ord rows between unbounded preceding and current row))::bigint as hi,
           (sum(greatest(coalesce(fee.amt, 0) + coalesce(fee.hst, 0), 0)) over (partition by r.bid))::bigint as tot,
           row_number() over (partition by r.bid order by r.ord desc) as from_last
      from seg r left join fee on fee.bid = r.bid and fee.vid = r.vid
  ),
  m2 as (
    select money.*,
           case when tot > 0 then lo else 0 end as lo2,
           case when tot > 0 then hi when from_last = 1 then 1 else 0 end as hi2,
           case when tot > 0 then tot else 1 end as tot2
      from money
  )
  select b.id, b.booking_number, m.vid, app.vehicle_name(m.vid), v.plate, coalesce(sp.owner_id, m.oid), b.status::text,
         b.pickup_at, b.return_at, app.local_date(b.return_at), b.status::text = 'on_rent', app.is_shareholder_car(m.vid, coalesce(sp.owner_id, m.oid)),
         coalesce(fee.fees, '[]'::jsonb), coalesce(bkt.buckets, '{}'::jsonb), m.amt, m.hst, m.amt + m.hst,
         app.cut(m.paid, m.lo2, m.hi2, m.tot2), app.cut(m.dep, m.lo2, m.hi2, m.tot2),
         m.amt + m.hst - app.cut(m.paid, m.lo2, m.hi2, m.tot2) - app.cut(m.dep, m.lo2, m.hi2, m.tot2),
         -- the payments booking_paid_cents counts (no deposit; refunds paid), listed on a booking of one car (another car may be another owner's)
         (select coalesce(jsonb_agg(e order by e ->> 'at'), '[]'::jsonb) from (
            select jsonb_build_object('kind', 'payment', 'id', p.id, 'at', coalesce(p.processed_at, p.created_at), 'method', p.method, 'provider', p.provider,
                                      'purpose', p.purpose, 'amount_cents', p.amount_cents,
                                      'reference', (select mp.reference from manual_payments mp where mp.payment_id = p.id and mp.voided_at is null order by mp.recorded_at desc limit 1)) as e
              from payments p where m.cars = 1 and p.booking_id = b.id and p.status = 'succeeded' and p.kind in ('charge', 'capture') and p.purpose <> 'deposit'
            union all
            select jsonb_build_object('kind', 'refund', 'id', f.id, 'at', coalesce(f.paid_at, f.created_at), 'method', null, 'provider', null,
                                      'purpose', f.reason, 'amount_cents', -f.amount_cents, 'reference', null)
              from refunds f where m.cars = 1 and f.booking_id = b.id and f.status = 'paid') x),
         sp.booking_id is not null, sp.owner_revenue_cents, case when sp.booking_id is not null then m.amt - sp.owner_revenue_cents end,
         sp.company_share_bps, sp.company_share_cents, sp.owner_payout_cents, sp.kickback_cents, sp.owner_expense_cents, b.partner_cost_cents,
         coalesce(p_statement, sp.owner_statement_id), (select os.statement_number from owner_statements os where os.id = coalesce(p_statement, sp.owner_statement_id)),
         st.rev, st.share, st.amt, st.partial, st.earned, st.days, app.booking_counts_for_owner(b)
    from m2 m
    join rows0 r0 on r0.bid = m.bid and r0.vid = m.vid
    join bookings b on b.id = m.bid
    join vehicles v on v.id = m.vid
    left join booking_splits sp on sp.booking_id = m.bid and sp.vehicle_id = m.vid
    left join fee on fee.bid = m.bid and fee.vid = m.vid
    left join bkt on bkt.bid = m.bid and bkt.vid = m.vid
    left join st on st.booking_id = m.bid and st.vehicle_id = m.vid
   order by app.vehicle_name(m.vid), m.vid, b.return_at, b.booking_number
$$;

-- ---------------------------------------------------------------- 3. per car and in total (the screens, the CSV and the PDF read this)
create function app.fee_breakdown_view(p_from date default null, p_to date default null, p_owner uuid default null, p_vehicle uuid default null,
                                       p_statement uuid default null, p_booking uuid default null, p_company boolean default false) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with r as (select * from app.booking_fee_breakdown(p_from, p_to, p_owner, p_vehicle, p_statement, p_booking, p_company)),
  tot as (
    -- the sums of a group of rows (one car, or all of them)
    select r.vehicle_id, grouping(r.vehicle_id) = 1 as all_cars,
           jsonb_build_object('bookings', count(*), 'charged_cents', sum(r.charged_cents), 'hst_cents', sum(r.hst_cents), 'total_cents', sum(r.total_cents),
             'paid_cents', sum(r.paid_cents), 'deposit_applied_cents', sum(r.deposit_applied_cents), 'owing_cents', sum(r.owing_cents),
             'owner_revenue_cents', coalesce(sum(r.owner_revenue_cents), 0), 'kept_before_share_cents', coalesce(sum(r.kept_before_share_cents), 0),
             'company_share_cents', coalesce(sum(r.company_share_cents), 0), 'owner_payout_cents', coalesce(sum(r.owner_payout_cents), 0),
             'on_statement_cents', sum(r.on_statement_cents), 'partner_cost_cents', sum(r.partner_cost_cents)) as t
      from r group by grouping sets ((r.vehicle_id), ())
  ),
  bk_car as (
    select r2.vehicle_id, jsonb_object_agg(r2.bucket, r2.cents) as buckets
      from (select r.vehicle_id, b.key as bucket, sum((b.value)::bigint)::bigint as cents
              from r cross join lateral jsonb_each_text(r.buckets) b group by r.vehicle_id, b.key) r2
     group by r2.vehicle_id
  ),
  bk_all as (
    select jsonb_object_agg(r2.bucket, r2.cents) as buckets
      from (select b.key as bucket, sum((b.value)::bigint)::bigint as cents
              from r cross join lateral jsonb_each_text(r.buckets) b group by b.key) r2
  ),
  cars as (
    select c.vehicle_id, c.vehicle_name, c.plate, c.shareholder,
           (select t.t from tot t where t.vehicle_id = c.vehicle_id and not t.all_cars) || jsonb_build_object('buckets', coalesce((select x.buckets from bk_car x where x.vehicle_id = c.vehicle_id), '{}'::jsonb)) as totals,
           (select jsonb_agg(to_jsonb(r) - 'vehicle_name' - 'plate' order by r.return_at, r.booking_number) from r where r.vehicle_id = c.vehicle_id) as bookings
      from (select distinct r.vehicle_id, r.vehicle_name, r.plate, bool_or(r.shareholder) over (partition by r.vehicle_id) as shareholder from r) c
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'statement_id', p_statement, 'booking_id', p_booking,
    'cars', coalesce((select jsonb_agg(jsonb_build_object('vehicle_id', c.vehicle_id, 'vehicle_name', c.vehicle_name, 'plate', c.plate, 'shareholder', c.shareholder,
                                                          'totals', c.totals, 'bookings', c.bookings) order by c.vehicle_name, c.vehicle_id) from cars c), '[]'::jsonb),
    'totals', coalesce((select t.t from tot t where t.all_cars), jsonb_build_object('bookings', 0))
              || jsonb_build_object('buckets', coalesce((select x.buckets from bk_all x), '{}'::jsonb)))
$$;

-- ---------------------------------------------------------------- 4. who may read it
-- the owner portal and the app: a shareholder owner, their own approved or paid statement or one of their bookings
create function app.owner_fee_breakdown(p_by uuid, p_statement uuid default null, p_booking uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  o owners;
  s owner_statements;
begin
  select * into o from owners where id = app.portal_owner_id(p_by);
  if not coalesce(o.is_shareholder, false) then
    raise exception 'The fee breakdown is for shareholder owners' using errcode = '42501';
  end if;
  if (p_statement is null) = (p_booking is null) then raise exception 'Name one statement or one booking' using errcode = '22023'; end if;
  if p_statement is not null then
    select * into s from owner_statements where id = p_statement and owner_id = o.id and status in ('approved', 'paid');
    if s.id is null then raise exception 'Statement not found' using errcode = 'P0002'; end if;
    return app.fee_breakdown_view(p_statement => p_statement)
           || jsonb_build_object('statement_number', s.statement_number, 'statement_month', s.statement_month, 'owner_name', o.legal_name);
  end if;
  if not exists (select 1 from booking_splits sp join bookings b on b.id = sp.booking_id
                  where sp.booking_id = p_booking and sp.owner_id = o.id and app.booking_counts_for_owner(b) and b.booking_type::text <> 'owner') then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;
  return app.fee_breakdown_view(p_owner => o.id, p_booking => p_booking) || jsonb_build_object('owner_name', o.legal_name);
end $$;

create function public.owner_portal_fee_breakdown(p_by uuid, p_statement uuid default null, p_booking uuid default null) returns jsonb
language sql stable security invoker set search_path = public, app, pg_temp as $$ select app.owner_fee_breakdown(p_by, p_statement, p_booking) $$;

-- Admin and Finance: any owner, statement, booking, car or date range
create function app.fee_breakdown_admin(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_st uuid := nullif(p ->> 'statement', '')::uuid;
  v_from date := nullif(p ->> 'from', '')::date;
  v_to date := nullif(p ->> 'to', '')::date;
  s owner_statements;
begin
  if not app.user_runs_finance(p_by) then raise exception 'Only an Admin or Finance reads the fee breakdown' using errcode = '42501'; end if;
  if v_st is null and nullif(p ->> 'booking', '') is null and (v_from is null or v_to is null) then
    raise exception 'Name a statement, a booking, or a date range' using errcode = '22023';
  end if;
  if v_to - v_from > 400 then raise exception 'Pick at most about a year' using errcode = '22023'; end if;
  if v_st is not null then
    select * into s from owner_statements where id = v_st;
    if s.id is null then raise exception 'Statement not found' using errcode = 'P0002'; end if;
  end if;
  return app.fee_breakdown_view(v_from, v_to, nullif(p ->> 'owner', '')::uuid, nullif(p ->> 'vehicle', '')::uuid, v_st, nullif(p ->> 'booking', '')::uuid,
                                coalesce((p ->> 'company')::boolean, false))
         || case when s.id is null then '{}'::jsonb else jsonb_build_object('statement_number', s.statement_number, 'statement_month', s.statement_month,
                 'owner_name', (select o.legal_name from owners o where o.id = s.owner_id)) end;
end $$;

-- ---------------------------------------------------------------- 5. the door, the file access and the PDF facts
do $$ begin
  if exists (select 1 from pg_proc where proname = 'door_pre6570' and pronamespace = 'app'::regnamespace) then raise exception '6570 ran twice'; end if;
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

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6570;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_read' and p_name = 'fee_breakdown' then
    perform app.door_begin(p_user, p_aal);
    return app.fee_breakdown_admin(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6570(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6570(uuid, text, text, text, jsonb)'::regprocedure);

-- the CSV and PDF (/files/owner_fee_breakdown/<statement>): Admin and Finance, or the statement's shareholder owner once it is approved
alter function app.file_access(uuid, text, text) rename to file_access_pre6570;
create function app.file_access(p_user uuid, p_kind text, p_key text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_kind = 'owner_fee_breakdown' then
    return p_user is not null and app.file_key_id(p_key) is not null
       and (app.user_runs_finance(p_user)
            or exists (select 1 from owner_statements s join owners o on o.id = s.owner_id join users u on u.id = o.user_id and u.status = 'active'
                         join user_roles ur on ur.user_id = u.id and ur.role = 'owner'
                        where s.id = app.file_key_id(p_key) and o.user_id = p_user and o.is_shareholder and s.status in ('approved', 'paid')));
  end if;
  return app.file_access_pre6570(p_user, p_kind, p_key);
end $$;
select pg_temp.copy_grants('app.file_access(uuid, text, text)'::regprocedure, 'app.file_access_pre6570(uuid, text, text)'::regprocedure);

alter function app.pdf_facts(text, text, uuid) rename to pdf_facts_pre6570;
create function app.pdf_facts(p_kind text, p_key text, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s owner_statements;
  o owners;
begin
  if p_kind = 'owner_fee_breakdown' then
    select * into s from owner_statements where id = app.file_key_id(p_key);
    if s.id is null then return null; end if;
    select * into o from owners where id = s.owner_id;
    -- rendered on each request, never stored: a draft statement is rebuilt, and the bookings' payments keep coming in
    return jsonb_build_object('final', false, 'store', false, 'title', 'Fee breakdown ' || s.statement_number,
      'file_name', 'carmacars-fee-breakdown-' || lower(s.statement_number) || '.pdf', 'statement_number', s.statement_number,
      'statement_month', s.statement_month, 'status', s.status, 'owner', jsonb_build_object('legal_name', o.legal_name),
      'breakdown', app.fee_breakdown_view(p_statement => s.id), 'company', app.doc_company_brand());
  end if;
  return app.pdf_facts_pre6570(p_kind, p_key, p_user);
end $$;
select pg_temp.copy_grants('app.pdf_facts(text, text, uuid)'::regprocedure, 'app.pdf_facts_pre6570(text, text, uuid)'::regprocedure);

-- ---------------------------------------------------------------- 6. grants: the server only
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
            where (p.pronamespace = 'app'::regnamespace and p.proname in ('fee_bucket', 'booking_fee_breakdown', 'fee_breakdown_view', 'owner_fee_breakdown',
                                                                          'fee_breakdown_admin', 'door_pre6570', 'file_access_pre6570', 'pdf_facts_pre6570'))
               or (p.pronamespace = 'public'::regnamespace and p.proname = 'owner_portal_fee_breakdown')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
