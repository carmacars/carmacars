-- 5600 (REQ-730, Dec 4 2026): the gas pump, a 12th discount game and the first game of skill. The owner: "add in one more
-- discount game, which is a gas pump to fill gas to exactly $100 ... it should go for like maybe 5 seconds ... Anything
-- above or below the mark will make you fail. And obviously rig it a little bit to jump or go a little bit early."
--
-- How it plays: Start, and the meter runs from $0.00. It speeds up and slows down, creeps just before the end, jumps,
-- then counts the last cents one at a time and goes past $100.00. Stop it on exactly $100.00 to win the prize drawn for
-- the play; any other reading ends the play with no prize. The "rig" is difficulty the player can see and the rules state:
-- $100.00 comes at 4.6 to 5.0 seconds (a little before the 5 seconds), the jump near the end, and $100.00 shows for only
-- 12 to 18 ms. It stays winnable: docs/changes/2026-12-04-req730-gas-pump.md has the measured win rates.
--
-- The database decides the result: Start (step go) draws this run's meter curve and keeps the server's start time; Stop
-- (step stop) sends the milliseconds the player saw, and the database reads the meter at that time from the same curve. A
-- stop the run could not have reached yet by the server's clock, or one long after the run ended, never wins. A win reveals
-- the prize (the claim form opens as for any game); a loss closes the play (dropped_at), so it can never be claimed, saved
-- or played again. The browser's reveal call never reveals a pump play. The second game of another go and Play again on
-- a saved prize promise a prize, so they are never the pump; nor is the game in Rewards (its points are credited at once).

-- ================================================================ 1. the twelfth game, on at the same weight
create or replace function app.game_kinds() returns text[]
language sql immutable as $$ select array['wheel', 'scratch', 'blackjack', 'cups', 'plinko', 'pack', 'coin', 'dice', 'slots', 'drop', 'mystery', 'pump'] $$;
alter table program_settings alter column game_weights set default
  '{"wheel": 1, "scratch": 1, "blackjack": 1, "cups": 1, "plinko": 1, "pack": 1, "coin": 1, "dice": 1, "slots": 1, "drop": 1, "mystery": 1, "pump": 1}'::jsonb;
update program_settings set game_weights = game_weights || '{"pump": 1}'::jsonb where not game_weights ? 'pump';
comment on column program_settings.game_weights is 'Discount games: how often each game is chosen (wheel, scratch, blackjack, cups, plinko, pack, coin, dice, slots, drop, mystery, pump). 0 turns a game off. Equal by default. 5600: pump is the gas pump, a game of skill that wins only on exactly $100.00.';

-- ================================================================ 2. a pump run on the play
alter table game_plays
  add column if not exists pump jsonb,
  add column if not exists pump_at timestamptz,
  add column if not exists pump_ms integer,
  add column if not exists pump_cents integer;
comment on column game_plays.pump is '5600: the gas pump run''s meter, [ms, cents] points read in straight lines between them, drawn at Start.';
comment on column game_plays.pump_at is '5600: when the gas pump started, by the database''s clock (one run per play).';
comment on column game_plays.pump_ms is '5600: the milliseconds after Start at which the player stopped the pump (as their browser measured).';
comment on column game_plays.pump_cents is '5600: the meter at the stop, read by the database. 10000 ($100.00) wins; anything else closes the play.';

-- One run's meter. Every number is drawn here, per run:
--   0 to 1.2-1.6 s     $0 to $30-38      fast
--   to 2.6-3.0 s       $65-71            a little slower or faster
--   to the creep       $98.00            fast again
--   500 ms creep       to $98.42-99.28   slow: it looks like it is easing in
--   50 ms jump         60 to 140 cents   the jump near the end
--   the last cents     12 to 20 cents, one at a time, 12 to 18 ms each: $100.00 at 4.6 to 5.0 s and shows for 12 to 18 ms
--   then on to $100.40, where the run ends (a stop after that reads $100.40)
create or replace function app.game_pump_curve() returns jsonb
language plpgsql volatile set search_path = public, app, pg_temp as $$
declare
  v_t integer := 4600 + floor(random() * 400)::integer;
  v_c integer := 12 + floor(random() * 7)::integer;
  v_n integer := 12 + floor(random() * 9)::integer;
  v_j integer := 60 + floor(random() * 81)::integer;
  v_tj integer;
