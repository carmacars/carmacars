-- 6682 (REQ-1008, Dec 11): a commission on an insurance replacement is earned once the insurer has paid it.
-- Found while paying [person 68]'s sourcer commissions on Boshi's CAA rentals (REQ-627): CAA paid INS-5007 (CC-10661) in full and
-- the commission stayed "accruing". app.booking_paid_in_full counts only payments from the renter, and an insurer payment is
-- recorded on insurer_invoices, so an insurer-billed booking never counted as paid: no partner earning, sourcer or staff
-- commission on an insurer rental could ever be earned.
--   1. app.insurer_paid_in_full: a booking billed to an insurer whose live invoice is paid.
--   2. Where a commission or partner earning asks booking_paid_in_full, an insurer-billed booking also counts when its insurer
--      paid (commission_sync, referral_partner_sync; patched in place, same signatures).
--   3. An insurer invoice becoming paid (or no longer paid) runs both syncs for its booking; every paid one is synced now.
--   4. An Admin's word can make a sourcer commission earned before the payment is recorded (staff_commissions.earned_override_*):
--      the sync then keeps it earned. Used once here for [person 68]'s four CAA commissions (Abbas, Dec 11 23:29Z "CAA has paid us for
--      all 4", 23:32Z "All payments are in"): three CAA invoices are drafts that may not be emailed, so the payments are recorded
--      later without a notice. They wait for the Admin's approval on Staff commissions, then join the November payroll.
set local check_function_bodies = off;

create function pg_temp.patch_all(p_old text, p_new text) returns integer
language plpgsql as $$
declare
  f regprocedure;
  n integer := 0;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'app' and p.prokind = 'f' and position(p_old in p.prosrc) > 0 loop
    execute replace(pg_get_functiondef(f), p_old, p_new);
    n := n + 1;
  end loop;
  if n = 0 and not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'app' and position(p_new in p.prosrc) > 0) then
    raise exception '6682: the text to change was not found: %', left(p_old, 160);
  end if;
  return n;
end $$;

create or replace function app.insurer_paid_in_full(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select b.bill_to = 'insurer' and (app.insurer_live_invoice(b.id)).status = 'paid' from bookings b where b.id = p_booking), false)
$$;
revoke all on function app.insurer_paid_in_full(uuid) from public, anon, authenticated;
grant execute on function app.insurer_paid_in_full(uuid) to service_role;

select pg_temp.patch_all($o$b.status in ('returned', 'closed') and app.booking_paid_in_full(b.id)$o$,
                         $n$b.status in ('returned', 'closed') and (app.booking_paid_in_full(b.id) or app.insurer_paid_in_full(b.id))$n$);

create or replace function app.insurer_invoice_commissions() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (new.status = 'paid') is distinct from (old.status = 'paid') then
    perform app.commission_sync(new.booking_id);
    perform app.referral_partner_sync(new.booking_id);
  end if;
  return null;
end $$;
revoke all on function app.insurer_invoice_commissions() from public, anon, authenticated;
grant execute on function app.insurer_invoice_commissions() to service_role;
drop trigger if exists insurer_invoice_commissions on insurer_invoices;
create trigger insurer_invoice_commissions after update of status on insurer_invoices for each row execute function app.insurer_invoice_commissions();

-- the insurer rentals already paid (CC-10661 on Dec 11)
do $$
declare v uuid;
begin
  for v in select distinct i.booking_id from insurer_invoices i join bookings b on b.id = i.booking_id where i.status = 'paid' and b.bill_to = 'insurer' loop
    begin
      perform app.commission_sync(v);
      perform app.referral_partner_sync(v);
    exception when others then
      raise warning '6682: commissions of booking % not synced (%)', v, sqlerrm;
    end;
  end loop;
end $$;

-- ================================================================ 4. earned on an Admin's word
alter table staff_commissions
  add column if not exists earned_override_at timestamptz,
  add column if not exists earned_override_note text check (earned_override_note is null or length(earned_override_note) between 3 and 500);
comment on column staff_commissions.earned_override_at is 'REQ-1008 (6682): earned on an Admin''s word (the money is in but not recorded yet); the sync keeps it earned.';

select pg_temp.patch_all($o$when e.status = 'accruing' then 'accruing' else 'pending_approval' end;$o$,
                         $n$when e.status = 'accruing' and c.earned_override_at is null then 'accruing' else 'pending_approval' end;$n$);

update staff_commissions c
   set earned_override_at = now(), earned_override_note = 'Abbas, Dec 11 2026: "CAA has paid us for all 4." "All payments are in." (REQ-1008)',
       status = 'pending_approval', earned_at = coalesce(c.earned_at, now()), updated_at = now()
  from bookings b, referral_partners pr, insurers i
 where b.id = c.booking_id and pr.id = c.referral_partner_id and i.id = b.insurer_id and i.name = 'CAA' and b.bill_to = 'insurer'
   and b.booking_number in ('CC-10140', 'CC-10141', 'CC-10661', 'CC-10665')
   and c.kind = 'partner_sourced' and c.status = 'accruing';
