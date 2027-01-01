-- REQ-1547 (Jan 1 2027). A refund of the deposit's own payment never changed the deposit: it still said "held", so a later release could pay
-- the same money a second time, and a deposit already released could be refunded again. A decided refund is now written on the deposit as
-- given back at once (every screen and job reads that one figure), put back when the refund is declined or fails, and refused when the
-- money is not there any more. The same for a refund made in the card processor's own dashboard.
-- Money in beside the deposit (the renter paid it twice) is not the deposit: its refund leaves the deposit as it is.
-- Tests: supabase/tests/99_r49fin_finance.sql (REQ-1547)

create function pg_temp.patch_fn(p_fn regprocedure, variadic p text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); n integer; i integer;
begin
  for i in 1 .. cardinality(p) / 2 loop
    n := (length(d) - length(replace(d, p[2 * i - 1], ''))) / length(p[2 * i - 1]);
    if n <> 1 then raise exception '7983: % is there % times in %', p[2 * i - 1], n, p_fn; end if;
    d := replace(d, p[2 * i - 1], p[2 * i]);
  end loop;
  execute d;
end $$;

alter table refunds add column deposit_id uuid references deposits(id), add column deposit_taken_cents bigint not null default 0 check (deposit_taken_cents >= 0);
create index refunds_deposit_id_fk on refunds (deposit_id);
comment on column refunds.deposit_id is 'The deposit this refund is written on (7983); empty while it is not decided, declined or failed';

-- every deposit of one chain: the rental it was taken on, and the rentals it was carried to
create function app.deposit_chain(p_booking uuid) returns setof deposits
language sql stable security definer set search_path = public, app, pg_temp as $$
  with recursive c as (
    select d.id, d.carried_from_deposit_id from deposits d where d.booking_id = p_booking
    union
    select o.id, o.carried_from_deposit_id from c join deposits o on o.id = c.carried_from_deposit_id or o.carried_from_deposit_id = c.id)
  select d.* from c join deposits d on d.id = c.id $$;

-- deposit money in, less what went back, less what the deposit accounts for: a deposit paid twice leaves the second one here
create function app.deposit_surplus_cents(p_booking uuid, p_except uuid default null) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  with c as (select * from app.deposit_chain(p_booking)),
  pin as (select p.id, p.amount_cents from payments p where p.booking_id in (select booking_id from c) and p.purpose = 'deposit' and p.kind in ('charge', 'capture') and p.status = 'succeeded')
  select greatest(coalesce((select sum(amount_cents) from pin), 0)
    - coalesce((select sum(x.amount_cents) from payments x where x.parent_payment_id in (select id from pin) and x.kind = 'refund' and x.status in ('pending', 'succeeded')
                  and x.id is distinct from (select e.refund_payment_id from refunds e where e.id = p_except)), 0)
    - coalesce((select sum(r.amount_cents) from refunds r where r.payment_id in (select id from pin) and r.status in ('approved', 'processing', 'paid')
                  and r.id is distinct from p_except
                  and not exists (select 1 from payments y where y.id = r.refund_payment_id and y.parent_payment_id = r.payment_id and y.status in ('pending', 'succeeded'))), 0)   -- sent: counted above
    - coalesce((select sum(case when c.status = 'carried_forward' then c.applied_cents when c.status in ('pending', 'failed') then 0 else c.amount_cents - c.released_cents end) from c), 0), 0)::bigint $$;

-- one refund of a deposit payment, written on the deposit. p_strict: refused when the deposit does not hold that much; else what is left
create function app.deposit_refund_take(p_payment uuid, p_amount bigint, p_by uuid, p_strict boolean, p_refund uuid default null, out deposit uuid, out taken bigint)
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare pay payments; d deposits; b bookings; v_need bigint; v_free bigint;
begin
  taken := 0;
  select * into pay from payments where id = p_payment;
  select x.* into d from app.deposit_chain(pay.booking_id) x where x.status not in ('pending', 'failed', 'carried_forward') limit 1;
  if d.id is null then return; end if;   -- nothing is held here
  select * into b from bookings where id = d.booking_id for update;   -- the same order as settle_deposit
  select * into d from deposits where id = d.id for update;
  deposit := d.id;
  v_need := greatest(p_amount - app.deposit_surplus_cents(pay.booking_id, p_refund), 0);
  v_free := d.amount_cents - d.applied_cents - d.released_cents - d.held_back_cents;
  if v_need > v_free and p_strict then
    raise exception 'Only % of the deposit of % can go back: % was given back already, % paid charges and % is held back',
      app.fmt_money(v_free + p_amount - v_need), b.booking_number, app.fmt_money(d.released_cents), app.fmt_money(d.applied_cents), app.fmt_money(d.held_back_cents) using errcode = '23514';
  end if;
  taken := least(v_need, v_free);
  if taken = 0 then return; end if;
  perform set_config('app.deposit_expiry', d.id::text, true);   -- the refund has its own approval
  update deposits set released_cents = released_cents + taken, release_approved_by = coalesce(p_by, release_approved_by), released_at = now(),
         status = case when applied_cents + released_cents + taken = amount_cents then 'settled' else status end where id = d.id;
  perform set_config('app.deposit_expiry', '', true);
  insert into deposit_events (deposit_id, kind, amount_cents, payment_id, note, created_by) values (d.id, 'released', taken, pay.id, 'Given back by a refund of its payment', p_by);
  update booking_statements set deposit_returned_cents = d.released_cents + taken where booking_id = d.booking_id and kind = 'check_in';   -- d: as it was before
  -- all of it is gone and nothing is owed: there is nothing left to settle, so the booking closes as it does after a release
  if b.status = 'returned' and d.applied_cents + d.released_cents + taken = d.amount_cents
     and exists (select 1 from booking_statements s where s.booking_id = b.id and s.kind = 'check_in') and app.booking_statement_due(b.id) = 0 then
    update bookings set status = 'closed' where id = b.id;
  end if;
