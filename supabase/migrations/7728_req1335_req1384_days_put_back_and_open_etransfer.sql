-- 7728: REQ-1335 and REQ-1384, what 7703 and 7688 left open.
--   1. An extension is cut, the refund that waited is declined, and the days are then put back: the renter paid for those days and
--      never got the money back, so they are not billed again. 7703 only looked at a refund that still waited. Days now come back on
--      the money still held of the extension's payment: what was paid, less what was given back or is on its way, less what its days
--      use now. A refund that waits is used first. Only days past that money are billed as new ones.
--   2. A salesperson's commission on an extension that was cut follows the days and the money that stayed.
--   3. owner_bookings shows the same rental as the owner portal once an extension was changed.
--   (Also: the credit of an extension goes to the payment that bought it, not to a gift card.)
--   4. A deposit waits while an e-Transfer reported for it is not confirmed or declined (Dec 25: a card hold could be let go while
--      the e-Transfer that replaces it was still unconfirmed). An Admin can still release past it with a written reason, and the e-Transfer is then
--      recorded as the deposit.
-- Nothing here bills, refunds, releases or sends anything. SCHEMA_MARKER 7728.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7728: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. days put back on money that is still held
-- what pays for days put back: paid for the extension, not used by its days, and not given back or on its way back. A refund that
-- waits for approval still counts as held. A payment that was voided or disputed (unless we won) pays for nothing.
create function app.extension_held(p_extension uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select greatest(p.amount_cents
      - coalesce((select sum(rf.amount_cents) from refunds rf where rf.payment_id = p.id and rf.status <> 'rejected'
                     and not (rf.refund_of = 'booking_change' and rf.status = 'pending_approval')), 0)
      - coalesce((select sum(r.amount_cents) from payments r where r.parent_payment_id = p.id and r.kind = 'refund' and r.status = 'succeeded'
                    and not exists (select 1 from refunds x where x.refund_payment_id = r.id)), 0)
      - coalesce((select sum(li.amount_cents + li.hst_cents) from booking_line_items li
                   where li.extension_id = e.id and li.stage = 'extension' and li.voided_at is null and li.charged_to_renter), 0), 0)
    from booking_extensions e join payments p on p.id = e.payment_id and p.status = 'succeeded'
   where e.id = p_extension and not exists (select 1 from disputes d where d.payment_id = p.id and d.status <> 'won')), 0)::bigint $$;

-- a later extension sold days in the place of this one's
create function app.extension_followed(p_extension uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from booking_extensions e join booking_extensions n on n.booking_id = e.booking_id and n.status = 'confirmed' and n.seq > e.seq
                    and coalesce(n.kept_days, n.new_days) > n.previous_days and n.previous_return_at < e.new_return_at where e.id = p_extension) $$;

-- the days of a cut extension that can come back without a new charge: none once a later extension sold days in its place
create function app.extension_days_back(p_extension uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select least(s.days - (e.kept_days - e.previous_days),
                                -- each line is rounded by itself, so a day can cost a few cents more than its share
                                floor((m.held + 2 * s.n)::numeric * s.days / nullif(s.total, 0))::integer)
    from booking_extensions e
    cross join lateral (select (e.sold_lines ->> 'days')::integer as days, count(*) as n, sum((l.value ->> 1)::bigint + (l.value ->> 2)::bigint) as total
                          from jsonb_array_elements(e.sold_lines -> 'lines') l) s
    cross join lateral (select app.extension_held(e.id) as held) m
   where e.id = p_extension and e.sold_lines is not null and e.kept_days is not null and m.held > 0 and not app.extension_followed(e.id)), 0) $$;

revoke all on function app.extension_held(uuid), app.extension_followed(uuid), app.extension_days_back(uuid) from public, anon, authenticated;
grant execute on function app.extension_held(uuid), app.extension_followed(uuid), app.extension_days_back(uuid) to service_role;

select pg_temp.patch_fn('app.extensions_shrink(uuid,timestamp with time zone)'::regprocedure, $o$  v_back bigint := 0;$o$, $n$  v_back bigint := 0;
  v_held bigint;
  v_take bigint;$n$);
select pg_temp.patch_fn('app.extensions_shrink(uuid,timestamp with time zone)'::regprocedure, $o$      -- as many days as the refund that waits still holds$o$,
  $n$      -- as many days as the money still held pays for: the refund that waits, and what a declined refund left here$n$);
