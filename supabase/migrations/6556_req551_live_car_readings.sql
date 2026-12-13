-- REQ-551 (Dec 13 live audit): live cars of owners and the company (not partner supply, REQ-666) with no odometer or no
-- next oil change get ONE fleet To do that lists them (the 6535 roll-up rule, REQ-1022: never one per car). It renames
-- itself as cars are fixed and closes itself when none is left. Runs with the service-record roll-up (app.maint_refresh).

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('car_readings_missing', 'fleet', 'Live cars missing the odometer or next oil change', 'normal', 'none', null,
   'Live cars with no odometer reading or no next oil change. Enter both on each car (Cars, the car, Maintenance): the service reminders and the handover checks need them.')
on conflict (task_type) do update set queue = excluded.queue, title = excluded.title, priority = excluded.priority, description = excluded.description;

create or replace function app.car_readings_rollup() returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer; names text; t text;
begin
  select count(*), string_agg(app.vehicle_name(v.id) || coalesce(' ' || v.plate, '') || ': ' ||
           concat_ws(' and ', case when v.odometer_km is null then 'odometer' end,
                     case when not exists (select 1 from vehicle_service_items i where i.vehicle_id = v.id and i.item_code = 'oil_filter'
                                             and (i.stated_next_due_km is not null or i.next_due_km is not null or i.next_due_on is not null))
                          then 'next oil change' end), '; ' order by app.vehicle_name(v.id))
    into n, names
    from vehicles v
   where v.status in ('available', 'on_rent') and not coalesce(v.is_sample, false) and v.supply_type is distinct from 'partner'
     and (v.odometer_km is null
          or not exists (select 1 from vehicle_service_items i where i.vehicle_id = v.id and i.item_code = 'oil_filter'
                           and (i.stated_next_due_km is not null or i.next_due_km is not null or i.next_due_on is not null)));
  t := format('Live cars missing the odometer or next oil change: %s', n);
  if n > 0 then
    if exists (select 1 from tasks where dedupe_key = 'car_readings_live' and status in ('open', 'in_progress', 'waiting')) then
      update tasks set title = t, detail = left(names, 2000)
       where dedupe_key = 'car_readings_live' and status in ('open', 'in_progress', 'waiting') and (title, detail) is distinct from (t, left(names, 2000));
    else
      perform app.raise_task(p_type => 'car_readings_missing', p_title => t, p_detail => left(names, 2000),
        p_dedupe => 'car_readings_live', p_queue => 'fleet', p_priority => 'normal');
    end if;
  else
    update tasks set status = 'done', completed_at = now(), completion_note = 'Every live car has its odometer and next oil change'
     where dedupe_key = 'car_readings_live' and status in ('open', 'in_progress', 'waiting');
  end if;
end $$;
revoke all on function app.car_readings_rollup() from public, anon, authenticated;
grant execute on function app.car_readings_rollup() to service_role;

-- runs wherever the service-record roll-up runs (6535 calls it from app.maint_refresh)
alter function app.maint_backfill_rollup() rename to maint_backfill_rollup_pre6556;
create function app.maint_backfill_rollup() returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.maint_backfill_rollup_pre6556();
  perform app.car_readings_rollup();
end $$;
revoke all on function app.maint_backfill_rollup(), app.maint_backfill_rollup_pre6556() from public, anon, authenticated;
grant execute on function app.maint_backfill_rollup(), app.maint_backfill_rollup_pre6556() to service_role;

select app.car_readings_rollup();
