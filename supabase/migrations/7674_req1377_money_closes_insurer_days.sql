-- 7674 (REQ-1377): a "Prepared by Claude" To do closes once its money has moved, whoever did it and wherever they pressed it.
-- A deposit release: nothing of the booking's deposit is left to give back, and every refund or release of it went through (one that waits
-- for the card processor or failed keeps the To do open). A payout: it is paid, cancelled or merged into another; sent is not paid yet.
-- Nothing here moves money.
-- Also: customer service hears when the days an insurer authorized run out while the car is still out (the days after it are unpaid).
-- The return time on file can be later, so insurer_end_reached says nothing then. One To do per authorization; it closes when the
-- car is back or more days are authorized. Nothing is sent to the insurer or the renter. SCHEMA_MARKER 7674.
create function app.prepared_money_done(t tasks) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when t.title like 'Prepared by Claude: deposit release of %'
      and exists (select 1 from deposits d where d.booking_id = t.booking_id and d.released_at is not null)
      and not exists (select 1 from deposits d where d.booking_id = t.booking_id and d.status <> 'failed'
                       and (d.released_at is null or d.held_back_cents > 0 or d.applied_cents + d.released_cents < d.amount_cents))
      and not exists (select 1 from payments p where p.booking_id = t.booking_id and p.purpose = 'deposit' and p.kind in ('refund', 'release')
                       and p.status not in ('succeeded', 'cancelled')) then 'The deposit was given back'
    when t.title like 'Prepared by Claude: payout of %' and t.related_table = 'payouts'
      then (select 'The payout is ' || p.status from payouts p where p.id = t.related_id and p.status in ('paid', 'cancelled', 'merged'))
  end
$$;

-- The last day the insurer pays for, when it is over and the car is still out; null otherwise. An extension raises the days and leaves
-- the date, so the later of the two counts.
create function app.insurer_days_over(b bookings, p_now timestamptz default now()) returns date
language sql stable set search_path = public, app, pg_temp as $$
  select l.last_day
    from (select greatest(b.insurer_authorized_until,
                          (b.pickup_at at time zone 'America/Toronto')::date + b.insurer_authorized_days) as last_day) l
   where b.status = 'on_rent' and b.blocks_calendar and coalesce(b.bill_to, 'renter') <> 'renter'
     and l.last_day < (p_now at time zone 'America/Toronto')::date
$$;

insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note, description) values
  ('insurer_days_over', 'cs', 'The insurer''s authorized days are over and the car is still out', 'high', 'person',
   'Closes by itself when the car is back or more days are authorized (7674)',
   'The insurer pays only for the days it authorized. Ask the adjuster for more days and record them on the rental, or arrange the return.');

create function app.insurer_days_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; n integer := 0; v_key text;
begin
  update tasks t set status = 'done', completed_at = p_now, completion_note = 'The car is back or more days are authorized'
    from bookings k
   where t.task_type = 'insurer_days_over' and t.status in ('open', 'in_progress', 'waiting') and k.id = t.booking_id
     and t.dedupe_key is distinct from 'insurer_days_over:' || k.id || ':' || app.insurer_days_over(k, p_now);
  for b in select k.* from bookings k where k.status = 'on_rent' and app.insurer_days_over(k, p_now) is not null loop
    v_key := 'insurer_days_over:' || b.id || ':' || app.insurer_days_over(b, p_now);
    -- once per authorization, unless this job closed it itself (a return that was undone: the car is out again)
    continue when exists (select 1 from tasks t where t.dedupe_key = v_key
                           and (t.status in ('open', 'in_progress', 'waiting') or t.completion_note is distinct from 'The car is back or more days are authorized'));
    perform app.raise_task(p_type => 'insurer_days_over',
      p_title => format('Insurer days are over on %s: get more days or the car back', b.booking_number),
      p_detail => format('The insurer authorized this rental up to %s and the car is still out. The days after it are not paid by the insurer. Ask the adjuster for more days and record them on the rental, or arrange the return.',
                         to_char(app.insurer_days_over(b, p_now), 'YYYY-MM-DD')),
      p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_due_at => p_now, p_dedupe => v_key);
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
declare
  d text := pg_get_functiondef('app.job_todo_sweep(timestamptz)'::regprocedure);
  a constant text := $o$  return coalesce(v, '{}'::jsonb) || jsonb_build_object('auto_checkout', n);$o$;
begin
  if position(a in d) = 0 then raise exception '7674: the end of job_todo_sweep was not found'; end if;
  execute replace(d, a, $n$  update tasks t set status = 'done', completed_at = p_now, completion_note = app.prepared_money_done(t)   -- 7674
   where t.task_type = 'api_prepared_money' and t.status in ('open', 'in_progress', 'waiting') and app.prepared_money_done(t) is not null;
  begin perform app.insurer_days_sweep(p_now);   -- 7674
  exception when others then raise warning 'insurer days job failed: %', sqlerrm; end;
$n$ || a);
end $$;

revoke all on function app.prepared_money_done(tasks) from public, anon, authenticated;
grant execute on function app.prepared_money_done(tasks) to service_role;
revoke all on function app.insurer_days_over(bookings, timestamptz), app.insurer_days_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.insurer_days_over(bookings, timestamptz), app.insurer_days_sweep(timestamptz) to service_role;
