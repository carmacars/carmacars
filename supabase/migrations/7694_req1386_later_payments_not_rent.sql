-- 7694_req1386_later_payments_not_rent.sql (REQ-1386)
-- app.booking_pay_schedule compares the booking's own total (stage 'booking' lines) with what was paid. It read
-- app.booking_paid_cents, which counts every payment but the deposit: a charge added after the return and paid,
-- a paid extension or a tip then stood as rent paid, and unpaid rent left Overdue payments, the caller balance and the car board.
-- booking_paid_cents keeps its meaning (all the money: the fee breakdown, the invoice and the paid notices read it).

create function app.booking_rental_paid_cents(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  -- what the renter paid toward the booking itself: all payments, less tips, the insurer's payments and what later charges used up
  with ext as (
    -- a paid extension adds its rental to rental_charge_cents; only a reprice brings the booking's own line up to that figure
    select coalesce(sum(l.amount_cents), 0) >= (select b.rental_charge_cents from bookings b where b.id = p_booking) as folded
      from booking_line_items l where l.booking_id = p_booking and l.stage = 'booking' and l.charge_type = 'rental_charge' and l.voided_at is null
  ), pay as (
    select p.id, p.purpose, p.method, p.kind,
           greatest(p.amount_cents - coalesce((select sum(f.amount_cents) from refunds f where f.payment_id = p.id and f.status = 'paid'), 0), 0) as net,
           -- the lines outside the booking's total that this payment is tied to, less what the deposit paid of them.
           -- An extension stands outside the total until a reprice of the booking folds its rental into the 'booking' lines; once
           -- folded, its payment counts
           (select sum(greatest(l.amount_cents + l.hst_cents
                     - coalesce((select sum(e.amount_cents) from deposit_events e left join payments px on px.id = e.payment_id
                                  where e.line_item_id = l.id and e.kind = 'applied' and (px.id is null or px.status not in ('failed', 'cancelled'))), 0), 0))
              from booking_line_items l where l.payment_id = p.id and l.stage <> 'booking' and l.voided_at is null and l.charged_to_renter
                and (l.stage <> 'extension' or not (select folded from ext))) as later,
           exists (select 1 from booking_line_items l where l.payment_id = p.id) as tied
      from payments p
     where p.booking_id = p_booking and p.status = 'succeeded' and p.kind in ('charge', 'capture') and p.purpose <> 'deposit'
  )
  select app.booking_paid_cents(p_booking)
       - coalesce((select sum(case when purpose = 'tip' or method = 'insurer' then net else least(net, coalesce(later, 0)) end) from pay), 0)
       -- a later payment not tied to a line: the open later charges take it first (app.booking_balance_open takes the same money off
       -- them); what is over still counts for the rental
       - least(coalesce((select sum(net) from pay where purpose = 'post_rental' and method <> 'insurer' and kind = 'charge' and not tied), 0),
               coalesce((select sum(app.line_open_cents(l.id)) from booking_line_items l
                          where l.booking_id = p_booking and l.stage <> 'booking' and l.statement_id is not null and l.voided_at is null and l.charged_to_renter
                            and l.amount_cents > 0), 0))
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
