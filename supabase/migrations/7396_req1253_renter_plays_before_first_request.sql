-- REQ-1253 (Abbas Dec 22: "The games still don't work in any of the reward sections on the app"): a signed-up renter who has
-- not sent a request has no renters row, so the Rewards game was refused and its card never showed, though the card's own
-- words promise it ("They move to your Rewards account by themselves when you send your first request"). The renter role is
-- enough now. The points wait on the play (app.rewards_game_bank adds them once the renters row exists), the day's cap holds.
create or replace function app.rewards_game_may(p_user uuid, p_portal text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from users u where u.id = p_user and coalesce(u.status::text, 'active') = 'active')
     and case p_portal
           when 'renter' then app.rewards_renter_of(p_user) is not null
                              or exists (select 1 from user_roles r where r.user_id = p_user and r.role = 'renter')
           when 'owner' then exists (select 1 from owners o where o.user_id = p_user)
           when 'staff' then app.user_is_admin(p_user) or app.user_is_staff(p_user) or app.user_is_field(p_user)
           else false end
$$;
