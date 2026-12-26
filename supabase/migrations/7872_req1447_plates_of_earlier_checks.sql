-- REQ-1447: the 407 checks made before 7871 get their plates here, in their own file, so the lock of 7871 is over first.
-- the checks before this: only a plate with a trip on file is known to be on the account
update public.toll_account_checks c set
  checked_from = (select max(o.checked_through) + 1 from toll_account_checks o where o.voided_at is null and o.checked_through < c.checked_through),
  plates = coalesce((select array_agg(distinct app.norm_plate(t.plate)) from toll_tickets t
     where t.kind = 'toll_invoice' and t.authority like '%407%' and app.norm_plate(t.plate) is not null and app.local_date(t.occurred_at) <= c.checked_through + 1), '{}')
 where c.plates = '{}';
