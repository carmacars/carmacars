-- 7610 (REQ-1313, Dec 24): a signed booking on which the renter owes nothing (an insurer pays the whole rental) told the renter "we
--   confirm the booking shortly", and nobody was told to: only a booking set to be paid another way got a To do, at its approval.
--   Now the signature raises that same To do when none is open. An owner's own booking still confirms by itself (7442, 7444).
-- And the person can do it: "Confirm the booking" showed for a card booking only after a paid payment request, which a booking with
--   nothing due never has. app.nothing_due_ready is the one rule: waiting for payment, nothing due at booking, no payment request still
--   open, and signed. The confirmation itself (app.confirm_offline_booking) asks the same. A booking with money due is refused as before.
-- Nothing is raised or changed for the bookings already signed.
do $$
declare
  d text := pg_get_functiondef('app.confirm_free_booking(uuid)'::regprocedure);
  o text := $o$  if b.id is null or b.status <> 'pending_payment' or b.booking_type <> 'owner' or$o$;
begin
  if position(o in d) = 0 then raise exception '7610: the text to change was not found in app.confirm_free_booking'; end if;
  execute replace(d, o, $n$  if b.status = 'pending_payment' and b.booking_type <> 'owner' and coalesce(b.renter_due_at_booking_cents, 0) <= 0
     and app.sign_pay_state(b.id) ->> 'step' = 'pay'
     and not exists (select 1 from tasks t where t.booking_id = b.id and t.task_type = 'confirm_offline_booking' and t.status in ('open', 'in_progress', 'waiting')) then
    perform app.raise_task(p_type => 'confirm_offline_booking', p_title => format('Confirm %s: signed, nothing to pay', b.booking_number),
      p_detail => 'The renter signed and owes nothing (the insurer pays). The booking is not confirmed until you confirm it.',
      p_booking => b.id, p_due_at => now(), p_priority => 'high', p_dedupe => 'confirm_free_booking:' || b.id, p_queue => 'cs');
    return;
  end if;
$n$ || o);
end $$;

create function app.nothing_due_ready(p_booking uuid) returns boolean language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce((select b.status = 'pending_payment' and coalesce(b.renter_due_at_booking_cents, 0) <= 0
      and not exists (select 1 from payment_requests q where q.booking_id = b.id and q.status = 'open' and q.expires_at > now())
      and app.sign_pay_state(b.id) ->> 'step' = 'pay'
    from bookings b where b.id = p_booking), false)
$$;
revoke all on function app.nothing_due_ready(uuid) from public;
grant execute on function app.nothing_due_ready(uuid) to service_role;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7610: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.booking_money_pre0203(uuid,jsonb)'::regprocedure,
$o$(b.rental_pay_method <> 'card' or app.booking_part_open$o$,
$n$(b.rental_pay_method <> 'card' or app.nothing_due_ready(b.id) or app.booking_part_open$n$);
select pg_temp.patch_fn('app.confirm_offline_booking(uuid,uuid,boolean)'::regprocedure,
$o$  if v_problem is null and b.blocks_calendar and$o$,
$n$  if v_problem is null and b.rental_pay_method = 'card' and coalesce(b.renter_due_at_booking_cents, 0) <= 0 and not app.nothing_due_ready(b.id)
     and not exists (select 1 from payment_requests q where q.booking_id = b.id and q.status = 'paid' and q.kind = 'charge') then
    v_problem := 'Nothing is due, but the agreement is not signed yet or a payment request is still open';
  end if;
  if v_problem is null and b.blocks_calendar and$n$);
select pg_temp.patch_fn('app.confirm_offline_booking(uuid,uuid,boolean)'::regprocedure,
$o$    'Paid by ' || app.payment_method_label(b.rental_pay_method)$o$,
$n$    case when b.rental_pay_method = 'card' and coalesce(b.renter_due_at_booking_cents, 0) <= 0 then 'Nothing was due at booking' else 'Paid by ' || app.payment_method_label(b.rental_pay_method) end$n$);
