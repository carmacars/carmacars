-- REQ-1514 (the owner, Dec 31 2026): "Don't just fix it temporarily or for now. I want a permanent fix so that these things never happen
-- again."
-- Cause: REQ-1092 (Dec 12) marked every car insurer-confirmed, partners' cars too: a partner's car is insured on the partner's own policy.
-- The monthly fleet report and the count against the franchise minimum read that mark alone, so the report made on January 1 listed partners'
-- cars as ours, the To do asked for their VINs, and the warning for a fleet under the minimum could not come.
-- Now: both count only cars on our own policy: never a partner's car, never a sample car. The mark itself stays: the handover reads it.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7929: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.fleet_count(date, boolean)'::regprocedure, $o$where v.management_mode <> 'turo_only'$o$,
  $n$where v.management_mode <> 'turo_only' and v.supply_type <> 'partner' and not v.is_sample$n$);
select pg_temp.patch_fn('app.build_fleet_report(date, uuid)'::regprocedure, $o$where v.management_mode <> 'turo_only' and v.fleet_policy_added_on <= v_month$o$,
  $n$where v.management_mode <> 'turo_only' and v.supply_type <> 'partner' and not v.is_sample and v.fleet_policy_added_on <= v_month$n$);
select pg_temp.patch_fn('app.build_fleet_report(date, uuid)'::regprocedure, $o$where v.fleet_policy_removed_on > v_prev$o$,
  $n$where v.supply_type <> 'partner' and not v.is_sample and v.fleet_policy_removed_on > v_prev$n$);

-- a report that was made and not sent yet is made again, and its To do names only the cars still on it
do $$
declare r record;
begin
  for r in select id, report_month from fleet_reports where status = 'prepared' and report_month >= app.month_start(app.today()) loop
    perform app.build_fleet_report(r.report_month);
    update tasks t set detail = nullif(btrim(concat_ws(' ', nullif(btrim(regexp_replace(t.detail, '\s*No VIN on file, add it before the report goes out: .*$', '')), ''),
             (select 'No VIN on file, add it before the report goes out: ' || string_agg(app.vehicle_name(f.vehicle_id), ', ' order by f.make, f.model) || '.'
                from fleet_report_vehicles f where f.fleet_report_id = r.id and f.vin is null and f.change <> 'removed'))), '')
     where t.dedupe_key = 'fleet_report:' || to_char(r.report_month, 'YYYY-MM') and t.status in ('open', 'in_progress', 'waiting');
  end loop;
end $$;
