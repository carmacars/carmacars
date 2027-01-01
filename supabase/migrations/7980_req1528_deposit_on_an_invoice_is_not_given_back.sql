-- REQ-1528 (Jan 1 2027, found on the first real draft). Money an invoice takes off the deposit could still go back to the renter: by a
-- refund of the deposit's own payment (checked only for tolls and tickets, and never after the invoice was sent), or by an Admin's release
-- past the blockers. Both are refused now, and the other way round an invoice no longer counts deposit money that a refund gave back.
-- The booking's Money tab said a part was "over, to return" while the invoice used it: only what is really free is said to be over.
-- Tests: supabase/tests/99_r49fin_finance.sql (REQ-1528)

create function pg_temp.patch_fn(p_fn regprocedure, variadic p text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); n integer; i integer;
begin
  for i in 1 .. cardinality(p) / 2 loop
    n := (length(d) - length(replace(d, p[2 * i - 1], ''))) / length(p[2 * i - 1]);
    if n <> 1 then raise exception '7980: % is there % times in %', p[2 * i - 1], n, p_fn; end if;
    d := replace(d, p[2 * i - 1], p[2 * i]);
  end loop;
  execute d;
end $$;

-- refunds made against the deposit's own payment (also the one taken on an earlier rental it came from): they never change the deposit itself
create function app.deposit_refunds_cents(p_booking uuid, p_except uuid default null) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  with recursive c as (
    select d.booking_id, d.carried_from_deposit_id from deposits d where d.booking_id = p_booking
    union
    select o.booking_id, o.carried_from_deposit_id from c join deposits o on o.id = c.carried_from_deposit_id)
  select coalesce(sum(r.amount_cents), 0)::bigint from c join payments p on p.booking_id = c.booking_id and p.purpose = 'deposit'
    join refunds r on r.payment_id = p.id
   where r.status in ('approved', 'processing', 'paid') and r.id is distinct from p_except $$;

-- what draft invoices plan to take
create function app.deposit_drafts_cents(p_booking uuid, p_except uuid default null) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(i.deposit_cents), 0)::bigint from partner_invoices i where i.booking_id = p_booking and i.status = 'draft' and i.id is distinct from p_except $$;

-- what sent invoices took and still have
create function app.deposit_on_invoices_cents(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(x.amount_cents), 0)::bigint from partner_invoices i join partner_invoice_payments x on x.invoice_id = i.id and x.method = 'deposit' and x.voided_at is null
   where i.booking_id = p_booking $$;

revoke all on function app.deposit_refunds_cents(uuid, uuid), app.deposit_drafts_cents(uuid, uuid), app.deposit_on_invoices_cents(uuid) from public, anon, authenticated;
grant execute on function app.deposit_refunds_cents(uuid, uuid), app.deposit_drafts_cents(uuid, uuid), app.deposit_on_invoices_cents(uuid) to service_role;

select pg_temp.patch_fn('app.invoice_deposit_state(uuid,uuid)'::regprocedure,
  '    v_left := greatest(v_left, 0);', '    v_left := greatest(v_left - app.deposit_refunds_cents(p_booking), 0);   -- 7980',
  $o$    select coalesce(sum(x.deposit_cents), 0) into v_drafts from partner_invoices x
     where x.booking_id = p_booking and x.status = 'draft' and x.id is distinct from p_invoice;$o$,
  '    v_drafts := app.deposit_drafts_cents(p_booking, p_invoice);');

-- a refund of the deposit's payment: never the part an invoice takes. Only when it is decided: one already on its way is recorded as it is
select pg_temp.patch_fn('app.deposit_refund_waits()'::regprocedure,
  'declare v text;', $n$declare v text; v_on record; v_free bigint;$n$,
  '  with recursive c as (', $n$  if tg_op = 'INSERT' or old.status not in ('approved', 'processing') then   -- 7980
    for v_on in with recursive c as (
               select d.id, d.booking_id from deposits d where d.booking_id = new.booking_id
               union select n.id, n.booking_id from c join deposits n on n.carried_from_deposit_id = c.id)
             select c.booking_id, b.booking_number from c join bookings b on b.id = c.booking_id
              where app.deposit_drafts_cents(c.booking_id) + app.deposit_on_invoices_cents(c.booking_id) > 0 loop
      perform 1 from bookings b where b.id = v_on.booking_id for update;   -- the same order as invoice_deposit_take
      perform 1 from deposits d where d.booking_id = v_on.booking_id for update;
      v_free := greatest(app.deposit_held_cents(v_on.booking_id) - app.deposit_drafts_cents(v_on.booking_id) - app.deposit_refunds_cents(v_on.booking_id, new.id), 0);
      if new.amount_cents > v_free then
        raise exception 'An invoice takes the deposit of %: % of it can go back. Void the draft, or the deposit line on the sent invoice, first', v_on.booking_number, app.fmt_money(v_free) using errcode = '23514';
      end if;
    end loop;
  end if;
  with recursive c as ($n$);

-- an Admin may release past tolls and tickets with a reason, never past a draft invoice: the draft is voided first
select pg_temp.patch_fn('app.settle_deposit(uuid,uuid,jsonb,timestamp with time zone)'::regprocedure,
  '  if not v_apply_only and d.id is not null and v_release > 0 then', $n$  if not v_apply_only and v_release > 0 and app.deposit_drafts_cents(p_booking) + app.deposit_on_invoices_cents(p_booking) > 0
     and v_release > v_remaining - app.deposit_drafts_cents(p_booking) - app.deposit_refunds_cents(p_booking) then   -- 7980
    raise exception 'Only % of this deposit is free: a draft invoice takes % and % was refunded. Send the invoice or void the draft first, or hold back the rest',
      app.fmt_money(greatest(v_remaining - app.deposit_drafts_cents(p_booking) - app.deposit_refunds_cents(p_booking), 0)), app.fmt_money(app.deposit_drafts_cents(p_booking)),
      app.fmt_money(app.deposit_refunds_cents(p_booking)) using errcode = '23514';
  end if;
  if not v_apply_only and d.id is not null and v_release > 0 then$n$);

-- over: more than the booking asks, and still free to give back
select pg_temp.patch_fn('app.deposit_state(uuid)'::regprocedure,
  'greatest(v_taken - v_req, 0) else 0 end);', $n$greatest(least(v_taken - v_req,
      app.deposit_held_cents(b.id) - app.deposit_drafts_cents(b.id)) - app.deposit_refunds_cents(b.id), 0) else 0 end);   -- 7980$n$);

-- staff see on the Money tab what invoices take. Not in deposit_state: the renter's pay page reads that, and nobody is told of a draft
select pg_temp.patch_fn('app.booking_money(uuid,jsonb)'::regprocedure,
  $o$jsonb_build_object('renter_has_email'$o$, $n$jsonb_build_object('deposit_on_draft_cents', app.deposit_drafts_cents((v ->> 'booking_id')::uuid),   -- 7980
    'deposit_on_invoice_cents', app.deposit_on_invoices_cents((v ->> 'booking_id')::uuid), 'renter_has_email'$n$);
