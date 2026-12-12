-- 6395 (REQ-996, owner Dec 11 2026: "Make sure all payments are recorded accurately"; he approved removing the duplicate the
-- same day): CC-10139 shows the $115.83 refund of Nov 14 twice. The site refunded the first card payment (its refunds row and
-- refund payment), and Stripe's refund webhook arrived before the site marked the refund as processing, so
-- server_stripe_refund_event recorded the same refund again as "refunded in Stripe, not from the site" (source
-- stripe_dashboard) and raised the Finance task stripe_refund_outside. This removes that second refund payment (its processor
-- row and part allocations go with it; the delete is in the audit log through audit_payments) and closes the task.
-- Runs once and again without change; does nothing on a database without that booking or when the rows are not exactly as
-- described (it raises a notice instead). Stripe is closed (REQ-689), so no new refund can race this way.
set local check_function_bodies = off;

do $$
declare
  b bookings;
  rf refunds;
  v_dup uuid;
  v_n integer;
begin
  select * into b from bookings where booking_number = 'CC-10139';
  if b.id is null then return; end if;
  select * into rf from refunds where booking_id = b.id and amount_cents = 11583 and status = 'paid' and refund_payment_id is not null order by created_at limit 1;
  if rf.id is null then raise notice '6395: CC-10139 has no paid $115.83 site refund; left as it is'; return; end if;
  select count(*), min(p.id::text)::uuid into v_n, v_dup
    from payments p join payment_processor_details d on d.payment_id = p.id
   where p.booking_id = b.id and p.kind = 'refund' and p.amount_cents = 11583 and p.status = 'succeeded'
     and p.id <> rf.refund_payment_id and d.raw ->> 'source' = 'stripe_dashboard';
  if v_n = 0 then return; end if;   -- already removed
  if v_n > 1 then raise notice '6395: CC-10139 has % Stripe-side $115.83 refunds; left as it is', v_n; return; end if;
  if exists (select 1 from refunds x where x.payment_id = v_dup or x.refund_payment_id = v_dup)
     or exists (select 1 from booking_line_items x where x.payment_id = v_dup)
     or exists (select 1 from deposit_events x where x.payment_id = v_dup)
     or exists (select 1 from manual_payments x where x.payment_id = v_dup or x.settles_payment_id = v_dup)
     or exists (select 1 from payout_reconciliation_items x where x.payment_id = v_dup)
     or exists (select 1 from payments x where x.parent_payment_id = v_dup) then
    raise notice '6395: the duplicate refund % is referenced elsewhere; left as it is', v_dup;
    return;
  end if;
  begin
  update tasks set status = 'done', completed_at = now(),
         completion_note = 'Not a second refund: the same Stripe refund as the site refund of $115.83, recorded twice. The duplicate row was removed (6395).'
   where task_type = 'stripe_refund_outside' and related_table = 'payments' and related_id = v_dup and status in ('open', 'in_progress', 'waiting');
  delete from payments where id = v_dup;
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
    'The $115.83 refund of Nov 14 was recorded twice (the site refund and the same refund from Stripe); the duplicate was removed (owner approved Dec 11, 2026)',
    null, 'system', jsonb_build_object('removed_payment_id', v_dup, 'kept_payment_id', rf.refund_payment_id, 'migration', 6395));
  exception when foreign_key_violation then
    raise notice '6395: the duplicate refund % is referenced elsewhere (%); left as it is', v_dup, sqlerrm;
  end;
end $$;