begin
  v_tj := v_t - 50 - v_n * v_c;
  return jsonb_build_array(
    jsonb_build_array(0, 0),
    jsonb_build_array(1200 + floor(random() * 400)::integer, 3000 + floor(random() * 801)::integer),
    jsonb_build_array(2600 + floor(random() * 400)::integer, 6500 + floor(random() * 601)::integer),
    jsonb_build_array(v_tj - 500, 9800),
    jsonb_build_array(v_tj, 10000 - v_n - v_j),
    jsonb_build_array(v_tj + 50, 10000 - v_n),
    jsonb_build_array(v_t, 10000),
    jsonb_build_array(v_t + 40 * v_c, 10040));
end $$;

-- The meter (cents) p_ms after Start: straight lines between the points, rounded down; the last reading after the end.
-- The browser draws the meter with the same rule (web/src/features/games/rules.ts, pumpCents).
create or replace function app.game_pump_cents(p_knots jsonb, p_ms integer) returns integer
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(
    (select (a ->> 1)::integer + ((((b ->> 1)::integer - (a ->> 1)::integer)::bigint * (p_ms - (a ->> 0)::integer)) / ((b ->> 0)::integer - (a ->> 0)::integer))::integer
       from jsonb_array_elements(p_knots) with ordinality x(a, i)
       join jsonb_array_elements(p_knots) with ordinality y(b, j) on j = i + 1
      where p_ms >= (a ->> 0)::integer and p_ms < (b ->> 0)::integer),
    case when p_ms < 0 then 0 else (p_knots -> -1 ->> 1)::integer end)
$$;

-- Start and Stop, from the site's server (/api/games, action pump), by the play's token.
--   {token, step: 'go'}            the run's meter, once a play: {ok, knots}
--   {token, step: 'stop', ms}      the reading and the result: {ok, cents, won}
create or replace function app.server_game_pump(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  g game_plays;
  v_end integer;
  v_el integer;
  v_ms integer;
  v_cents integer;
  v_won boolean;
begin
  select * into g from game_plays where token = p ->> 'token' and game = 'pump' for update;
  if g.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if g.claimed_at is not null or g.dropped_at is not null or g.revealed_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'over');
  end if;
  if p ->> 'step' = 'go' then
    if g.pump_at is not null then
      -- a run started and never stopped (card closed, tab gone): once it is long over, the play closes so the visitor's next game is a new one
      if clock_timestamp() - g.pump_at > make_interval(secs => ((g.pump -> -1 ->> 0)::integer + 15000) / 1000.0) then
        update game_plays set dropped_at = clock_timestamp() where id = g.id;
        return jsonb_build_object('ok', false, 'reason', 'over');
      end if;
      return jsonb_build_object('ok', false, 'reason', 'used');
    end if;
    update game_plays set pump = app.game_pump_curve(), pump_at = clock_timestamp() where id = g.id returning * into g;
    return jsonb_build_object('ok', true, 'knots', g.pump);
  end if;
  if p ->> 'step' <> 'stop' or g.pump_at is null then return jsonb_build_object('ok', false, 'reason', 'not_started'); end if;
  v_end := (g.pump -> -1 ->> 0)::integer;
  v_el := floor(extract(epoch from clock_timestamp() - g.pump_at) * 1000)::integer;
  v_ms := case when jsonb_typeof(p -> 'ms') = 'number' then floor(least(greatest((p ->> 'ms')::numeric, 0), v_end + 1))::integer end;
  if v_ms is null or v_ms > v_el + 300 or v_ms < v_el - 3000 or v_el > v_end + 15000 then
    -- a stop the meter had not reached yet by the database's clock (300 ms allowed for the clocks), one claiming far less
    -- time than the run has taken (3 s allowed for the network), none, or one long after the run ended: the reading at the database's own time, never a win
    v_cents := app.game_pump_cents(g.pump, least(v_el, v_end));
    v_won := false;
  else
    v_cents := app.game_pump_cents(g.pump, v_ms);
    v_won := v_cents = 10000;
  end if;
  update game_plays set pump_ms = v_ms, pump_cents = v_cents,
         revealed_at = case when v_won then clock_timestamp() end,
         dropped_at = case when v_won then null else clock_timestamp() end
   where id = g.id;
  return jsonb_build_object('ok', true, 'cents', v_cents, 'won', v_won);
