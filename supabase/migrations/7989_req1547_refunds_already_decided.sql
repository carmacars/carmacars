-- REQ-1547 (Jan 1 2027), after 7983: in its own file, so pages that read refunds do not wait for it.
-- refunds decided before this migration and not written on the deposit yet
update refunds r set (deposit_id, deposit_taken_cents) = (select t.deposit, t.taken from app.deposit_refund_take(r.payment_id, r.amount_cents, r.approved_by, false, r.id) t)
 where r.deposit_id is null and r.status in ('approved', 'processing', 'paid') and exists (select 1 from payments p where p.id = r.payment_id and p.purpose = 'deposit' and p.kind in ('charge', 'capture') and p.status = 'succeeded');
