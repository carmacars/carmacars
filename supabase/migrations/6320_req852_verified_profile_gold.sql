-- 6320 (REQ-852): a complete profile with a verified ID earns the Gold Rewards tier, and Gold brings Instant Book.
-- The owner, Dec 9: "The instant booking option should be available to anybody that completes a full profile, not just
-- people that have that rewards tier, but people that complete a full profile, including uploading their ID, and it gets
-- verified, should, get the rewards tier given to them, which gives them the instant booking."
-- 5113 already opened Instant Book to every renter with a complete profile (app.renter_profile_complete: legal name, date
-- of birth, home address, mobile, email, licence verified). This adds the other half:
--   1. app.rewards_tier_of: the higher of the points tier and Gold, when the profile is complete and the renter is not blocked.
--   2. The tier follows the profile: a trigger on renters runs app.rewards_sync_tier when a profile field or the ID status
--      changes (up when it completes, back to the points tier when the ID stops being verified). It never stops a save.
--   3. The Instant Book perk row is on again, on Gold ("Book instantly once your profile and ID are verified").
--   4. The tier-up email and in-app notice say why: "Your profile is complete and your ID is verified" (no points needed).
--   5. my_rewards ladder: profile_complete, profile_tier (Gold is held by the profile, not the points) for the portal and app.
--   6. Once, silently: every renter already complete gets Gold without an email (their own Instant Book did not change).
-- Instant Book itself still decides by app.instant_book_check (an Admin's take-away, a block, a claim or money owing win).
set local check_function_bodies = off;

create or replace function app.rewards_tier_of(p_renter uuid) returns reward_tiers
language sql stable security definer set search_path = public, app, pg_temp as $$
  select t.* from reward_tiers t
   where t.active
     and (t.min_points <= app.rewards_points_12m(p_renter)
          or (t.code = 'gold' and app.renter_profile_complete(p_renter)
              and not coalesce((select r.is_blocked from renters r where r.id = p_renter), false)))
   order by t.min_points desc, t.sort desc limit 1
$$;

create function app.rewards_profile_sync() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (select enabled from app.rewards()) and (app.renter_profile_complete(new.id) or exists (select 1 from reward_accounts a where a.renter_id = new.id and a.tier_code = 'gold')) then
    begin
      perform app.rewards_sync_tier(new.id);
    exception when others then
      raise warning 'rewards profile sync %: %', new.id, sqlerrm;   -- never stops a profile save
    end;
  end if;
  return null;
end $$;
create trigger renters_rewards_profile_sync
  after update of identity_status, legal_name, date_of_birth, address_line1, city, postal_code, mobile, email, is_blocked on renters
  for each row execute function app.rewards_profile_sync();
revoke all on function app.rewards_profile_sync() from public, anon, authenticated;
grant execute on function app.rewards_profile_sync() to service_role;

-- 3. the perk is back on Gold, in words that name the profile
update reward_tier_perks set enabled = true, tier_code = 'gold', label = 'Instant Book',
  detail = 'Book without sending a request once your profile is complete and your ID is verified: the car is yours at once, then you sign and pay.', updated_at = now()
 where code = 'instant_book';

-- 4. the tier-up notice says why
create or replace function app.rewards_tier_notice() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t reward_tiers;
  o reward_tiers;
  v_why text;
begin
  if new.tier_code is null or new.tier_code is not distinct from old.tier_code or not app.rewards_notice_on('renter_rewards_tier_up') then return null; end if;
  select * into t from reward_tiers where code = new.tier_code;
  select * into o from reward_tiers where code = old.tier_code;
  if t.code is null or t.code = 'member' or not t.active or t.min_points <= coalesce(o.min_points, 0) then return null; end if;
  if exists (select 1 from app_events e where e.code = 'renter_rewards_tier_up' and e.entity_id = new.renter_id and e.payload ->> 'tier_code' = t.code
               and e.created_at > now() - interval '12 months') then return null; end if;
  v_why := case when app.rewards_points_12m(new.renter_id) < t.min_points
                then 'Your profile is complete and your ID is verified, so Gold is yours. Thank you for trusting us with it.'
                else 'You earned ' || app.rewards_fmt_points(app.rewards_points_12m(new.renter_id)) || ' points in the last 12 months. Thank you for renting with us.' end;
  begin
    perform app.rewards_notice_emit('renter_rewards_tier_up', new.renter_id, t.code || ':' || app.today(),
      jsonb_build_object('tier_code', t.code, 'tier_reason', v_why));
  exception when others then
    raise warning 'rewards tier notice %: %', new.renter_id, sqlerrm;
  end;
  return null;
end $$;

-- 5. the ladder the portal and the app read
alter function app.rewards_state(uuid) rename to rewards_state_pre6320;
create function app.rewards_state(p_renter uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.rewards_state_pre6320(p_renter);
  v_pts integer;
  v_done boolean;
  t reward_tiers;
begin
  if p_renter is null or not coalesce((v ->> 'renter')::boolean, false) or v -> 'ladder' is null then return v; end if;
  v_pts := app.rewards_points_12m(p_renter);
  v_done := app.renter_profile_complete(p_renter);
  t := app.rewards_tier_of(p_renter);
  return jsonb_set(v, '{ladder}', (v -> 'ladder') || jsonb_build_object('profile_complete', v_done,
    'profile_tier', v_done and t.code = 'gold' and v_pts < t.min_points,
    'profile_tier_name', (select x.name from reward_tiers x where x.code = 'gold')));
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.rewards_state(uuid) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.rewards_state_pre6320(uuid)'::regprocedure, 'execute') then execute format('grant execute on function app.rewards_state(uuid) to %I', g); end if;
  end loop;
  revoke all on function app.rewards_state_pre6320(uuid) from public, anon, authenticated;
  grant execute on function app.rewards_state_pre6320(uuid) to service_role;
end $$;

-- 6. once, silently: no email for a renter who already books instantly today
alter table reward_accounts disable trigger reward_accounts_tier_notice;
do $$
declare r record;
begin
  if (select enabled from app.rewards()) then
    for r in select id from renters where merged_into is null and not coalesce(is_blocked, false) and app.renter_profile_complete(id) loop
      perform app.rewards_sync_tier(r.id);
    end loop;
  end if;
end $$;
alter table reward_accounts enable trigger reward_accounts_tier_notice;

-- the tier-up email now carries the reason (points, or a verified profile)
update notification_catalogue set
    variables = (select jsonb_agg(v order by v ->> 'name') from (select v from jsonb_array_elements(variables) v union select '{"name":"tier_reason","type":"string"}'::jsonb) x(v)),
    trigger_text = replace(trigger_text, 'migration 3000): the renter reached a higher tier (Gold, Platinum, Black by points earned in the last 12 months).',
                           'migrations 3000, 6320): the renter reached a higher tier (Gold, Platinum, Black by points earned in the last 12 months; Gold also when the profile is complete and the ID is verified, REQ-852).'),
    updated_at = now()
 where code = 'renter_rewards_tier_up';
select app.notification_catalogue_refresh();
