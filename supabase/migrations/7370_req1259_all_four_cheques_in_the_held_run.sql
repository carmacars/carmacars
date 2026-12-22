-- 7370 (REQ-1259, Abbas Dec 22: "All four now"): the two insurer cheques received on Dec 11 are paid with the held run too. Their
-- shares were approved but left off the line: a commission waits while the person's academy is not finished (5170), and the run
-- had taken only what was approved before. An Admin's decision puts these two on the line; the hold stays as it is for the rest.
-- The page's "paid later" list also said a held commission goes with the next payroll; it now says what it waits for.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7370: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.staff_due_later_rows()'::regprocedure, $o$case when c.status = 'approved' then 'Approved: paid with the next payroll'$o$,
  $n$case when c.status = 'approved' and app.academy_pay_hold(c.staff_id) is not null then 'Approved: held until they finish the academy'
                when c.status = 'approved' then 'Approved: paid with the next payroll'
                when c.status = 'pending_approval' and app.academy_pay_hold(c.staff_id) is not null then 'Earned: waits for an Admin to approve it, and for them to finish the academy'$n$);
select pg_temp.patch_fn('app.staff_due_later_rows()'::regprocedure, $o$case when c.status in ('approved', 'pending_approval') then day.next_pay end as pay_on$o$,
  $n$case when c.status in ('approved', 'pending_approval') and app.academy_pay_hold(c.staff_id) is null then day.next_pay end as pay_on$n$);

-- commissions an Admin decided to pay with an approved run that is still held: only approved ones on no other line, and never on a
-- line whose payout Airwallex already has. The line, its deductions and its payout are worked out again. Returns how many joined.
create function app.pay_line_add_commissions(p_line uuid, p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  l field_pay_lines;
  v_ids uuid[];
begin
  select x.* into l from field_pay_lines x join field_pay_runs r on r.id = x.run_id
   where x.id = p_line and x.status = 'pending' and r.status = 'approved' and r.payouts_held_at is not null for update of x;
  if l.id is null or exists (select 1 from payout_sources s join payouts q on q.id = s.payout_id where s.source = 'field_pay_line' and s.source_id = l.id
                                and s.released_at is null and (q.awx_request_id is not null or q.status not in ('draft', 'pending_approval', 'approved'))) then return 0; end if;
  select coalesce(array_agg(c.id), '{}') into v_ids from staff_commissions c
   where c.id = any (p_ids) and c.staff_id = l.staff_id and c.status = 'approved' and c.payout_id is null and not exists (select 1 from field_pay_lines o where c.id = any (o.commission_ids));
  if cardinality(v_ids) = 0 then return 0; end if;
  update field_pay_lines set commission_ids = commission_ids || v_ids where id = l.id;
  perform app.payroll_lines_refresh(true);
  return cardinality(v_ids);
end $$;
revoke all on function app.pay_line_add_commissions(uuid, uuid[]) from public, anon, authenticated;
grant execute on function app.pay_line_add_commissions(uuid, uuid[]) to service_role;

-- once, now
select app.pay_line_add_commissions(l.id, x.ids)
  from (select c.staff_id, array_agg(c.id) as ids from staff_commissions c join bookings b on b.id = c.booking_id
         where c.kind = 'partner_sourced' and b.booking_number in ('CC-10661', 'CC-10665') and b.bill_to = 'insurer' group by c.staff_id) x
  join field_pay_lines l on l.staff_id = x.staff_id and l.status = 'pending'
  join field_pay_runs r on r.id = l.run_id and r.status = 'approved' and r.payouts_held_at is not null;
