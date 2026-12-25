-- 7674 (REQ-1377): a "Prepared by Claude" To do closes once its money has moved, whoever did it and wherever they pressed it.
-- A deposit release: the booking has a deposit given back and none still held. A payout: it is sent, paid, cancelled or merged into another.
-- Nothing here moves money. SCHEMA_MARKER 7674.
create function app.prepared_money_done(t tasks) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when t.title like 'Prepared by Claude: deposit release of %'
      and exists (select 1 from deposits d where d.booking_id = t.booking_id and d.released_at is not null)
      and not exists (select 1 from deposits d where d.booking_id = t.booking_id and d.released_at is null and d.status in ('pending', 'held', 'captured')) then 'The deposit was given back'
    when t.title like 'Prepared by Claude: payout of %' and t.related_table = 'payouts'
      then (select 'The payout is ' || p.status from payouts p where p.id = t.related_id and p.status in ('sent', 'paid', 'cancelled', 'merged'))
  end
$$;

do $$
declare
  d text := pg_get_functiondef('app.job_todo_sweep(timestamptz)'::regprocedure);
  a constant text := $o$  return coalesce(v, '{}'::jsonb) || jsonb_build_object('auto_checkout', n);$o$;
begin
  if position(a in d) = 0 then raise exception '7674: the end of job_todo_sweep was not found'; end if;
  execute replace(d, a, $n$  update tasks t set status = 'done', completed_at = p_now, completion_note = app.prepared_money_done(t)   -- 7674
   where t.task_type = 'api_prepared_money' and t.status in ('open', 'in_progress', 'waiting') and app.prepared_money_done(t) is not null;
$n$ || a);
end $$;

revoke all on function app.prepared_money_done(tasks) from public, anon, authenticated;
grant execute on function app.prepared_money_done(tasks) to service_role;