select pg_temp.patch_fn('app.extensions_shrink(uuid,timestamp with time zone)'::regprocedure, $o$      continue when r.id is null;
      while v_now - v_was > r.amount_cents loop$o$, $n$      v_held := app.extension_held(e.id);
      continue when v_held <= 0;
      while v_now - v_was > v_held loop$n$);
select pg_temp.patch_fn('app.extensions_shrink(uuid,timestamp with time zone)'::regprocedure, $o$      v_back := v_back + v_now - v_was;$o$,
  $n$      v_back := v_back + v_now - v_was;
      v_take := least(v_now - v_was, coalesce(r.amount_cents, 0));$n$);
select pg_temp.patch_fn('app.extensions_shrink(uuid,timestamp with time zone)'::regprocedure, $o$    elsif r.amount_cents = v_now - v_was then$o$,
  $n$    elsif v_now = v_was or v_take = 0 then
      null; -- no refund waits: the days come back on money that was never given back
    elsif r.amount_cents = v_take then$n$);
select pg_temp.patch_fn('app.extensions_shrink(uuid,timestamp with time zone)'::regprocedure, $o$    elsif v_now > v_was then
      update refunds set amount_cents = amount_cents - (v_now - v_was)$o$, $n$    else
      update refunds set amount_cents = amount_cents - v_take$n$);
select pg_temp.patch_fn('app.extensions_shrink(uuid,timestamp with time zone)'::regprocedure, $o$exists (select 1 from booking_extensions n where n.booking_id = p_booking and n.status = 'confirmed' and n.seq > e.seq
                    and coalesce(n.kept_days, n.new_days) > n.previous_days and n.previous_return_at < e.new_return_at)$o$, 'app.extension_followed(e.id)');
select pg_temp.patch_fn('app.trip_fee_ratio(uuid,text,integer)'::regprocedure, $o$coalesce((select sum((x.sold_lines ->> 'days')::integer - (x.kept_days - x.previous_days)) from booking_extensions x
                              where x.booking_id = p_booking and x.status = 'confirmed' and x.sold_lines is not null and x.kept_days is not null
                                and exists (select 1 from refunds rf where rf.payment_id = x.payment_id and rf.refund_of = 'booking_change' and rf.status = 'pending_approval')), 0)$o$,
  $n$coalesce((select sum(app.extension_days_back(x.id)) from booking_extensions x where x.booking_id = p_booking and x.status = 'confirmed'), 0)$n$);

-- the credit of an extension goes back to the payment that bought it, never to a gift card that paid for the first days
select pg_temp.patch_fn('app.gift_refunds_before()'::regprocedure, 'if new.gift_split_of is not null or new.amount_cents <= 0 then return new; end if;',
  $n$if new.gift_split_of is not null or new.amount_cents <= 0
     or (new.refund_of = 'booking_change' and exists (select 1 from booking_extensions e where e.payment_id = new.payment_id)) then return new; end if;$n$);

-- ================================================================ 2. commission on what stayed of an extension
create function app.extension_kept_rental(e booking_extensions) returns bigint
language sql immutable set search_path = public, app, pg_temp as $$
  select case when e.kept_days is null or e.new_days <= e.previous_days then greatest(e.rental_difference_cents, 0)
              else round(greatest(e.rental_difference_cents, 0)::numeric * least(greatest(e.kept_days - e.previous_days, 0), e.new_days - e.previous_days) / (e.new_days - e.previous_days)) end::bigint $$;
revoke all on function app.extension_kept_rental(booking_extensions) from public, anon, authenticated;
grant execute on function app.extension_kept_rental(booking_extensions) to service_role;
select pg_temp.patch_fn('app.commission_sync(uuid)'::regprocedure, 'sum(greatest(e.rental_difference_cents, 0))::bigint as base, sum(greatest(e.new_days - e.previous_days, 0))::integer as days',
  'sum(app.extension_kept_rental(e))::bigint as base, sum(greatest(coalesce(e.kept_days, e.new_days) - e.previous_days, 0))::integer as days');
