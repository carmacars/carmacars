-- REQ-1517 (Jan 1 2027). An insurer's cheque is recorded with purpose 'other' and method 'cheque', like money from the renter, and nothing named
-- the insurer's invoice. On a rental an insurer pays for, all of it looked paid too much: 5 false To dos on the first run, and a later toll or
-- ticket of the renter would have counted as paid by it. The payment now names its invoice, and such money is never money left over.
-- the payments already recorded: the one that paid the invoice in full has its amount and its time, else the ones on the booking add up to it
update payments p set insurer_invoice_id = i.id
  from insurer_invoices i
 where p.booking_id = i.booking_id and i.paid_cents > 0 and p.purpose = 'other' and p.kind = 'charge' and p.status = 'succeeded'
   and ((p.amount_cents = i.paid_cents and p.processed_at = i.paid_at)
        or ((select count(*) from insurer_invoices o where o.booking_id = i.booking_id and o.paid_cents > 0) = 1
            and (select sum(x.amount_cents) from payments x where x.booking_id = i.booking_id and x.purpose = 'other' and x.kind = 'charge' and x.status = 'succeeded') = i.paid_cents));
do $$
declare n integer;
begin
  select count(*) into n from insurer_invoices i where i.paid_cents > 0 and i.paid_cents is distinct from (select sum(p.amount_cents) from payments p where p.insurer_invoice_id = i.id);
  if n > 0 then raise exception '7940: % insurer invoices have a payment that was not found', n; end if;
end $$;

-- what an insurer paid on a booking's invoices, less what went back to it
create function app.insurer_paid_cents(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(greatest(0, p.amount_cents - coalesce((select sum(f.amount_cents) from refunds f where f.payment_id = p.id and f.status = 'paid'), 0))), 0)::bigint
    from payments p where p.booking_id = p_booking and p.insurer_invoice_id is not null and p.kind = 'charge' and p.status = 'succeeded'
$$;
-- the part of it above the insurer's share (the share was cut, or the bill went back to the renter): it pays the rest of the rental, so the
-- renter is not asked for it, and it is never theirs to get back
create function app.insurer_paid_extra(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(0, app.insurer_paid_cents(b.id) - coalesce(b.insurer_share_cents, 0) - coalesce(b.insurer_hst_cents, 0))::bigint from bookings b where b.id = p_booking
$$;
revoke all on function app.insurer_paid_cents(uuid), app.insurer_paid_extra(uuid) from public, anon, authenticated;
grant execute on function app.insurer_paid_cents(uuid), app.insurer_paid_extra(uuid) to service_role;

-- p: old and new texts in pairs, all replaced in one go; each old text is there once
create function pg_temp.patch_fn(p_fn regprocedure, variadic p text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); n integer; i integer;
begin
  for i in 1 .. cardinality(p) / 2 loop
    n := (length(d) - length(replace(d, p[2 * i - 1], ''))) / length(p[2 * i - 1]);
    if n <> 1 then raise exception '7940: % is there % times in %', p[2 * i - 1], n, p_fn; end if;
    d := replace(d, p[2 * i - 1], p[2 * i]);
  end loop;
  execute d;
end $$;
-- a layer is found by its text: its name differs between a fresh database and the live one
create function pg_temp.layer(p_like text, p_text text) returns regprocedure language plpgsql as $$
declare v regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('app', 'public') and p.proname like p_like and position(p_text in p.prosrc) > 0;
  if coalesce(cardinality(v), 0) <> 1 then raise exception '7940: % functions like % hold %', coalesce(cardinality(v), 0), p_like, p_text; end if;
  return v[1];
end $$;

select pg_temp.patch_fn(pg_temp.layer('record_insurer_payment%', 'values (i.booking_id, b.renter_id'),
  'status, processed_at, created_by)', 'status, processed_at, created_by, insurer_invoice_id)', $q$'succeeded', p_paid_at, p_by)$q$, $q$'succeeded', p_paid_at, p_by, i.id)$q$);
-- what the renter paid, what they paid too much and the payment plan: the insurer's money is known by its invoice too, not only by its method.
-- What the renter owes is never less than nothing, and the insurer's money above its share pays it first
select pg_temp.patch_fn(pg_temp.layer('booking_rental_paid_cents%', 'what the renter paid toward the booking itself'),
  $q$p.method = 'insurer' or p.purpose in$q$, $q$p.method = 'insurer' or p.insurer_invoice_id is not null or p.purpose in$q$,
  '  select app.booking_paid_cents(p_booking)', '  select app.booking_paid_cents(p_booking) + app.insurer_paid_extra(p_booking)');
select pg_temp.patch_fn('app.rental_paid_over(uuid)',
  '- coalesce(b.renter_due_at_booking_cents, b.total_due_at_booking_cents, 0)', '- greatest(app.insurer_paid_extra(b.id), coalesce(b.renter_due_at_booking_cents, b.total_due_at_booking_cents, 0))',
  $q$p.purpose <> 'deposit' and f.status$q$, $q$p.purpose <> 'deposit' and p.insurer_invoice_id is null and f.status$q$,
  $q$'other') and f.status$q$, $q$'other') and p.insurer_invoice_id is null and f.status$q$);
select pg_temp.patch_fn(pg_temp.layer('booking_pay_schedule%', 'v_ins_paid :='),
  $q$p.kind = 'charge' and p.method = 'insurer')$q$, $q$p.kind = 'charge' and (p.method = 'insurer' or p.insurer_invoice_id is not null))$q$);
-- a cancelled booking gives back what the renter paid, never the insurer's money
select pg_temp.patch_fn(pg_temp.layer('preview_cancellation%', 'v_paid := greatest(app.booking_paid_cents(p_booking)'),
  'greatest(app.booking_paid_cents(p_booking)', 'greatest(app.booking_paid_cents(p_booking) - app.insurer_paid_cents(p_booking)');
-- a pay link and the automatic payment of a period do not ask the renter for what the insurer's extra money already paid
select pg_temp.patch_fn(pg_temp.layer('booking_amount_owed%', 'b.total_due_at_booking_cents) from b), 0)'),
  'b.total_due_at_booking_cents) from b), 0)', 'b.total_due_at_booking_cents) from b), 0) - app.insurer_paid_extra(p_booking)');
select pg_temp.patch_fn(pg_temp.layer('booking_part_open%', $q$v_bal := app.card_part_paid(p_booking, 'balance');$q$),
  $q$v_bal := app.card_part_paid(p_booking, 'balance');$q$, $q$v_bal := app.card_part_paid(p_booking, 'balance') + app.insurer_paid_extra(p_booking);$q$);
