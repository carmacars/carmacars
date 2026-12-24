-- 7463 (REQ-1313, Dec 24): what a renter is told about an offer.
--   1. Another renter took the car: the email "offer withdrawn" quoted the staff note of the event, with the other renter's booking
--      number in it. It now always says the plain sentence that was already there for an event without a note.
--   2. The renter's own booking read carried the same staff note (response_note of each offer). No screen shows it: it is left out.
--   3. An offer whose pickup is more than 2 hours past sent "your offer ends in 5 hours, approve and pay". It is not sent: staff already
--      have the To do "the pickup time passed while the offer is still open" (the same 2 hours, app.expire_offers) to move the dates.
--   4. The renter's to-do list said "Pay for the booking: needed" with a Pay button when nothing was due (the insurer pays), and after
--      the renter had sent the e-Transfer and uploaded the screenshot. Now: done, and under review with the reason.
-- Nothing is sent and no row is changed here.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7463: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.ntf_payload_base(text,app_events,jsonb)'::regprocedure,
$o$x := jsonb_build_object('withdraw_reason', coalesce(nullif(p ->> 'note', ''),
           case when p ->> 'kind' = 'pushed_back' then 'Another renter confirmed this car for overlapping dates before your offer was approved.'
                else 'We had to take this offer back.' end));$o$,
$n$x := jsonb_build_object('withdraw_reason',
           case when p ->> 'kind' = 'pushed_back' then 'Another renter confirmed this car for overlapping dates before your offer was approved.'   -- never the note: it names the other booking
                else coalesce(nullif(p ->> 'note', ''), 'We had to take this offer back.') end);$n$);

select pg_temp.patch_fn('app.my_booking_0028(text)'::regprocedure, $o$ 'response_note', o.response_note,$o$, '');

select pg_temp.patch_fn('app.notify_reminders_pre0970(timestamptz)'::regprocedure,
$o$where b.status = 'offered' and o.expires_at > p_now loop$o$,
$n$where b.status = 'offered' and o.expires_at > p_now and b.pickup_at > p_now - interval '2 hours' loop$n$);

select pg_temp.patch_fn('app.renter_still_needed_pre2920(uuid)'::regprocedure,
$o$app.sn_item('payment', 'Pay for the booking', case when sp ->> 'step' = 'pay' or not v_paid then 'missing' else 'done' end, null, 'Pay', 'checkout');$o$,
$n$app.sn_item('payment', 'Pay for the booking',
      case when b.status::text = 'pending_payment' and coalesce((sp ->> 'due_cents')::bigint, 0) <= 0 then 'done'
           when sp ->> 'step' = 'pay' and exists (select 1 from etransfer_reports er where er.booking_id = b.id and er.status = 'open' and er.covers <> 'deposit') then 'review'
           when sp ->> 'step' = 'pay' or not v_paid then 'missing' else 'done' end,
      case when sp ->> 'step' = 'pay' and exists (select 1 from etransfer_reports er where er.booking_id = b.id and er.status = 'open' and er.covers <> 'deposit')
           then 'We have your e-Transfer screenshot and are checking the bank' end, 'Pay', 'checkout');$n$);
