-- 99: the gas pump (migration 5600, REQ-730). A game of skill: the database draws each run's meter at Start, reads the
-- meter at the stop the player sends, and only exactly $100.00 wins. A loss closes the play: no claim, no saved prize, no
-- second try of the same play. The meter's rule matches the browser's (web/src/features/games/rules.test.ts, the same
-- readings of the same sample). Fixtures start with "gp".
select test.suite('99 req730 gas pump');

create or replace function test.gpvid(p text) returns uuid language sql immutable as $$ select md5('gpvid:' || p)::uuid $$;
-- a pump play for a visitor, as game_start would make it (the game is set, the prize is 10% off)
create or replace function test.gpplay(p text) returns text language sql as $$
  insert into game_plays (visitor_id, game, prize, path, trigger, context)
  values (test.gpvid(p), 'pump', '{"key": "pct10", "percent_bps": 1000, "weight": 25}', '/cars/gp-car', 'pages', 'site') returning token $$;
create or replace function test.gppump(p_token text, p_step text, p_ms integer default null) returns jsonb language sql as $$
  select public.server_game_pump(jsonb_build_object('token', p_token, 'step', p_step) || case when p_ms is null then '{}'::jsonb else jsonb_build_object('ms', p_ms) end) $$;
-- the run started p_ago ms ago by the database's clock (a player who waited that long before stopping)
create or replace function test.gpago(p_token text, p_ago integer) returns void language sql as $$
  update game_plays set pump_at = clock_timestamp() - make_interval(secs => p_ago / 1000.0) where token = p_token $$;
create or replace function test.gpt(p_token text) returns integer language sql as $$ select (pump -> 6 ->> 0)::integer from game_plays where token = p_token $$;
create or replace function test.gpclaim(p_token text, p text) returns jsonb language sql as $$
  select app.server_game_claim(jsonb_build_object('token', p_token, 'first_name', 'Gia', 'email', 'gp.' || p || '@example.test')) $$;
delete from app.rate_limit_hits where key like 'game-%';
delete from game_claims; delete from game_plays;
update program_settings set game_prizes = app.game_prizes_real(game_prizes),
  game_weights = '{"wheel": 1, "scratch": 1, "blackjack": 1, "cups": 1, "plinko": 1, "pack": 1, "coin": 1, "dice": 1, "slots": 1, "drop": 1, "mystery": 1, "pump": 1}';
create temp table gp (n text primary key, v text);
grant all on gp to public;

-- ================================================================ 1. the twelfth game
select test.eq('the gas pump is the twelfth game, on by default at the same weight as the others',
  array_to_string(app.game_kinds(), ' ') || ' | ' || ((select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'game_weights') like '%"pump": 1%'),
  'wheel scratch blackjack cups plinko pack coin dice slots drop mystery pump | true');
select test.ok('the short terms say how the pump is won while it is on', app.game_terms_text() like '%The gas pump is a game of skill: it wins only when you stop the meter on exactly $100.00%');
update program_settings set game_weights = game_weights || '{"pump": 0}';
select test.ok('and say nothing of it when it is off', app.game_terms_text() not like '%gas pump%');
update program_settings set game_weights = game_weights || '{"pump": 1}';

-- ================================================================ 2. the meter
select test.eq('the meter reads straight lines between the points, rounded down (the same readings as the browser''s test)',
  (select string_agg(app.game_pump_cents('[[0,0],[1400,3400],[2800,6800],[3770,9800],[4270,9890],[4320,9968],[4800,10000],[5400,10040]]', ms)::text, ' ' order by o)
     from unnest(array[-5, 0, 700, 1400, 4799, 4800, 4814, 4815, 5399, 5400, 9000]) with ordinality t(ms, o)),
  '0 0 1700 3400 9999 10000 10000 10001 10039 10040 10040');
create temp table gpc as select n, app.game_pump_curve() as k from generate_series(1, 2000) n;
select test.eq('2,000 runs: eight points, time and money only go up, $100.00 at 4.6 to 5.0 s, a creep, a jump of 60 to 140 cents in 50 ms, then 12 to 20 cents one at a time, ending at $100.40',
  (select count(*) from gpc where jsonb_array_length(k) = 8
      and (k -> 0) = '[0, 0]'
      and (select bool_and((k -> i ->> 0)::int < (k -> (i + 1) ->> 0)::int and (k -> i ->> 1)::int < (k -> (i + 1) ->> 1)::int) from generate_series(0, 6) i)
      and (k -> 3 ->> 1)::int = 9800 and (k -> 4 ->> 0)::int - (k -> 3 ->> 0)::int = 500
      and (k -> 5 ->> 0)::int - (k -> 4 ->> 0)::int = 50 and (k -> 5 ->> 1)::int - (k -> 4 ->> 1)::int between 60 and 140
      and 10000 - (k -> 5 ->> 1)::int between 12 and 20
      and (k -> 6) = jsonb_build_array((k -> 6 ->> 0)::int, 10000) and (k -> 6 ->> 0)::int between 4600 and 4999
      and (k -> 7 ->> 1)::int = 10040), 2000::bigint);
