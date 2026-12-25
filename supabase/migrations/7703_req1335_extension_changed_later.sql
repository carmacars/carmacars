-- 7703: REQ-1335 follow-up to 7684, what a later change gives back or adds on a booking with a paid extension.
-- An extension is sold at the booking's price a day with every charge in it, on one line called the rental charge. Three later
-- changes came out wrong (found Dec 25 2026 in a review; each only prepared a refund for approval):
--   * a rental cut back into its extension: the days given back past the first booking's price were lost
--   * a new daily rate or rental charge typed: the plan and the daily charges inside the extension's line were taken off the rental
--   * the plan or a daily charge taken off: only the days first booked were given back
-- Now an extension keeps which part of its line is rental, so the booking's rental charge is rental alone, and what a change gives
-- back of the extension comes off the extension's own line, as one refund of its payment that waits for approval in Finance.
-- Only extensions paid from now on carry the new column: an earlier one keeps 7684's behaviour, because a change made before may have
-- been given back already. A non-refundable rental keeps it too: its discount is fixed on the whole rental line.
-- A cut that is put back before its refund is approved takes that refund back, and a cancellation counts a credit that waits once.
-- No live row is changed here. SCHEMA_MARKER 7703.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7703: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

alter table booking_extensions
  add column rental_part_cents bigint check (rental_part_cents >= 0),
  add column kept_return_at timestamptz,
  add column kept_days integer,
  add column sold_lines jsonb,
  add column given_back text[] not null default '{}';
comment on column booking_extensions.rental_part_cents is 'What of the extension''s rental line is rental alone, before tax; the rest is the plan and the daily charges sold with it (null: paid before 7703)';
comment on column booking_extensions.kept_return_at is 'The rental was cut back into this extension: the time it still adds up to (kept_days with it)';
comment on column booking_extensions.sold_lines is 'The extension''s days, rental part and lines [id, amount, HST] before the first cut: every cut, or one put back, is worked out from these';
comment on column booking_extensions.given_back is 'Daily charges in the extension''s price that were taken off later and given back (code|driver|add-on)';

-- the rental inside an extension's line, at the booking's rental a day when it was sold
create function app.extension_rental_part(p_booking uuid, p_lines jsonb) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  with l as (select (x ->> 'amount_cents')::bigint as amt, x -> 'detail' as d from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x where x ->> 'charge_type' = 'rental_charge'),
  r as (select sum(li.amount_cents)::numeric / app.booking_own_days(p_booking) as day from booking_line_items li
         where li.booking_id = p_booking and li.stage = 'booking' and li.charge_type = 'rental_charge' and li.voided_at is null),
  n as (select l.*, coalesce((d ->> 'tax_included_cents')::numeric, 0) as total, coalesce((d ->> 'per_day_cents')::numeric, 0) as day_total,
               -- hours that reached the price of a day were charged as one more day; whole days are the line itself, not the rounded price a day
               coalesce((d ->> 'days')::integer, 0) + case when coalesce((d ->> 'hours')::integer, 0) > 0
                 and (d ->> 'tax_included_cents')::numeric = (d ->> 'per_day_cents')::numeric * ((d ->> 'days')::integer + 1) then 1 else 0 end as days from l)
  select coalesce(sum(case when coalesce((n.d ->> 'all_in')::boolean, false) and n.total > 0 and n.days > 0 and r.day is not null
                           then least(greatest(round(n.amt - n.days * greatest(case when n.days * n.day_total between n.total - n.days and n.total + n.days then n.amt / n.days::numeric else n.day_total * n.amt / n.total end - r.day, 0)), 0), n.amt) else n.amt end), 0)::bigint from n, r
$$;

-- the rental charge that the paid extensions of a booking hold
create function app.extensions_rental(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(coalesce(e.rental_part_cents, x.amt)), 0)::bigint
    from (select li.extension_id, sum(li.amount_cents) as amt from booking_line_items li
           where li.booking_id = p_booking and li.stage = 'extension' and li.charge_type = 'rental_charge' and li.voided_at is null group by 1) x
    left join booking_extensions e on e.id = x.extension_id $$;