end $$;

-- a refund written on a deposit that did not go out after all: that part is held again
create function app.deposit_refund_untake(p_deposit uuid, p_cents bigint, p_payment uuid, p_note text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if coalesce(p_cents, 0) <= 0 then return; end if;
  update deposits set released_cents = greatest(released_cents - p_cents, 0), status = case when status = 'settled' then 'captured' else status end,
         released_at = case when released_cents > p_cents then released_at end where id = p_deposit;
  insert into deposit_events (deposit_id, kind, amount_cents, payment_id, note) values (p_deposit, 'failed', p_cents, p_payment, p_note);
  update booking_statements s set deposit_returned_cents = d.released_cents
    from deposits d where d.id = p_deposit and s.booking_id = d.booking_id and s.kind = 'check_in';
end $$;

create function app.deposit_refund_recorded() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare pay payments; r record;
begin
  if new.status in ('approved', 'processing', 'paid') then
    if new.deposit_id is not null then return new; end if;
    select * into pay from payments where id = new.payment_id;
    if pay.purpose is distinct from 'deposit' then return new; end if;
    if new.status <> 'paid' and (pay.kind not in ('charge', 'capture') or pay.status <> 'succeeded') then
      raise exception 'This deposit is a hold on the card, not money we took: release it on the booking''s Money tab' using errcode = '23514';
    end if;
    select * into r from app.deposit_refund_take(pay.id, new.amount_cents, new.approved_by, new.status <> 'paid', new.id);
    new.deposit_id := r.deposit; new.deposit_taken_cents := r.taken;
  elsif new.deposit_id is not null then   -- declined or failed: it is held again
    perform app.deposit_refund_untake(new.deposit_id, new.deposit_taken_cents, new.payment_id, 'The refund was not sent: still held');
    new.deposit_id := null; new.deposit_taken_cents := 0;
  end if;
  return new;
end $$;

revoke all on function app.deposit_chain(uuid), app.deposit_surplus_cents(uuid, uuid), app.deposit_refund_take(uuid, bigint, uuid, boolean, uuid), app.deposit_refund_untake(uuid, bigint, uuid, text), app.deposit_refund_recorded() from public, anon, authenticated;
grant execute on function app.deposit_chain(uuid), app.deposit_surplus_cents(uuid, uuid), app.deposit_refund_take(uuid, bigint, uuid, boolean, uuid), app.deposit_refund_untake(uuid, bigint, uuid, text), app.deposit_refund_recorded() to service_role;

-- 7980 took these refunds off by itself: only one that is not written on the deposit counts there now
create or replace function app.deposit_refunds_cents(p_booking uuid, p_except uuid default null) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  with recursive c as (
    select d.booking_id, d.carried_from_deposit_id from deposits d where d.booking_id = p_booking
    union
    select o.booking_id, o.carried_from_deposit_id from c join deposits o on o.id = c.carried_from_deposit_id)
  select coalesce(sum(r.amount_cents), 0)::bigint from c join payments p on p.booking_id = c.booking_id and p.purpose = 'deposit'
    join refunds r on r.payment_id = p.id
   where r.status in ('approved', 'processing', 'paid') and r.deposit_id is null and r.id is distinct from p_except $$;
select pg_temp.patch_fn('app.deposit_refund_waits()'::regprocedure,
  'if new.amount_cents > v_free then', 'if new.amount_cents - app.deposit_surplus_cents(new.booking_id, new.id) > v_free then   -- 7983: paid twice');

-- refunds decided before this migration and not written on the deposit yet
update refunds r set (deposit_id, deposit_taken_cents) = (select t.deposit, t.taken from app.deposit_refund_take(r.payment_id, r.amount_cents, r.approved_by, false, r.id) t)
 where r.status in ('approved', 'processing', 'paid') and exists (select 1 from payments p where p.id = r.payment_id and p.purpose = 'deposit' and p.kind in ('charge', 'capture') and p.status = 'succeeded');

-- last of the before triggers (by name): the approval and the toll and invoice checks come first
create trigger refunds_z_deposit_recorded before insert or update of status on refunds for each row execute function app.deposit_refund_recorded();

-- a refund made in the processor's dashboard: the money is gone, so it is written down, never refused. What was written is kept with the refund,
-- and put back on that same deposit if it fails after all
select pg_temp.patch_fn('public.server_airwallex_refund_event(jsonb)'::regprocedure,
  '  v_new uuid;', E'  v_new uuid;\n  v_dep jsonb := \'{}\';',
  $o$      update payments set status = 'succeeded', processed_at = coalesce(processed_at, now()) where id = rp.id;$o$,
  $n$      if rp.status = 'failed' then   -- 7983: it went out after all
        update payment_processor_details pd set raw = pd.raw || (select to_jsonb(t) from app.deposit_refund_take(rp.parent_payment_id, rp.amount_cents, null, false) t) where pd.payment_id = rp.id and pd.raw ? 'taken';
      end if;
      update payments set status = 'succeeded', processed_at = coalesce(processed_at, now()) where id = rp.id;$n$,
  $o$      update payments set status = 'failed' where id = rp.id;$o$,
  $n$      update payments set status = 'failed' where id = rp.id;
      perform app.deposit_refund_untake((pd.raw ->> 'deposit')::uuid, (pd.raw ->> 'taken')::bigint, rp.parent_payment_id, 'The refund made in Airwallex failed: still held')   -- 7983
         from payment_processor_details pd where pd.payment_id = rp.id and pd.raw ? 'taken';$n$,
  $o$  if v_status = 'failed' then return jsonb_build_object('refund', v_ref, 'ignored', v_status); end if;$o$,
  $n$  if v_status = 'failed' then return jsonb_build_object('refund', v_ref, 'ignored', v_status); end if;
  if pay.purpose = 'deposit' then select to_jsonb(t) into v_dep from app.deposit_refund_take(pay.id, coalesce(v_amount, pay.amount_cents), null, false) t; end if;   -- 7983$n$,
  $o$jsonb_build_object('source', 'airwallex_dashboard', 'status', v_status)$o$, $n$jsonb_build_object('source', 'airwallex_dashboard', 'status', v_status) || v_dep$n$);

-- "over, to return": what was given back is not over any more
select pg_temp.patch_fn('app.deposit_state(uuid)'::regprocedure, 'greatest(least(v_taken - v_req,', 'greatest(least(v_taken - d.released_cents - v_req,');

-- voiding the deposit's payment: its refund goes with it, off the deposit too
select pg_temp.patch_fn('app.payment_void_website(uuid,bookings,uuid,text)'::regprocedure,
  '  if d.id is not null and (d.released_cents > 0', $n$  if d.id is not null then   -- 7983
    perform app.deposit_refund_untake(d.id, r.deposit_taken_cents, x.id, 'Its payment was voided') from refunds r where r.payment_id = x.id and r.deposit_id = d.id;
    update refunds set deposit_id = null, deposit_taken_cents = 0 where payment_id = x.id and deposit_id = d.id;
    select * into d from deposits where id = d.id;
  end if;
  if d.id is not null and (d.released_cents > 0$n$);
-- and one recorded by hand is not voided once a part of it went back
select pg_temp.patch_fn('app.void_manual_payment(uuid,uuid,text)'::regprocedure,
  '  r := app.void_manual_payment_pre3051', $n$  if m.covers = 'deposit' and m.voided_at is null and exists (select 1 from deposits x where x.booking_id = m.booking_id and x.method = 'offline' and x.released_cents > 0 and x.status in ('captured', 'settled')) then   -- 7983
    raise exception 'A part of this deposit was given back already: it cannot be voided' using errcode = '23514';
  end if;
  r := app.void_manual_payment_pre3051$n$);

-- the same mix-up in the rental's own sums: the deposit never counted as rent paid, yet its refund was taken off it, so the renter seemed to
-- owe rent again and the owner's share fell
select pg_temp.patch_fn('app.booking_paid_cents(uuid)'::regprocedure,
  $o$from refunds f where f.booking_id = p_booking and f.status = 'paid'$o$,
  $n$from refunds f where f.booking_id = p_booking and f.status = 'paid' and not exists (select 1 from payments y where y.id = f.payment_id and y.purpose = 'deposit')$n$);
select pg_temp.patch_fn('app.booking_split_parts(uuid)'::regprocedure,
  $o$from refunds r where r.booking_id = p_booking and r.status in ('approved', 'processing', 'paid');$o$,
  $n$from refunds r where r.booking_id = p_booking and r.status in ('approved', 'processing', 'paid')
     and not exists (select 1 from payments y where y.id = r.payment_id and y.purpose = 'deposit');   -- 7983$n$);
