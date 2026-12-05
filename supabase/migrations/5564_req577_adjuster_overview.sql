-- REQ-577 (Dec 3, the owner: "what they've historically paid us, adjuster by adjuster and company by company"): the rate
-- sheet gains by_adjuster: every adjuster across every insurer (bookings, days, average daily rate, billed, paid,
-- outstanding), so Admin > Insurers shows the company view and the adjuster view on one page. The sheet is wrapped, never
-- redefined: the earlier text stays in insurer_rate_sheet_pre5564.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.insurer_rate_sheet(uuid, jsonb) rename to insurer_rate_sheet_pre5564;
create function app.insurer_rate_sheet(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v jsonb := app.insurer_rate_sheet_pre5564(p_by, p);
  rows jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into rows from app.insurer_billed_rows(null) r;
  return v || jsonb_build_object('by_adjuster', coalesce((
    select jsonb_agg(app.insurer_billed_sum(g.rs) || jsonb_build_object('insurer_id', g.i, 'insurer', (select name from insurers where id::text = g.i),
             'adjuster_id', g.a, 'adjuster', coalesce(g.rs -> 0 ->> 'adjuster', 'No adjuster recorded'))
           order by (select name from insurers where id::text = g.i), g.rs -> 0 ->> 'adjuster' nulls last)
      from (select r ->> 'insurer_id' as i, r ->> 'adjuster_id' as a, jsonb_agg(r) as rs from jsonb_array_elements(rows) r group by 1, 2) g), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.insurer_rate_sheet(uuid, jsonb)'::regprocedure, 'app.insurer_rate_sheet_pre5564(uuid, jsonb)'::regprocedure);
revoke all on function app.insurer_rate_sheet_pre5564(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.insurer_rate_sheet_pre5564(uuid, jsonb) to service_role;
