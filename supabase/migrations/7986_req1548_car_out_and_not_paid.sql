-- 7986 (REQ-1548, the owner, Jan 1 2027: "anything over 5 days late we will go repo it")
-- 1. A car that is still out with rental money more than 5 days late is one To do for the owners: the amount, the days and what the renter was
--    asked. It is theirs to decide; no renter is told about it, and no agent works on it. It closes by itself when it is paid or the car is back.
-- 2. The site itself sends a pay link for charges after a rental. Within a day of it the site refuses the Finance agent's own request, so
--    the round waits that day out (Jan 1: two runs ended with nothing sent).
-- 3. get_booking_invoice called a toll paid because a card payment for it was tried, also when the card was declined: both agents that
--    should have asked for it on Jan 1 stopped to doubt the debt.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7986: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;
create or replace function pg_temp.layer(p_like text, p_text text) returns regprocedure language plpgsql as $$
declare v regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname like p_like and position(p_text in p.prosrc) > 0;
  if coalesce(cardinality(v), 0) <> 1 then raise exception '7986: % functions like % hold: %', coalesce(cardinality(v), 0), p_like, left(p_text, 80); end if;
  return v[1];
end $$;

insert into task_rules (task_type, queue, title, priority, due_kind, description, auto_close, auto_close_note, admin_only) values
  ('collect_car_out', 'admin', 'Car still out, money over 5 days late', 'high', 'none', 'REQ-1548: a renter has the car and the rental money is more than 5 days late.', 'person', 'Closes by itself when it is paid, the car is back or nobody is to ask for it', 'Only the owners decide whether we fetch a car.')
on conflict (task_type) do nothing;

create function app.collect_cars_out(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0; v_ids uuid[] := '{}'; v_title text; v_detail text;
begin
  for r in
    select o.booking_id, o.booking_number, o.rental_cents, d.since, app.vehicle_name(b.vehicle_id) as car, b.return_at, b.status::text as status, floor(extract(epoch from p_now - d.since) / 86400)::integer as days, c.asks, c.last_ask, c.promised
      from app.collect_owed(p_now) o join bookings b on b.id = o.booking_id left join app.collect_rows(p_now) c on c.convo = 'r:' || o.renter_id
      -- since when: what is paid covers the oldest part first, so the debt is as old as the extension it reaches back to, or as the rental itself.
      -- A new extension does not make an old debt younger.
      cross join lateral (select greatest(b.pickup_at, (app.booking_pay_schedule(b.id, p_now) #>> '{next,due_at}')::timestamptz,
                            (select e.approved_at from (select x.approved_at, sum(x.total_cents) over (order by x.approved_at desc, x.id) as upto from booking_extensions x
                                                         where x.booking_id = b.id and x.status in ('approved', 'confirmed') and x.approved_at is not null and x.total_cents > 0) e
                              where e.upto >= o.rental_cents order by e.approved_at desc limit 1)) as since offset 0) d
     where b.status::text in ('on_rent', 'confirmed') and o.hold is null and o.rental_cents > 0 and d.since < p_now - interval '5 days' order by o.rental_cents desc
  loop
    n := n + 1; v_ids := v_ids || r.booking_id;
    -- a person closed it: that was the decision, for a week
    continue when exists (select 1 from tasks t where t.task_type = 'collect_car_out' and t.booking_id = r.booking_id and t.status in ('done', 'cancelled') and t.completed_at > p_now - interval '7 days' and t.completion_note is distinct from 'Paid, the car is back, or the booking is on hold');
    v_title := format('%s: car still out, %s is %s days late', r.booking_number, app.fmt_money(r.rental_cents), r.days);
    v_detail := format(E'%s, booked until %s. %s of the rental was due on %s and is not paid.%s\n%s%s\nDecide whether we fetch the car. Nobody tells the renter about this. Close it to leave the car with them: it comes back in a week when it is still not paid.',
      r.car, to_char(r.return_at at time zone 'America/Toronto', 'Mon FMDD'), app.fmt_money(r.rental_cents), to_char(r.since at time zone 'America/Toronto', 'Mon FMDD'),
      case when r.status = 'confirmed' then ' The pickup was never recorded: check first that they have the car.' else '' end,
      case when coalesce(r.asks, 0) = 0 then 'No request since they last wrote to us.' else format('Asked on %s days since they last wrote to us, last on %s.', r.asks, to_char(r.last_ask at time zone 'America/Toronto', 'Mon FMDD')) end,
      coalesce(' They said they would pay by ' || to_char(r.promised, 'Mon FMDD') || '.', ''));
    perform app.raise_task('collect_car_out', v_title, v_detail, p_booking => r.booking_id, p_dedupe => 'collect_car_out:' || r.booking_id);
    update tasks set title = v_title, detail = v_detail where task_type = 'collect_car_out' and booking_id = r.booking_id and status in ('open', 'in_progress', 'waiting') and (title, detail) is distinct from (v_title, v_detail);
  end loop;
  update tasks set status = 'done', completed_at = now(), completion_note = 'Paid, the car is back, or the booking is on hold' where task_type = 'collect_car_out' and status in ('open', 'in_progress', 'waiting') and booking_id <> all (v_ids);
  return n;
end $$;
revoke all on function app.collect_cars_out(timestamptz) from public, anon, authenticated;
grant execute on function app.collect_cars_out(timestamptz) to service_role;

select pg_temp.patch_fn('app.collect_watch(timestamptz)'::regprocedure, $o$  return jsonb_build_object('no_answer', n_silent, 'late', v_late);$o$,
  $n$  return jsonb_build_object('no_answer', n_silent, 'late', v_late, 'cars_out', app.collect_cars_out(p_now));$n$);
select pg_temp.patch_fn(pg_temp.layer('agent_sweep%', $o$'collect_check' /* 7963 */$o$), $o$'collect_check' /* 7963 */$o$, $n$'collect_check' /* 7963 */, 'collect_car_out' /* 7986 */$n$);

select pg_temp.patch_fn('app.collect_rows(timestamptz)'::regprocedure, $o$max(i.at) filter (where i.talks) as last_out,$o$,
  $n$max(i.at) filter (where i.talks) as last_out,
             max(i.at) filter (where i.dir = 'out' and not i.talks and i.channel <> 'call' and app.asks_for_money(i.body)) as site_ask,   -- 7986$n$);
select pg_temp.patch_fn('app.collect_rows(timestamptz)'::regprocedure, $o$c.last_out + interval '3 hours',$o$, $n$c.last_out + interval '3 hours', c.site_ask + interval '24 hours',$n$);

select pg_temp.patch_fn('app.comms_booking_invoice(jsonb)'::regprocedure, $o$'paid', l.payment_id is not null or ($o$,
  $n$'paid', exists (select 1 from payments q where q.id = l.payment_id and q.status = 'succeeded') or (l.stage <> 'booking' and l.charged_to_renter and app.line_open_cents(l.id) = 0 and l.payment_id is null) or ($n$);
select pg_temp.patch_fn('app.comms_booking_invoice(jsonb)'::regprocedure, $o$a line is paid when nothing is owed.$o$, $n$a line is paid when nothing is owed. Charges after the rental are not in owed_cents: a line of theirs with paid false is still owed.$n$);
