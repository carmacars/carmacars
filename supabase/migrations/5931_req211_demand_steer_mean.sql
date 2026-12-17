-- REQ-211 (owner: "Why is the Cadillac 2015 CTS the hottest car on my website it's getting absolutely ridiculous...
-- I want Traffic directed to other cars"): the demand steer of 2000 flags a car popular only above fleet_demand_cap_bps
-- (25% of the requests), which no car reaches in a fleet of about 100 cars. A car with more than 3 times the mean share is
-- popular too, so its Trending place is capped and the similar-car lists push it after the others. Same function as 2000
-- (the live definition: nothing redefined it since) with that one rule added.
create or replace function app.job_fleet_trending() returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  n integer;
  st program_settings := app.settings();
  v_total bigint;
  v_line numeric;
begin
  create temp table if not exists _ft (vehicle_id uuid primary key, score numeric, raw numeric, requests bigint, share_bps integer, popular boolean) on commit drop;
  truncate _ft;
  insert into _ft select s.vehicle_id, s.score, s.score, coalesce(r.requests, 0), coalesce(r.share_bps, 0), false
    from app.fleet_trending_scores() s left join app.fleet_request_shares() r on r.vehicle_id = s.vehicle_id;
  select coalesce(sum(requests), 0) into v_total from _ft;
  if v_total >= st.fleet_demand_min_requests and st.fleet_demand_cap_bps < 10000 then
    -- REQ-211: also a car with more than 3 times the mean share (a 25% cap never fires on a fleet of 100 cars)
    update _ft set popular = true where share_bps > least(st.fleet_demand_cap_bps, 3 * 10000 / (select count(*) from _ft));
    select score into v_line from _ft where not popular order by score desc offset greatest(st.fleet_demand_cap_rank - 2, 0) limit 1;
    if v_line is not null then update _ft set score = least(score, v_line - 0.01) where popular; end if;
  end if;
  insert into app.fleet_trend as t (vehicle_id, score, raw_score, popular, request_share_bps, at)
  select f.vehicle_id, round(f.score, 2), round(f.raw, 2), f.popular, f.share_bps, now() from _ft f
  on conflict (vehicle_id) do update set score = excluded.score, raw_score = excluded.raw_score, popular = excluded.popular, request_share_bps = excluded.request_share_bps, at = excluded.at
   where t.score is distinct from excluded.score or t.popular is distinct from excluded.popular or t.request_share_bps is distinct from excluded.request_share_bps;
  get diagnostics n = row_count;
  delete from app.fleet_trend t where not exists (select 1 from vehicle_listings l where l.vehicle_id = t.vehicle_id and l.status = 'published');
  return n;
end $$;