select test.eq('$100.00 shows for 12 to 18 ms in every run, right from the moment it is reached (300 runs, read ms by ms)',
  (select count(*) from (select n, k, (k -> 6 ->> 0)::int as t from gpc where n <= 300) x
    where (select count(*) from generate_series(t - 400, t + 40) ms where app.game_pump_cents(k, ms) = 10000) between 12 and 18
      and app.game_pump_cents(k, t - 1) = 9999 and app.game_pump_cents(k, t) = 10000), 300::bigint);
select test.ok('the window varies run to run (all seven widths from 12 to 18 ms come up)',
  (select count(distinct ((k -> 7 ->> 0)::int - (k -> 6 ->> 0)::int) / 40) from gpc) = 7);

-- ================================================================ 3. Start and Stop
insert into gp values ('a', test.gpplay('a'));
-- (a call that writes and the read of what it wrote are separate statements: one statement sees the rows as they were)
insert into gp values ('a.go', test.gppump((select v from gp where n = 'a'), 'go')::text);
select test.eq('Start: the run''s meter, and the database keeps when it started',
  (select (r ->> 'ok') || ' ' || jsonb_array_length(r -> 'knots') || ' ' || (g.pump = r -> 'knots') || ' ' || (g.pump_at is not null)
     from (select v::jsonb r from gp where n = 'a.go') x, game_plays g where g.token = (select v from gp where n = 'a')), 'true 8 true true');
select test.eq('one run a play: Start again is refused', test.gppump((select v from gp where n = 'a'), 'go') ->> 'reason', 'used');
select test.eq('a claim before the stop is refused', test.gpclaim((select v from gp where n = 'a'), 'a') ->> 'error', 'pump_lost');
select test.eq('the browser''s reveal never reveals a pump play', coalesce(public.game_reveal((select v from gp where n = 'a')), false)::text || ' ' || (select (revealed_at is null)::text from game_plays where token = (select v from gp where n = 'a')), 'false true');
select test.gpago((select v from gp where n = 'a'), 6000);
insert into gp values ('a.stop', test.gppump((select v from gp where n = 'a'), 'stop', test.gpt((select v from gp where n = 'a')))::text);
select test.eq('a stop on exactly $100.00 wins: the reading, and the prize is revealed',
  (select (v::jsonb ->> 'cents') || ' ' || (v::jsonb ->> 'won') from gp where n = 'a.stop')
  || ' ' || (select (revealed_at is not null) || ' ' || (dropped_at is null) || ' ' || pump_cents from game_plays where token = (select v from gp where n = 'a')),
  '10000 true true true 10000');
select test.eq('one stop a run', test.gppump((select v from gp where n = 'a'), 'stop', 100) ->> 'reason', 'over');
select test.eq('the win is claimed like any game: a 10% code', (select (r ->> 'ok') || ' ' || (r ->> 'prize_label') from (select test.gpclaim((select v from gp where n = 'a'), 'a') r) x), 'true 10% off');

-- a cent short, a cent over
insert into gp values ('b', test.gpplay('b')), ('c', test.gpplay('c'));
select test.gppump(v, 'go') from gp where n in ('b', 'c');
select test.gpago(v, 6000) from gp where n in ('b', 'c');
select test.eq('a stop 1 ms before $100.00 loses at $99.99; 18 ms after it, more than $100.00',
  (test.gppump((select v from gp where n = 'b'), 'stop', test.gpt((select v from gp where n = 'b')) - 1) ->> 'cents') || ' '
  || (select (r ->> 'cents')::int > 10000 from (select test.gppump((select v from gp where n = 'c'), 'stop', test.gpt((select v from gp where n = 'c')) + 18) r) x)::text,
  '9999 true');