select pg_temp.patch_fn('app.ext_other_base_cents(uuid,uuid)'::regprocedure, 'sum(greatest(e.rental_difference_cents, 0))', 'sum(app.extension_kept_rental(e))');
-- the days are written before the lines: a changed line works the commission out again
do $$
declare
  d text := pg_get_functiondef('app.extensions_shrink(uuid,timestamp with time zone)'::regprocedure);
  a int := strpos(d, '    update booking_line_items li set amount_cents');
  b int := strpos(d, '    update booking_extensions set sold_lines');
  c int := strpos(d, '    if v_now < v_was then');
begin
  if not (0 < a and a < b and b < c) then raise exception '7728: extensions_shrink is not the version this patch was written for'; end if;
  execute left(d, a - 1) || substr(d, b, c - b) || substr(d, a, b - a) || substr(d, c);
end $$;

-- ================================================================ 3. the owner's list
-- the sum of app.extensions_other, written out: a view's functions run with the reader's rights, and an owner may not call it for any booking
do $$
declare
  d text := pg_get_viewdef('public.owner_bookings'::regclass);
  o text := '((b.rental_charge_cents - b.discount_cents)';
begin
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception '7728: owner_bookings is not the version this patch was written for'; end if;
  execute 'create or replace view public.owner_bookings with (security_barrier = true) as ' || replace(d, o, $n$(((b.rental_charge_cents + (select coalesce(sum(greatest(q.amt - e.rental_part_cents, 0)), 0)::bigint
      from (select li.extension_id, sum(li.amount_cents) as amt from booking_line_items li
             where li.booking_id = b.id and li.stage = 'extension' and li.charge_type = 'rental_charge' and li.voided_at is null group by 1) q
      join booking_extensions e on e.id = q.extension_id and e.rental_part_cents is not null)) - b.discount_cents)$n$);
end $$;

-- ================================================================ 4. a deposit whose e-Transfer is not confirmed
select pg_temp.patch_fn('app.deposit_blockers(uuid)'::regprocedure, $o$    || app.deposit_message_blockers(p_booking)$o$, $n$    || app.deposit_message_blockers(p_booking)
    || coalesce((select jsonb_agg(jsonb_build_object('kind', 'etransfer', 'label',
         -- the site takes one deposit at a time: the hold goes first, then the e-Transfer that replaces it is confirmed
         case when exists (select 1 from deposits d where d.booking_id = p_booking and d.method = 'card_hold' and d.status = 'held')
              then format('The e-Transfer %s of %s that replaces the card hold is not confirmed yet: once the money is in the bank, an Admin releases the hold with that reason and then confirms it', x.report_number, app.fmt_money(x.amount_cents))
              else format('The e-Transfer %s of %s for the deposit is not confirmed yet: confirm or decline it first', x.report_number, app.fmt_money(x.amount_cents)) end))
       from etransfer_reports x where x.booking_id = p_booking and x.status = 'open' and x.covers in ('deposit', 'both')), '[]'::jsonb)$n$);
-- the e-Transfer that replaces a card hold is recorded once the hold is released: until now that was refused as "already taken"
create function app.deposit_hold_replaced(d deposits) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(d.method = 'card_hold' and d.status = 'settled' and d.released_cents = d.amount_cents and d.applied_cents = 0 and d.held_back_cents = 0 and d.captured_cents = 0
     and exists (select 1 from etransfer_reports x where x.booking_id = d.booking_id and x.status = 'open' and x.covers in ('deposit', 'both')), false) $$;
revoke all on function app.deposit_hold_replaced(deposits) from public, anon, authenticated;
grant execute on function app.deposit_hold_replaced(deposits) to service_role;
select pg_temp.patch_fn('app.record_offline_deposit(uuid,uuid,text,bigint,text,date,text)'::regprocedure, $o$  if d.id is not null and d.status not in ('pending', 'failed') then$o$,
  $n$  if p_method = 'e_transfer' and app.deposit_hold_replaced(d) then
    update deposits set status = 'pending', released_cents = 0, released_at = null, release_approved_by = null, release_due_on = null, hold_lapsed_at = null where id = d.id returning * into d;
  end if;
  if d.id is not null and d.status not in ('pending', 'failed') then$n$);
select pg_temp.patch_fn('app.etransfer_plan(uuid,bigint)'::regprocedure, $o$when d.id is null or d.status in ('pending', 'failed') then$o$,
  $n$when d.id is null or d.status in ('pending', 'failed') or app.deposit_hold_replaced(d) then$n$);
