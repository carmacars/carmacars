-- 5602 (Abbas, Dec 4 2026: "There needs to be a limit as to how many points you can redeem from the games each day."): the
-- most Rewards points one person can take from game prizes in a day (5601). A Program setting (Settings, Discount games);
-- the Toronto day, counted on the person's ledger (the points taken instead of a code, and the points of the game in
-- Rewards). A prize that would go over what is left that day is offered as the code only.
alter table program_settings
  add column if not exists game_points_max_per_day integer not null default 5000 check (game_points_max_per_day between 0 and 1000000);
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.game_points_max_per_day is '5602: the most Rewards points one person can take from game prizes in a day (Toronto day), counting prizes taken instead of a code and the points of the game in Rewards. 5000 by default (100 points = $1). 0: no points from the games.';

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5602: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.server_game_claim_points(jsonb, uuid)'::regprocedure,
  $o$  if coalesce((p ->> 'dry')::boolean, false) then$o$,
  $n$  -- 5602: the daily limit on points from the games
  if v_points + coalesce((select sum(l.points) from reward_ledger l
                           where l.renter_id = v_renter and l.kind = 'earn' and (l.source_key like 'gameprize:%' or l.source_key like 'game:%')
                             and app.local_date(l.created_at) = app.local_date(now())), 0) > (app.settings()).game_points_max_per_day then
    return jsonb_build_object('ok', false, 'error', 'daily_limit', 'message', 'That is over the most points a day from the games. Get your code instead.');
  end if;
  if coalesce((p ->> 'dry')::boolean, false) then$n$);
