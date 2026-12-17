-- 5601 (Abbas, Dec 4 2026: "Signed-in people should have the option to either claim points or claim the discount."): a
-- signed-in winner of a discount game chooses: the promo code, as before, or CarmaCars Rewards points worth the same.
-- The points are the prize's value on an average rental (app.game_prize_value, the same figure the games use to compare two
-- prizes) divided by what a point is worth (rewards_settings.point_value_cents, 1 cent by default: 100 points = $1). So a
-- 10% off prize on a $400 average rental is 4,000 points, redeemable like any points (from 500, on the rental charge).
-- The choice is final and one or the other: points close the play like a claim (claimed_at), so the code can never also be
-- claimed; and a points claim starts the same wait as a code (the next game comes after game_replay_after_claim_days).
-- Another go and a prize with no value on the average rental (a minimum length above 4 days) are codes only.

alter table game_plays add column if not exists points_awarded integer;
comment on column game_plays.points_awarded is '5601: the Rewards points the winner took instead of the code (the play is then claimed, with no code).';

-- {token, dry?}: dry answers with the points offered; otherwise awards them. Signed-in people only, never staff.
create or replace function app.server_game_claim_points(p jsonb, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  g game_plays;
  v_renter uuid := app.rewards_renter_of(p_user);
  v_pv numeric;
  v_points integer;
  v_got integer;
begin
  if p_user is null or app.game_is_staff(p_user) or v_renter is null then
    return jsonb_build_object('ok', false, 'error', 'not_allowed', 'message', 'Points are for signed-in renters. Get your code instead.');
  end if;
  select * into g from game_plays where token = p ->> 'token' for update;
  if g.id is null or g.user_id is distinct from p_user or g.revealed_at is null or g.claimed_at is not null or g.dropped_at is not null
     or app.game_prize_is_replay(g.prize) or (g.game = 'pump' and g.pump_cents is distinct from 10000) then
    return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'This prize can''t be turned into points.');
  end if;
  select point_value_cents into v_pv from rewards_settings where enabled limit 1;
  if v_pv is null then return jsonb_build_object('ok', false, 'error', 'off', 'message', 'Rewards is off for now. Get your code instead.'); end if;
  v_points := floor(app.game_prize_value(g.prize) / v_pv)::integer;
  if v_points <= 0 then return jsonb_build_object('ok', false, 'error', 'no_points', 'message', 'This prize is a code only. Get your code instead.'); end if;
  if coalesce((p ->> 'dry')::boolean, false) then return jsonb_build_object('ok', true, 'dry', true, 'points', v_points); end if;
  v_got := app.rewards_award(v_renter, 'game', 'gameprize:' || g.id, v_points, null, 'Game prize taken as points: ' || v_points || ' points',
                             jsonb_build_object('play', g.id, 'game', g.game, 'prize', g.prize ->> 'key'));
  if v_got <= 0 then return jsonb_build_object('ok', false, 'error', 'failed', 'message', 'We could not add the points. Get your code instead.'); end if;
  update game_plays set claimed_at = clock_timestamp(), points_awarded = v_got where id = g.id;
  return jsonb_build_object('ok', true, 'points', v_got);
end $$;
create or replace function public.server_game_claim_points(p jsonb, p_user uuid default null) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.server_game_claim_points(p, p_user) $$;

-- a points claim starts the wait a code starts (the live definition's own line, 5040)
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5601: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.game_start_core(jsonb, uuid)'::regprocedure,
  $o$    v_last := greatest(v_last, (select max(c.created_at) from game_claims c where c.visitor_id = v_vid));$o$,
  $n$    v_last := greatest(v_last, (select max(c.created_at) from game_claims c where c.visitor_id = v_vid),
                       (select max(x.claimed_at) from game_plays x where x.points_awarded is not null and (x.visitor_id = v_vid or (p_user is not null and x.user_id = p_user))));$n$);

revoke all on function app.server_game_claim_points(jsonb, uuid), public.server_game_claim_points(jsonb, uuid) from public, anon, authenticated;
grant execute on function app.server_game_claim_points(jsonb, uuid), public.server_game_claim_points(jsonb, uuid) to service_role;