select test.eq('a loss closes the play: not revealed, closed, no claim (with the pump''s own words)',
  (select string_agg((revealed_at is null) || '/' || (dropped_at is not null), ' ' order by token) from game_plays where token in (select v from gp where n in ('b', 'c')))
  || ' ' || (test.gpclaim((select v from gp where n = 'b'), 'b') ->> 'error'), 'true/true true/true pump_lost');
select test.eq('a lost play is never the visitor''s open play: the next game is a new play and another game',
  (select (r ->> 'ok') || ' ' || ((r ->> 'token') <> (select v from gp where n = 'b')) || ' ' || ((r ->> 'game') <> 'pump') || ' ' || coalesce(r ->> 'saved', 'none')
     from (select public.game_start(jsonb_build_object('vid', test.gpvid('b'), 'device', 'phone', 'path', '/', 'trigger', 'pages', 'seen', '["pump"]'::jsonb)) r) x),
  'true true true none');

-- the clocks: a stop the meter had not reached yet, and one long after the run
insert into gp values ('d', test.gpplay('d')), ('e', test.gpplay('e'));
select test.gppump(v, 'go') from gp where n in ('d', 'e');
select test.eq('a stop at $100.00 sent before the database''s clock got there does not win',
  test.gppump((select v from gp where n = 'd'), 'stop', test.gpt((select v from gp where n = 'd'))) ->> 'won', 'false');
select test.gpago((select v from gp where n = 'e'), 30000);
select test.eq('a stop at $100.00 sent long after the run ended does not win (it reads the end, $100.40)',
  (select (r ->> 'won') || ' ' || (r ->> 'cents') from (select test.gppump((select v from gp where n = 'e'), 'stop', test.gpt((select v from gp where n = 'e'))) r) x), 'false 10040');
select test.eq('Stop with no Start, or a play that is not the pump', test.gppump(test.gpplay('f'), 'stop', 4800) ->> 'reason'
  || ' ' || (public.server_game_pump(jsonb_build_object('token', (public.game_start(jsonb_build_object('vid', test.gpvid('g'), 'seen', '["pump"]'::jsonb)) ->> 'token'), 'step', 'go')) ->> 'reason'),
  'not_started not_found');

-- ================================================================ 4. games that promise a prize are never the pump
update program_settings set game_weights = '{"coin": 1, "dice": 1, "pump": 50}';
insert into game_plays (visitor_id, game, prize, path, trigger, context, revealed_at)
select test.gpvid('rp' || i), 'coin', '{"key": "replay", "replay": true, "weight": 15}', '/', 'pages', 'site', now() from generate_series(1, 20) i;
select test.eq('the second game of another go is never the pump (20 replays, the pump at 50 times the weight)',
  (select string_agg(distinct public.game_start(jsonb_build_object('vid', test.gpvid('rp' || i), 'replay_of', (select token from game_plays where visitor_id = test.gpvid('rp' || i)))) ->> 'game', ' ')
     from generate_series(1, 20) i), 'dice');
insert into game_plays (visitor_id, game, prize, path, trigger, context, revealed_at)
select test.gpvid('ag' || i), 'coin', '{"key": "pct5", "percent_bps": 500, "weight": 54}', '/', 'pages', 'site', now() - interval '1 hour' from generate_series(1, 20) i;
select test.eq('Play again on a saved prize is never the pump (20 tries)',
  (select string_agg(distinct public.game_start(jsonb_build_object('vid', test.gpvid('ag' || i), 'again_of', (select token from game_plays where visitor_id = test.gpvid('ag' || i)))) ->> 'game', ' ')
     from generate_series(1, 20) i), 'dice');
select test.ok('the game in Rewards never draws the pump', (select prosrc ~ 'value::numeric > 0 and key <> ''pump''.*value::numeric > 0 and key <> ''pump''' from pg_proc where oid = 'app.rewards_game_play(uuid, text)'::regprocedure));
select test.eq('a new game on the site can be the pump', (select count(*) > 0 from generate_series(1, 40) i
  where public.game_start(jsonb_build_object('vid', test.gpvid('new' || i), 'seen', '["coin", "dice"]'::jsonb)) ->> 'game' = 'pump'), true);

-- ================================================================ 5. only the site's server
select test.eq('Start and Stop are for the site''s server only (never the browser roles)',
  has_function_privilege('anon', 'public.server_game_pump(jsonb)', 'execute')::text || has_function_privilege('authenticated', 'public.server_game_pump(jsonb)', 'execute')::text
  || has_function_privilege('service_role', 'public.server_game_pump(jsonb)', 'execute')::text, 'falsefalsetrue');

update program_settings set game_prizes = default;

