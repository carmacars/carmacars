-- 7747 (REQ-1293, after 7739): the renter's booking page, the signing summary, the rental walkthrough, the handover job, "Deposit still owed" (the car is out) and the
-- To do and alert staff get after 48 hours of it said the credit card amount on a booking with a debit card. All read the same
-- amount as the hold, the link and the emails now. No message is sent.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text, p_n integer default 1) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_n then raise exception '7747: "%" is not % time(s) in %', p_old, p_n, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.deposit_pending_state(uuid)'::regprocedure, $o$'amount_cents', x.amount_cents$o$,
  $n$'amount_cents', (select app.deposit_card_amount(k) from bookings k where k.id = x.booking_id)$n$);
select pg_temp.patch_fn('app.deposit_pending_sweep()'::regprocedure, 'app.fmt_money(x.amount_cents)',
  'app.fmt_money((select app.deposit_card_amount(k) from bookings k where k.id = x.booking_id))', 2);
-- the booking page: cash and e-Transfer keep their own amount, a card its own (an offer: the amount on the offer)
select pg_temp.patch_fn('public.server_renter_after_trip(uuid, uuid)'::regprocedure, $o$app.deposit_for_method(b, coalesce(b.deposit_pay_method, 'card'))$o$,
  $n$case when b.deposit_pay_method in ('cash', 'e_transfer') then app.deposit_for_method(b, b.deposit_pay_method)
        when coalesce(b.deposit_cents, 0) <= 0 or b.status::text in ('requested', 'offered', 'tentative') then b.deposit_cents else app.deposit_card_amount(b) end$n$);

-- the handover job: the deposit received or still owed (the job read is wrapped: patch the one layer that has the money)
do $$
declare v_fn regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v_fn from pg_proc p
   where p.pronamespace = 'app'::regnamespace and p.proname like 'field\_read%' and position($o$'deposit_cents', b.deposit_cents,$o$ in p.prosrc) > 0;
  if coalesce(cardinality(v_fn), 0) <> 1 then raise exception '7747: the deposit is in % layers of field_read, not 1', coalesce(cardinality(v_fn), 0); end if;
  perform pg_temp.patch_fn(v_fn[1], $o$'deposit_cents', b.deposit_cents,$o$,
    $n$'deposit_cents', (select app.deposit_amount_said(k) from bookings k where k.id = b.id),$n$);
end $$;

create function public.server_deposit_amount(p_booking uuid, p_hold boolean default false) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p_hold then app.deposit_card_amount(b) else app.deposit_amount_said(b) end from bookings b where b.id = p_booking
$$;
revoke all on function public.server_deposit_amount(uuid, boolean) from public, anon, authenticated;
grant execute on function public.server_deposit_amount(uuid, boolean) to service_role;
comment on function public.server_deposit_amount(uuid, boolean) is 'REQ-1293 (7747): the deposit to say on a renter''s page (app.deposit_amount_said); p_hold: the hold on the card on file, as the walkthrough says it.';