select pg_temp.patch_fn('app.price_own_lines(uuid, jsonb)'::regprocedure,
  'select count(*), coalesce(sum(li.amount_cents) filter (where li.charge_type = ''rental_charge''), 0),', 'select count(*), app.extensions_rental(p_booking),');
select pg_temp.patch_fn('app.confirm_extension_payment(uuid, jsonb, bigint, timestamptz, uuid)'::regprocedure,
  E'  if e.total_cents > 0 then\n    insert into payments',
  E'  if coalesce(b.bill_to, \'renter\') = \'renter\' and b.booking_type <> \'non_refundable\' then e.rental_part_cents := app.extension_rental_part(b.id, e.lines); end if;\n  if e.total_cents > 0 then\n    insert into payments');
select pg_temp.patch_fn('app.confirm_extension_payment(uuid, jsonb, bigint, timestamptz, uuid)'::regprocedure,
  'rental_charge_cents = e.new_rental_charge_cents,',
  $n$rental_charge_cents = e.new_rental_charge_cents - coalesce((select sum((l.value ->> 'amount_cents')::bigint) from jsonb_array_elements(coalesce(e.lines, '[]'::jsonb)) l
                                                                        where l.value ->> 'charge_type' = 'rental_charge') - e.rental_part_cents, 0),$n$);
select pg_temp.patch_fn('app.confirm_extension_payment(uuid, jsonb, bigint, timestamptz, uuid)'::regprocedure,
  E'     set status = \'confirmed\', payment_id = v_pay,', E'     set status = \'confirmed\', rental_part_cents = e.rental_part_cents, payment_id = v_pay,');

