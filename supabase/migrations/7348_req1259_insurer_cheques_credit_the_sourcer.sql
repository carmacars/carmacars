-- 7348 (REQ-1259, owner Dec 21): "It's 10% of the subtotal of every cheque that [person 75] has brought us", "make sure all 4 [person 75]
-- cheques are tied to [person 68] and all future [person 75] cheques are tied to [person 68] too", "Don't make me press buttons unnecessarily".
-- For the partner a staff member sourced (referral_partners.sourced_by, sourced_by_bps):
--   1. the sourcer's share of an insurer-billed rental is taken on the insurer invoice's subtotal (before HST), not on the
--      commission base (which leaves out some fees); a renter-billed rental keeps the commission base;
--   2. once the insurer's cheque is recorded in full, the share approves itself;
--   3. a new rental billed to the insurer a partner is tied to is credited to that partner by itself, whichever screen or
--      agent makes it (REQ-552/627 did this only in one form). An Admin can still take the partner off afterwards;
--   4. an edited invoice amount works the share out again (it was only worked out when the invoice became paid).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7348: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.sourced_base_cents(p_booking uuid, p_base bigint) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(0, coalesce((select (app.insurer_live_invoice(b.id)).amount_cents from bookings b where b.id = p_booking and b.bill_to = 'insurer'), p_base, 0))
$$;
revoke all on function app.sourced_base_cents(uuid, bigint) from public, anon, authenticated;
grant execute on function app.sourced_base_cents(uuid, bigint) to service_role;

select pg_temp.patch_fn('app.referral_sourced_sync_pre5674(uuid)'::regprocedure, 'greatest(e.base_cents, 0)', 'app.sourced_base_cents(p_booking, e.base_cents)');
select pg_temp.patch_fn('app.referral_sourced_sync(uuid)'::regprocedure, 'greatest(e.base_cents, 0) * c.rate_bps', 'app.sourced_base_cents(p_booking, e.base_cents) * c.rate_bps');
select pg_temp.patch_fn('app.referral_sourced_sync(uuid)'::regprocedure,
$o$  perform app.referral_sourced_sync_pre5674(p_booking);
$o$, $n$  perform app.referral_sourced_sync_pre5674(p_booking);
  -- 7348: the insurer's cheque is in, so there is nothing left to decide
  if app.system_admin() is not null and app.insurer_paid_in_full(p_booking) then
    for c in select * from staff_commissions x where x.booking_id = p_booking and x.kind = 'partner_sourced' and x.status = 'pending_approval' and x.amount_cents > 0 loop
      perform app.commission_approve(app.system_admin(), jsonb_build_object('ids', jsonb_build_array(c.id)));
    end loop;
  end if;
$n$);
select pg_temp.patch_fn('app.insurer_invoice_commissions()'::regprocedure,
  'if (new.status = ''paid'') is distinct from (old.status = ''paid'') then',
  'if (new.status = ''paid'') is distinct from (old.status = ''paid'') or new.amount_cents is distinct from old.amount_cents then');

-- the trigger may listen to the status column only: make it listen to the amount too
do $$
declare t record;
begin
  for t in select tgname from pg_trigger where tgrelid = 'insurer_invoices'::regclass and not tgisinternal and tgfoid = 'app.insurer_invoice_commissions()'::regprocedure loop
    execute format('drop trigger %I on insurer_invoices', t.tgname);
    execute format('create trigger %I after update of status, amount_cents on insurer_invoices for each row execute function app.insurer_invoice_commissions()', t.tgname);
  end loop;
end $$;

-- which insurer the sourced partner's cheques come from, when it was never written on the partner and its rentals name only one
update referral_partners p set insurer_id = x.insurer_id, updated_at = now()
  from (select b.referral_partner_id, (array_agg(distinct b.insurer_id))[1] as insurer_id from bookings b
         where b.bill_to = 'insurer' and b.insurer_id is not null and b.referral_partner_id is not null
         group by 1 having count(distinct b.insurer_id) = 1) x
 where p.id = x.referral_partner_id and p.sourced_by is not null and p.insurer_id is null
   and not exists (select 1 from referral_partners q where q.insurer_id = x.insurer_id);

create function app.bookings_insurer_partner() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.bill_to = 'insurer' and new.insurer_id is not null and new.referral_partner_id is null and new.referrer_type is null
     and (tg_op = 'INSERT' or new.insurer_id is distinct from old.insurer_id or new.bill_to is distinct from old.bill_to) then
    select p.id into new.referral_partner_id from referral_partners p
     where p.insurer_id = new.insurer_id and p.status = 'active' and p.sourced_by is not null order by p.created_at limit 1;
  end if;
  return new;
end $$;
revoke all on function app.bookings_insurer_partner() from public, anon, authenticated;
grant execute on function app.bookings_insurer_partner() to service_role;
-- the name sorts after bookings_guard_referral_partner, so the guard on who may change the partner sees only the caller's own change
create trigger bookings_z_insurer_partner before insert or update of insurer_id, bill_to on bookings for each row execute function app.bookings_insurer_partner();
-- the commission trigger (0164) listens to the partner column, which the caller of this update did not name
create trigger bookings_z_insurer_partner_sync after update of insurer_id, bill_to on bookings for each row
  when (new.referral_partner_id is distinct from old.referral_partner_id) execute function app.referral_partner_sync_trigger();
-- the insurer rental form: a partner chosen there still wins over the insurer's own
select pg_temp.patch_fn('app.insurer_rental_create_pre6464(uuid, jsonb)'::regprocedure,
  'b.referrer_type is null and b.referral_partner_id is null then', 'b.referrer_type is null and b.referral_partner_id is distinct from v_partner then');

-- once, now: the shares already on file, at the invoice subtotal
do $$
declare x record;
begin
  for x in select distinct c.booking_id from staff_commissions c join bookings b on b.id = c.booking_id
            where c.kind = 'partner_sourced' and c.status in ('accruing', 'pending_approval', 'approved') and b.bill_to = 'insurer' loop
    perform app.referral_sourced_sync(x.booking_id);
  end loop;
end $$;
