-- 7371 (REQ-1259): the share of an insurer's cheque goes to the person who sourced the partner by itself, for every cheque. It no
-- longer waits until that person finishes the academy (5170). Every other commission keeps the hold.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7371: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- a commission the academy hold never applies to
create function app.commission_never_held(p_kind text, p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_kind = 'partner_sourced' and exists (select 1 from bookings b where b.id = p_booking and b.bill_to = 'insurer')
$$;
revoke all on function app.commission_never_held(text, uuid) from public, anon, authenticated;
grant execute on function app.commission_never_held(text, uuid) to service_role;

create or replace function app.fp_commissions(p_staff uuid, p_end date) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when app.academy_pay_hold(p_staff) is null then a.c
              else (select jsonb_build_object('ids', case when t.free > 0 then t.ids else '[]'::jsonb end, 'cents', greatest(t.free, 0),
                                              'carried_cents', (a.c ->> 'cents')::bigint + (a.c ->> 'carried_cents')::bigint - greatest(t.free, 0))
                      from (select coalesce(sum(x.amount_cents), 0)::bigint as free, coalesce(jsonb_agg(x.id order by x.month, x.created_at), '[]'::jsonb) as ids
                              from staff_commissions x
                             where x.staff_id = p_staff and x.status = 'approved' and x.approved_at < app.local_midnight(p_end + 1)
                               and app.commission_never_held(x.kind::text, x.booking_id)) t) end
    from (select app.fp_commissions_pre5170(p_staff, p_end) as c) a
$$;
-- the hold is shown only when something is still held
select pg_temp.patch_fn('app.academy_commission_held(uuid, date)'::regprocedure, $o$(app.fp_commissions_pre5170(p_staff, p_end) ->> 'cents')::bigint > 0$o$,
  $n$(app.fp_commissions(p_staff, p_end) ->> 'carried_cents')::bigint > 0$n$);
-- the "paid later" list of the payout page
select pg_temp.patch_fn('app.staff_due_later_rows()'::regprocedure, 'app.academy_pay_hold(c.staff_id) is not null', '(app.academy_pay_hold(c.staff_id) is not null and not app.commission_never_held(c.kind::text, c.booking_id))');
select pg_temp.patch_fn('app.staff_due_later_rows()'::regprocedure, 'app.academy_pay_hold(c.staff_id) is null then day.next_pay', '(app.academy_pay_hold(c.staff_id) is null or app.commission_never_held(c.kind::text, c.booking_id)) then day.next_pay');
