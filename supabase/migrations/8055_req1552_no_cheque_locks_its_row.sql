-- REQ-1552, REQ-1554 (the release review of Jan 2 2027, before either payment is switched on):
-- 1. "No cheque" read its row without a lock: a cheque the job marked sent at that moment was set back to failed, and a person
--    paid the ticket as well. The row is now locked and looked at again.
-- 2. a ticket that waits for an Admin is first on the card: the list of 20 could leave it out.
--    One whose ticket was closed or moved since is listed too.
-- 3. a 407 statement dated on the day of the switch waits for an Admin: it may have been paid by hand that morning.
-- 4. an answer that names a cheque after "No cheque" was pressed was dropped: now an Admin is told at once to cancel it.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8055: % does not hold the text to patch once', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- the cheque of a ticket that PostGrid never confirmed, locked until this transaction ends; null when there is none (any more)
create function app.city_pay_unanswered(p_ticket uuid) returns uuid
language sql volatile security definer set search_path = public, app, pg_temp as $$
  select s.id from city_pay_sends s where s.ticket_id = p_ticket and s.status = 'claimed' and s.cheque_id is null and s.created_at < now() - interval '6 hours' for update $$;
revoke all on function app.city_pay_unanswered(uuid) from public, anon, authenticated;
grant execute on function app.city_pay_unanswered(uuid) to service_role;

select pg_temp.patch_fn('public.server_city_pay_set(uuid, text, jsonb)'::regprocedure, 'declare m city_pay;', 'declare v_send uuid; m city_pay;');
select pg_temp.patch_fn('public.server_city_pay_set(uuid, text, jsonb)'::regprocedure,
  $o$    perform 1 from city_pay_sends s where s.ticket_id = (p ->> 'ticket')::uuid and s.status = 'claimed' and s.cheque_id is null and s.created_at < now() - interval '6 hours';
    if not found then$o$,
  $n$    v_send := app.city_pay_unanswered((p ->> 'ticket')::uuid);
    if v_send is null then$n$);
select pg_temp.patch_fn('public.server_city_pay_set(uuid, text, jsonb)'::regprocedure, $o$(select id from city_pay_sends where ticket_id = (p ->> 'ticket')::uuid)$o$, 'v_send');

select pg_temp.patch_fn('public.server_city_pay_view(uuid)'::regprocedure, 'order by t.due_on nulls last limit 20', 'order by stuck desc, t.due_on nulls last limit 20');
select pg_temp.patch_fn('public.server_city_pay_view(uuid)'::regprocedure, 'order by x.due_on nulls last)', 'order by x.stuck desc, x.due_on nulls last)');
select pg_temp.patch_fn('public.server_city_pay_view(uuid)'::regprocedure, $o$where t.kind in ('parking', 'camera_offence') and (t.paid$o$,
  $n$where (s.status = 'claimed' and s.cheque_id is null and s.created_at < now() - interval '6 hours') or t.kind in ('parking', 'camera_offence') and (t.paid$n$);

select pg_temp.patch_fn('public.server_city_pay_result(uuid, jsonb)'::regprocedure, $o$  if s.id is null or s.status = 'failed' or$o$, $n$  if s.status = 'failed' and s.cheque_id is null and v_status <> 'failed' and p ->> 'cheque_id' is not null then
    update city_pay_sends set cheque_id = p ->> 'cheque_id', cheque_number = p ->> 'cheque_number', updated_at = now() where id = s.id;
    select * into t from toll_tickets where id = s.ticket_id;
    perform app.raise_task(p_type => 'ticket_pay', p_queue => 'admin', p_title => format('Cheque for ticket %s, %s: there is one after all', t.notice_number, app.fmt_money(s.amount_cents)),
      p_detail => 'We were told PostGrid had no cheque for it, and it has one. Cancel it in PostGrid before anybody pays this ticket another way. If it was paid by hand already, cancel the cheque today.',
      p_booking => t.booking_id, p_related_table => 'toll_tickets', p_related_id => t.id, p_due_at => now() + interval '4 hours', p_dedupe => 'city_pay:' || s.id || ':late');
    return jsonb_build_object('ok', false);
  end if;
  if s.id is null or s.status = 'failed' or$n$);

select pg_temp.patch_fn('app.bill_pay_checks(uuid)'::regprocedure, 'r.statement_date >= app.local_date(m.on_since)', 'r.statement_date > app.local_date(m.on_since)');
