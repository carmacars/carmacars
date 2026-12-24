-- 7464 (REQ-1313, Dec 24): a signed booking on which the renter owes nothing (an insurer pays the whole rental) told the renter "we
--   confirm the booking shortly", and nobody was told to: only a booking set to be paid another way got a To do, at its approval.
--   Now the signature raises that same To do when none is open. An owner's own booking still confirms by itself (7442, 7444).
-- Nothing is raised or changed for the bookings already signed.
do $$
declare
  d text := pg_get_functiondef('app.confirm_free_booking(uuid)'::regprocedure);
  o text := $o$  if b.id is null or b.status <> 'pending_payment' or b.booking_type <> 'owner' or$o$;
begin
  if position(o in d) = 0 then raise exception '7464: the text to change was not found in app.confirm_free_booking'; end if;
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
