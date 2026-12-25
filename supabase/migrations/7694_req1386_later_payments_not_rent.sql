-- 7694_req1386_later_payments_not_rent.sql (REQ-1386)
-- app.booking_pay_schedule compares the booking's own total (stage 'booking' lines) with what was paid. It read
-- app.booking_paid_cents, which counts every payment but the deposit: a charge added after the return and paid,
-- a paid extension or a tip then stood as rent paid, and unpaid rent left Overdue payments, the caller balance and the car board.
-- booking_paid_cents keeps its meaning (all the money: the fee breakdown, the invoice and the paid notices read it).

create function app.booking_rental_paid_cents(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  -- what the renter paid toward the booking itself: all payments, less tips, damage, tolls, the insurer's payments and what later charges used up
  with ext as (
    -- An extension stands outside the booking's total until a reprice folds its rental into the 'booking' lines; once folded, its payment
    -- counts. A paid extension raises rental_charge_cents by its rental, so it is folded when the booking's own rental lines reach that
    -- figure less what the extensions added after it brought
    select l.id,
           coalesce((select sum(o.amount_cents) from booking_line_items o where o.booking_id = p_booking and o.stage = 'booking' and o.charge_type = 'rental_charge' and o.voided_at is null), 0)
           >= b.rental_charge_cents
              - coalesce((select sum(case when x.rental_difference_cents between 0 and n.amount_cents then x.rental_difference_cents else n.amount_cents end)
                            from booking_line_items n left join booking_extensions x on x.id = n.extension_id
                           where n.booking_id = p_booking and n.stage = 'extension' and n.charge_type = 'rental_charge' and n.voided_at is null
                             and n.created_at > l.created_at and (n.extension_id is null or n.extension_id is distinct from l.extension_id)), 0) as folded
      from booking_line_items l join bookings b on b.id = l.booking_id
     where l.booking_id = p_booking and l.stage = 'extension'
  ), pay as (
    select p.id, p.kind, p.amount_cents, rf.all_cents, rf.goodwill_cents,
           greatest(p.amount_cents - rf.all_cents, 0) as net,
           p.purpose = 'post_rental' as post,
           -- never rent, whatever it is tied to
           p.method = 'insurer' or p.purpose in ('tip', 'toll_ticket', 'damage', 'deductible') as apart,
           -- the lines outside the booking's total that this payment is tied to, less what the deposit paid of them
           coalesce((select sum(greatest(l.amount_cents + l.hst_cents
                     - coalesce((select sum(e.amount_cents) from deposit_events e left join payments px on px.id = e.payment_id
                                  where e.line_item_id = l.id and e.kind = 'applied' and (px.id is null or px.status not in ('failed', 'cancelled'))), 0), 0))
              from booking_line_items l where l.payment_id = p.id and l.stage <> 'booking' and l.voided_at is null and l.charged_to_renter
                and (l.stage <> 'extension' or not (select x.folded from ext x where x.id = l.id))), 0) as later,
           exists (select 1 from booking_line_items l where l.payment_id = p.id) as tied
      from payments p
      cross join lateral (select coalesce(sum(f.amount_cents), 0) as all_cents, coalesce(sum(f.amount_cents) filter (where f.reason = 'goodwill'), 0) as goodwill_cents
                            from refunds f where f.payment_id = p.id and f.status = 'paid') rf
     where p.booking_id = p_booking and p.status = 'succeeded' and p.kind in ('charge', 'capture') and p.purpose <> 'deposit'
  )
  select app.booking_paid_cents(p_booking)
       - greatest(
           coalesce((select sum(case when apart then net else least(net, later) end) from pay), 0)
           -- a later payment not tied to a line: the open later charges take it first (app.booking_balance_open takes the same money off
           -- them); what is over still counts for the rental
           + least(coalesce((select sum(net) from pay where post and not apart and kind = 'charge' and not tied), 0),
                   coalesce((select sum(app.line_open_cents(l.id)) from booking_line_items l
                              where l.booking_id = p_booking and l.stage <> 'booking' and l.statement_id is not null and l.voided_at is null and l.charged_to_renter
                                and l.amount_cents > 0), 0))
           -- a refund larger than the payment it names gave back other money too: booking_paid_cents took it off already
           - coalesce((select sum(greatest(all_cents - amount_cents, 0)) from pay), 0), 0)
       -- rent given back as goodwill was paid, and is not asked for again (the Money tab does not ask for it either)
       + coalesce((select sum(least(goodwill_cents, amount_cents)) from pay where not apart and later = 0 and not (post and not tied)), 0)
$$;
revoke all on function app.booking_rental_paid_cents(uuid) from public, anon, authenticated;
grant execute on function app.booking_rental_paid_cents(uuid) to service_role;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7694: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.booking_pay_schedule(uuid, timestamptz)',
  $o$v_paid := greatest(app.booking_paid_cents(b.id) - v_ins_paid, 0);$o$,
  $n$v_paid := greatest(app.booking_rental_paid_cents(b.id), 0);   -- 7694: a paid later charge, a tip or the insurer's part is not rent$n$);
select pg_temp.patch_fn('app.overdue_payments(uuid, jsonb)',
  $o$b.total_due_at_booking_cents > app.booking_paid_cents(b.id)$o$, $n$b.total_due_at_booking_cents > app.booking_rental_paid_cents(b.id)$n$);