create or replace function app.extensions_billed(p_booking uuid) returns table (extension_id uuid, added interval, added_days integer, sold_at timestamptz, all_in boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select e.id, coalesce(e.kept_return_at, e.new_return_at) - e.previous_return_at, coalesce(e.kept_days, e.new_days) - e.previous_days, coalesce(e.approved_at, min(li.created_at)),
         exists (select 1 from jsonb_array_elements(coalesce(e.lines, '[]'::jsonb)) l where (l -> 'detail' ->> 'all_in')::boolean)
    from booking_extensions e join booking_line_items li on li.extension_id = e.id and li.stage = 'extension' and li.voided_at is null
   where e.booking_id = p_booking and e.status = 'confirmed' group by e.id $$;
select pg_temp.patch_fn('app.booking_all_in_pre2370(uuid)'::regprocedure, 'coalesce((select sum(e.new_days - e.previous_days) from booking_extensions e',
  'coalesce((select sum(coalesce(e.kept_days, e.new_days) - e.previous_days) from booking_extensions e');
-- sales commissions, referral credits, reward points, the owner's list and reports count an extension whole, as they did: the booking's rental charge now leaves this part out
create function app.extensions_other(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(greatest(x.amt - e.rental_part_cents, 0)), 0)::bigint
    from (select li.extension_id, sum(li.amount_cents) as amt from booking_line_items li
           where li.booking_id = p_booking and li.stage = 'extension' and li.charge_type = 'rental_charge' and li.voided_at is null group by 1) x
    join booking_extensions e on e.id = x.extension_id and e.rental_part_cents is not null $$;
select pg_temp.patch_fn('app.sales_revenue_cents(uuid)'::regprocedure, 'greatest(b.rental_charge_cents - b.discount_cents', 'greatest(b.rental_charge_cents + app.extensions_other(b.id) - b.discount_cents');
select pg_temp.patch_fn('app.commission_base_cents_pre1109(uuid)'::regprocedure, 'greatest(b.rental_charge_cents - b.discount_cents', 'greatest(b.rental_charge_cents + app.extensions_other(b.id) - b.discount_cents');
select pg_temp.patch_fn('app.booking_revenue_cents(bookings)'::regprocedure, 'b.rental_charge_cents - b.discount_cents', 'b.rental_charge_cents + app.extensions_other(b.id) - b.discount_cents');
select pg_temp.patch_fn('app.owner_pipeline_advance()'::regprocedure, $o$rental_charge_cents = b.rental_charge_cents - b.discount_cents$o$, $n$rental_charge_cents = b.rental_charge_cents + app.extensions_other(b.id) - b.discount_cents$n$);
select pg_temp.patch_fn('app.owner_pipeline_advance()'::regprocedure, $o$calc_bps(b.rental_charge_cents - b.discount_cents$o$, $n$calc_bps(b.rental_charge_cents + app.extensions_other(b.id) - b.discount_cents$n$);
select pg_temp.patch_fn('app.owner_portal_bookings(uuid,timestamp with time zone,timestamp with time zone)'::regprocedure, $o$then b.rental_charge_cents - b.discount_cents$o$, $n$then b.rental_charge_cents + app.extensions_other(b.id) - b.discount_cents$n$);
select pg_temp.patch_fn('app.staff_sales(uuid,uuid,jsonb)'::regprocedure, $o$'rental_cents', greatest(b.rental_charge_cents - b.discount_cents$o$, $n$'rental_cents', greatest(b.rental_charge_cents + app.extensions_other(b.id) - b.discount_cents$n$);
do $$
declare
  f regprocedure;
  o constant text := 'b.rental_charge_cents - b.discount_cents';
begin
  foreach f in array array['app.rewards_on_close_pre1305(uuid)', 'app.lead_dashboard(uuid, jsonb)', 'app.game_report(uuid, jsonb)', 'app.game_report_pre0081(uuid, jsonb)']::regprocedure[] loop
    if position(o in pg_get_functiondef(f)) = 0 then raise exception '7703: % is not the version this patch was written for', f; end if;
    execute replace(pg_get_functiondef(f), o, 'b.rental_charge_cents + app.extensions_other(b.id) - b.discount_cents');
  end loop;
end $$;
select pg_temp.patch_fn('app.townhall_slides_1505(date)'::regprocedure, 'sum(b.rental_charge_cents) c from bookings b', 'sum(b.rental_charge_cents + app.extensions_other(b.id)) c from bookings b');
-- 7694: what an extension brought to the booking's rental charge is its rental part
select pg_temp.patch_fn('app.booking_rental_paid_cents(uuid)'::regprocedure, 'case when x.rental_difference_cents between',
  'case when x.rental_part_cents is not null then x.rental_part_cents when x.rental_difference_cents between');
-- and its payment is never rent, also while the money of days given back waits to be refunded
select pg_temp.patch_fn('app.booking_rental_paid_cents(uuid)'::regprocedure, '''deductible'') as apart',
  '''deductible'') or exists (select 1 from booking_extensions x where x.payment_id = p.id and x.rental_part_cents is not null) as apart');
-- a charge given back is no longer in the extension's price: put on again, it covers those days itself
select pg_temp.patch_fn('app.extension_holds(uuid, uuid, timestamptz, boolean, text, uuid, uuid)'::regprocedure, E'  select exists (',
  E'  select not exists (select 1 from booking_extensions g where g.id = p_extension and concat_ws(\'|\', p_code, coalesce(p_driver::text, \'\'), coalesce(p_addon::text, \'\')) = any (g.given_back))\n    and exists (');

-- one refund of the extension's payment waits for approval; a second change adds to it
create function app.extension_credit(p_booking uuid, p_extension uuid, p_cents bigint, p_why text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  r refunds;
  v_pay payments;
  v_key text := 'change_refund:extension:' || p_extension;
  v_left bigint;
  v_note text;
begin
  select * into b from bookings where id = p_booking;
  select p.* into v_pay from payments p join booking_extensions e on e.payment_id = p.id where e.id = p_extension and p.status = 'succeeded';
  if v_pay.id is null or coalesce(p_cents, 0) <= 0 then return; end if;
  -- never more than was paid for the extension and not given back
  v_left := v_pay.amount_cents - coalesce((select sum(rf.amount_cents) from refunds rf where rf.payment_id = v_pay.id and rf.status <> 'rejected'), 0);
  p_cents := least(p_cents, v_left);
  if p_cents <= 0 then return; end if;
  select * into r from refunds where payment_id = v_pay.id and refund_of = 'booking_change' and status = 'pending_approval' order by created_at desc limit 1 for update;
  v_note := left(format('Paid for an extension of booking %s. %s', b.booking_number, p_why), 1000);
  if r.id is not null then
    update refunds set amount_cents = amount_cents + p_cents, note = left(coalesce(note || ' ', '') || p_why, 1000) where id = r.id returning * into r;
    update tasks set detail = format('%s is owed back of the extension (%s). The refund waits for approval, or the credit moves to another booking.', app.fmt_money(r.amount_cents), r.note)
     where dedupe_key = v_key and status in ('open', 'in_progress', 'waiting');
    return;
  end if;
  insert into refunds (booking_id, payment_id, reason, refund_of, amount_cents, status, note)
  values (b.id, v_pay.id, 'other', 'booking_change', p_cents, 'pending_approval', v_note) returning * into r;
  perform app.raise_task(p_type => 'change_refund', p_queue => 'finance', p_title => format('Booking %s: part of a paid extension is owed back', b.booking_number),
    p_detail => format('%s is owed back of the extension (%s). The refund waits for approval, or the credit moves to another booking.', app.fmt_money(p_cents), v_note),
    p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_related_table => 'refunds', p_related_id => r.id, p_dedupe => v_key);
end $$;

-- the booking now ends before the end of a paid extension: its line keeps the days still used, the rest is owed back. Days put back
-- while that refund still waits are taken off the refund again; once it is approved they are new days, billed as such. Newest first.
-- With p_return nothing is written: the answer is what an edit to that return would put back.
create function app.extensions_shrink(p_booking uuid, p_return timestamptz default null) returns bigint
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  e booking_extensions;
  r refunds;
  v_left integer;
  v_days integer;
  v_was bigint;
  v_now bigint;
  v_back bigint := 0;
begin
  select * into b from bookings where id = p_booking;
  b.return_at := coalesce(p_return, b.return_at);
  for e in select * from booking_extensions x where x.booking_id = p_booking and x.status = 'confirmed' and x.rental_part_cents is not null and x.payment_id is not null
            order by x.new_return_at desc, x.seq desc
  loop
    continue when b.return_at = coalesce(e.kept_return_at, e.new_return_at);
    if b.return_at > coalesce(e.kept_return_at, e.new_return_at) then
      continue when e.sold_lines is null
        or exists (select 1 from booking_extensions n where n.booking_id = p_booking and n.status = 'confirmed' and n.seq > e.seq
                    and coalesce(n.kept_days, n.new_days) > n.previous_days and n.previous_return_at < e.new_return_at);
    elsif e.sold_lines is null then
      e.sold_lines := jsonb_build_object('days', coalesce(e.kept_days, e.new_days) - e.previous_days, 'part', e.rental_part_cents, 'until', coalesce(e.kept_return_at, e.new_return_at),
        'lines', (select coalesce(jsonb_agg(jsonb_build_array(li.id, li.amount_cents, li.hst_cents)), '[]'::jsonb)
                    from booking_line_items li where li.extension_id = e.id and li.stage = 'extension' and li.voided_at is null and li.charged_to_renter));
    end if;
    v_days := (e.sold_lines ->> 'days')::integer;
    v_left := least(greatest(ceil(extract(epoch from b.return_at - e.previous_return_at) / 86400.0)::integer, 0), v_days);
    continue when v_days <= 0 or v_left = coalesce(e.kept_days, e.new_days) - e.previous_days;
    select coalesce(sum(li.amount_cents + li.hst_cents), 0) into v_was from booking_line_items li
     where li.extension_id = e.id and li.stage = 'extension' and li.voided_at is null and li.charged_to_renter;
    select coalesce(sum(round((l.value ->> 1)::numeric * v_left / v_days) + round((l.value ->> 2)::numeric * v_left / v_days)), 0)::bigint into v_now
      from jsonb_array_elements(e.sold_lines -> 'lines') l;
    if v_now > v_was then
      -- as many days as the refund that waits still holds
      select * into r from refunds rf where rf.payment_id = e.payment_id and rf.refund_of = 'booking_change' and rf.status = 'pending_approval' order by rf.created_at desc limit 1 for update;
      continue when r.id is null;
      while v_now - v_was > r.amount_cents loop
        v_left := v_left - 1;
        select coalesce(sum(round((l.value ->> 1)::numeric * v_left / v_days) + round((l.value ->> 2)::numeric * v_left / v_days)), 0)::bigint into v_now
          from jsonb_array_elements(e.sold_lines -> 'lines') l;
      end loop;
      continue when v_now <= v_was;
      v_back := v_back + v_now - v_was;
    end if;
    continue when p_return is not null;
    update booking_line_items li set amount_cents = round((l.value ->> 1)::numeric * v_left / v_days), unit_amount_cents = round((l.value ->> 1)::numeric * v_left / v_days),
           quantity = 1, hst_cents = round((l.value ->> 2)::numeric * v_left / v_days),
           voided_at = case when v_left = 0 then now() end, void_reason = case when v_left = 0 then 'the rental now ends before these days' end
      from jsonb_array_elements(e.sold_lines -> 'lines') l where li.id = (l.value ->> 0)::uuid;
    update booking_extensions set sold_lines = e.sold_lines, rental_part_cents = round((e.sold_lines ->> 'part')::numeric * v_left / v_days), kept_days = e.previous_days + v_left,
           kept_return_at = least(greatest(b.return_at, e.previous_return_at), e.previous_return_at + make_interval(days => v_left), (e.sold_lines ->> 'until')::timestamptz) where id = e.id;
    if v_now < v_was then
      perform app.extension_credit(p_booking, e.id, v_was - v_now, format('%s of its %s days are used now.', v_left, e.new_days - e.previous_days));
    elsif r.amount_cents = v_now - v_was then
      update refunds set status = 'rejected', note = left(coalesce(note || ' ', '') || 'Not needed any more: the days were put back.', 1000) where id = r.id;
      update tasks set status = 'cancelled', completed_at = now(), completion_note = 'The days were put back: nothing is owed back'
       where dedupe_key = 'change_refund:extension:' || e.id and status in ('open', 'in_progress', 'waiting');
    elsif v_now > v_was then
      update refunds set amount_cents = amount_cents - (v_now - v_was), note = left(coalesce(note || ' ', '') || format('%s of its days are used again.', v_left), 1000) where id = r.id returning * into r;
      update tasks set detail = format('%s is owed back of the extension (%s). The refund waits for approval, or the credit moves to another booking.', app.fmt_money(r.amount_cents), r.note)
       where dedupe_key = 'change_refund:extension:' || e.id and status in ('open', 'in_progress', 'waiting');
    end if;
  end loop;
  return v_back;
end $$;

-- a daily charge that was in an extension's price is no longer on the booking: its share comes off the extension's line. True when one was.
create function app.extensions_give_back(p_booking uuid) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x record;
  v_line booking_line_items;
  v_net bigint;
  v_hst bigint;
  v_any boolean := false;
begin
  for x in
    select distinct on (t.extension_id, k.key) t.extension_id, k.key, li.amount_cents, li.hst_cents, f.label, t.added_days,
           -- the days its line covered: those first booked and each extension sold without it
           app.booking_own_days(p_booking) + coalesce((select sum(o.added_days) from app.extensions_billed(p_booking) o
             where not app.extension_holds(p_booking, o.extension_id, o.sold_at, o.all_in, li.charge_type, li.driver_id, ba.addon_id)), 0) as days
      from app.extensions_billed(p_booking) t join booking_extensions e on e.id = t.extension_id and e.rental_part_cents is not null and e.payment_id is not null
      join booking_line_items li on li.booking_id = p_booking and li.stage = 'booking' and li.created_at <= t.sold_at and li.voided_at > t.sold_at and li.charged_to_renter
      join fee_types f on f.code = li.charge_type
      left join booking_addons ba on ba.id = li.booking_addon_id
      cross join lateral (select concat_ws('|', li.charge_type, coalesce(li.driver_id::text, ''), coalesce(ba.addon_id::text, '')) as key) k
     where t.all_in and not k.key = any (e.given_back)
       and (li.charge_type in ('young_driver_18_20', 'young_driver_21_25', 'additional_driver', 'winter_tire', 'baby_seat', 'coverage_sold') or ba.pricing_unit = 'per_day')
       and not exists (select 1 from booking_line_items n left join booking_addons na on na.id = n.booking_addon_id
                        where n.booking_id = p_booking and n.stage = 'booking' and n.voided_at is null and n.charge_type = li.charge_type
                          and n.driver_id is not distinct from li.driver_id and na.addon_id is not distinct from ba.addon_id)
     order by t.extension_id, k.key, li.created_at desc
  loop
    select * into v_line from booking_line_items where extension_id = x.extension_id and stage = 'extension' and charge_type = 'rental_charge' and voided_at is null limit 1 for update;
    v_net := least(round(x.amount_cents::numeric * x.added_days / x.days)::bigint, v_line.amount_cents);
    v_hst := least(round(x.hst_cents::numeric * x.added_days / x.days)::bigint, v_line.hst_cents);
    update booking_extensions set given_back = given_back || x.key where id = x.extension_id;
    v_any := true;
    continue when v_line.id is null or v_net + v_hst <= 0;
    update booking_line_items set amount_cents = amount_cents - v_net, unit_amount_cents = amount_cents - v_net, quantity = 1, hst_cents = hst_cents - v_hst where id = v_line.id;
    -- days put back later come back without that charge
    update booking_extensions e set sold_lines = jsonb_set(e.sold_lines, '{lines}', (select jsonb_agg(case when l.value ->> 0 = v_line.id::text
          then jsonb_build_array(v_line.id, greatest((l.value ->> 1)::bigint - round(v_net::numeric * (e.sold_lines ->> 'days')::integer / x.added_days), 0),
                                 greatest((l.value ->> 2)::bigint - round(v_hst::numeric * (e.sold_lines ->> 'days')::integer / x.added_days), 0)) else l.value end)
        from jsonb_array_elements(e.sold_lines -> 'lines') l)) where e.id = x.extension_id and e.sold_lines is not null;
    perform app.extension_credit(p_booking, x.extension_id, v_net + v_hst, format('%s was taken off: its %s extended days.', x.label, x.added_days));
  end loop;
  return v_any;
end $$;

select pg_temp.patch_fn('app.sync_booking_price(uuid)'::regprocedure, '  v_out := app.price_own_lines(',
  E'  perform app.extensions_shrink(p_booking);   -- 7703\n  v_out := app.price_own_lines(');
select pg_temp.patch_fn('app.sync_booking_price(uuid)'::regprocedure, E'  select coalesce(sum(amount_cents), 0), coalesce(sum(hst_cents), 0) into v_sub, v_hst\n',
  E'  perform app.extensions_give_back(p_booking);   -- 7703\n  select coalesce(sum(amount_cents), 0), coalesce(sum(hst_cents), 0) into v_sub, v_hst\n');
-- a longer rental at the booking's price a day: the days put back into a cut extension are on its own line already
select pg_temp.patch_fn('app.booking_staff_edit_pre2370(uuid, jsonb)'::regprocedure, '  v_target := app.extension_all_in_target(b.id, v_to);',
  '  v_target := app.extension_all_in_target(b.id, v_to) - app.extensions_shrink(b.id, v_to);   -- 7703');
-- the search for that price starts from a rental that holds them, or the first days' rental would read as less than nothing
select pg_temp.patch_fn('app.ext_staff_solve(text, uuid, uuid, jsonb, bigint, jsonb)'::regprocedure, '  t0 := app.ext_staff_trial(',
  E'  b.rental_charge_cents := b.rental_charge_cents + round(app.extensions_shrink(b.id, coalesce(nullif(p -> \'changes\' ->> \'return_at\', \'\')::timestamptz, b.return_at)) * 10000.0 / (10000 + b.hst_bps))::bigint;   -- 7703\n  t0 := app.ext_staff_trial(');
-- a charge for the whole trip that an extension's price held covers the days first booked: a cut or longer rental scales it by those alone
create function app.trip_fee_ratio(p_booking uuid, p_code text, p_days integer) returns numeric
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when bool_and(e.rental_part_cents is not null and app.extension_holds(p_booking, t.extension_id, t.sold_at, t.all_in, p_code, null, null))
              then case when p_days < max(b.billable_days) then least(p_days, app.booking_own_days(p_booking)) else p_days - max(b.billable_days) + app.booking_own_days(p_booking)
                          -- days that go back to a cut extension are its own
                          - least(p_days - max(b.billable_days), coalesce((select sum((x.sold_lines ->> 'days')::integer - (x.kept_days - x.previous_days)) from booking_extensions x
                              where x.booking_id = p_booking and x.status = 'confirmed' and x.sold_lines is not null and x.kept_days is not null
                                and exists (select 1 from refunds rf where rf.payment_id = x.payment_id and rf.refund_of = 'booking_change' and rf.status = 'pending_approval')), 0)) end::numeric
                   / app.booking_own_days(p_booking)
              else p_days::numeric / max(b.billable_days) end
    from bookings b left join app.extensions_billed(b.id) t on true left join booking_extensions e on e.id = t.extension_id where b.id = p_booking $$;
select pg_temp.patch_fn('app.booking_staff_edit_pre1201(uuid, jsonb)'::regprocedure, 'round(x.amount_cents * v_ratio)::bigint', 'round(x.amount_cents * app.trip_fee_ratio(b.id, x.charge_type, v_days))::bigint');
-- a refund of an extension's payment does not make the booking itself less paid
select pg_temp.patch_fn('app.booking_paid_over(uuid)'::regprocedure, $o$where rf.booking_id = p_booking and rf.status <> 'rejected' and not ($o$,
  $n$where rf.booking_id = p_booking and rf.status <> 'rejected'
                  and not (rf.refund_of = 'booking_change' and exists (select 1 from booking_extensions e where e.payment_id = rf.payment_id)) and not ($n$);

-- a credit that waits for approval goes back as it is: the cancellation's percentage is worked out on the rest
select pg_temp.patch_fn('app.preview_cancellation_pre0066(uuid, timestamptz, text)'::regprocedure, '  v_paid := app.booking_paid_cents(p_booking);',
  E'  v_paid := greatest(app.booking_paid_cents(p_booking) - coalesce((select sum(rf.amount_cents) from refunds rf where rf.booking_id = p_booking\n    and rf.refund_of = \'booking_change\' and rf.status in (\'pending_approval\', \'approved\', \'processing\', \'failed\')), 0), 0);   -- 7703');

revoke all on function app.extension_rental_part(uuid, jsonb), app.extensions_rental(uuid), app.extension_credit(uuid, uuid, bigint, text), app.extensions_shrink(uuid, timestamptz),
  app.extensions_give_back(uuid), app.trip_fee_ratio(uuid, text, integer), app.extensions_other(uuid) from public, anon, authenticated;
grant execute on function app.extension_rental_part(uuid, jsonb), app.extensions_rental(uuid), app.extension_credit(uuid, uuid, bigint, text), app.extensions_shrink(uuid, timestamptz),
  app.extensions_give_back(uuid), app.trip_fee_ratio(uuid, text, integer), app.extensions_other(uuid) to service_role;