end $$;
create or replace function public.server_game_pump(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.server_game_pump(p) $$;

-- ================================================================ 3. the rest of the games know the pump
-- the browser's reveal never reveals a pump play (only a stop on $100.00 does)
create or replace function app.game_reveal(p_token text) returns boolean
language sql security definer set search_path = public, app, pg_temp as $$
  update game_plays set revealed_at = coalesce(revealed_at, now()) where token = p_token and game <> 'pump' returning true
$$;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5600: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- the claim: a pump play is claimed only after a stop on exactly $100.00 (before the closed-play check, so the words fit)
select pg_temp.patch_fn('app.server_game_claim(jsonb, uuid)'::regprocedure,
  $o$  -- 0176: after Play again the visitor keeps the better prize; the other play is closed$o$,
  $n$  -- 5600: the gas pump wins only on exactly $100.00
  if exists (select 1 from game_plays g where g.token = p ->> 'token' and g.game = 'pump' and g.pump_cents is distinct from 10000) then
    return jsonb_build_object('ok', false, 'error', 'pump_lost', 'message', 'The pump has to stop on exactly $100.00 to win. This game has no prize, but another game comes your way later.');
  end if;
  -- 0176: after Play again the visitor keeps the better prize; the other play is closed$n$);

-- the second game of another go and Play again on a saved prize always end in a prize: never the pump (both places)
select pg_temp.patch_fn('app.game_start_core(jsonb, uuid)'::regprocedure,
  $o$    if v_kind = o.game then
      v_kind := coalesce((select k from unnest(app.game_kinds_on()) k where k <> o.game order by random() limit 1), v_kind);
    end if;$o$,
  $n$    if v_kind = o.game or v_kind = 'pump' then
      v_kind := coalesce((select k from unnest(app.game_kinds_on()) k where k <> o.game and k <> 'pump' order by random() limit 1),
                         (select k from unnest(app.game_kinds()) k where k <> o.game and k <> 'pump' order by random() limit 1));
    end if;$n$);

-- the game in Rewards credits its points before the game shows: never the pump
select pg_temp.patch_fn('app.rewards_game_play(uuid, text)'::regprocedure,
  $o$jsonb_each_text(s.game_weights) where value::numeric > 0$o$,
  $n$jsonb_each_text(s.game_weights) where value::numeric > 0 and key <> 'pump'$n$);

-- the short terms on every game card say how the pump is won, while it is on
select pg_temp.patch_fn('app.game_terms_text()'::regprocedure,
  $o$                   else format('One code every %s days per person, email, phone and device.', ps.game_replay_after_claim_days) end);$o$,
  $n$                   else format('One code every %s days per person, email, phone and device.', ps.game_replay_after_claim_days) end)
    || case when coalesce((ps.game_weights ->> 'pump')::numeric, 0) > 0
            then ' The gas pump is a game of skill: it wins only when you stop the meter on exactly $100.00; any other amount, no prize that game.'
            else '' end;$n$);

-- ================================================================ 4. privileges
revoke all on function app.game_pump_curve(), app.game_pump_cents(jsonb, integer), app.server_game_pump(jsonb), public.server_game_pump(jsonb)
  from public, anon, authenticated;
grant execute on function app.game_pump_curve(), app.game_pump_cents(jsonb, integer), app.server_game_pump(jsonb), public.server_game_pump(jsonb) to service_role;
