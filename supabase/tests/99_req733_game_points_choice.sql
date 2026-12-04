-- 99: a signed-in winner takes points instead of the code (migration 5601). Fixtures start with "gpt".
select test.suite('99 req733 game points choice');
select test.mk_user('gpt_admin', 'admin');
select test.mk_renter('gpt_rita');
select test.mk_renter('gpt_ben');
select test.mk_renter('gpt_cy');
create or replace function test.gptplay(p text, p_user uuid, p_prize text default '{"key": "pct10", "percent_bps": 1000, "weight": 25}', p_revealed boolean default true) returns text language sql as $$
  insert into game_plays (visitor_id, game, prize, path, trigger, context, user_id, revealed_at)
  values (md5('gptv:' || p)::uuid, 'coin', p_prize::jsonb, '/', 'pages', 'site', p_user, case when p_revealed then now() end) returning token $$;
create or replace function test.gptpts(p_user uuid) returns bigint language sql as $$
  select coalesce(sum(l.points), 0) from reward_ledger l join renters r on r.id = l.renter_id where r.user_id = p_user and l.source_key like 'gameprize:%' $$;
delete from game_claims; delete from game_plays;
create temp table gpt (n text primary key, v text);
grant all on gpt to public;

insert into gpt values ('a', test.gptplay('a', test.id('gpt_rita')));
select test.eq('the points offered are the prize''s value on an average rental at the point value (dry: nothing changes)',
  (select (r ->> 'points')::int = floor(app.game_prize_value('{"key": "pct10", "percent_bps": 1000}') / (select point_value_cents from rewards_settings))::int
     from (select public.server_game_claim_points(jsonb_build_object('token', (select v from gpt where n = 'a'), 'dry', true), test.id('gpt_rita')) r) x)
  || ' ' || test.gptpts(test.id('gpt_rita')), 'true 0');
select test.eq('another person''s play, a play not shown yet, a visitor not signed in and staff are refused',
  (public.server_game_claim_points(jsonb_build_object('token', (select v from gpt where n = 'a')), test.id('gpt_ben')) ->> 'error') || ' '
  || (public.server_game_claim_points(jsonb_build_object('token', test.gptplay('np', test.id('gpt_rita'), '{"key": "pct10", "percent_bps": 1000, "weight": 25}', false)), test.id('gpt_rita')) ->> 'error') || ' '
  || (public.server_game_claim_points(jsonb_build_object('token', (select v from gpt where n = 'a')), null) ->> 'error') || ' '
  || (public.server_game_claim_points(jsonb_build_object('token', (select v from gpt where n = 'a')), test.id('gpt_admin')) ->> 'error'),
  'not_found not_found not_allowed not_allowed');
insert into gpt values ('a.take', public.server_game_claim_points(jsonb_build_object('token', (select v from gpt where n = 'a')), test.id('gpt_rita'))::text);
select test.eq('taking the points: the ledger gets them once, the play is claimed with the points on it',
  ((select v::jsonb ->> 'ok' from gpt where n = 'a.take')) || ' ' || (test.gptpts(test.id('gpt_rita')) = (select v::jsonb ->> 'points' from gpt where n = 'a.take')::bigint)::text
  || ' ' || (select (claimed_at is not null)::text || ' ' || (points_awarded = (select (v::jsonb ->> 'points')::int from gpt where n = 'a.take'))::text from game_plays where token = (select v from gpt where n = 'a')),
  'true true true true');
select test.eq('the same prize cannot be taken twice, and its code cannot be claimed after',
  (public.server_game_claim_points(jsonb_build_object('token', (select v from gpt where n = 'a')), test.id('gpt_rita')) ->> 'error') || ' ' || (app.server_game_claim(jsonb_build_object('token', (select v from gpt where n = 'a'), 'first_name', 'Rita', 'email', 'gpt.rita@example.test'), test.id('gpt_rita')) ->> 'ok'),
  'not_found false');
select test.eq('taking points starts the wait of a claim: no new game the same day',
  public.server_game_start(jsonb_build_object('vid', md5('gptv:a')::uuid, 'device', 'desktop', 'path', '/', 'trigger', 'pages'), test.id('gpt_rita')) ->> 'reason', 'claimed');
insert into gpt values ('c', test.gptplay('c', test.id('gpt_cy'), '{"key": "replay", "replay": true, "weight": 15}'));
insert into gpt values ('d', test.gptplay('d', test.id('gpt_cy'), '{"key": "amt100", "amount_cents": 10000, "min_days": 9, "weight": 1}'));
select test.eq('another go, and a prize worth nothing on an average rental, are codes only',
  (public.server_game_claim_points(jsonb_build_object('token', (select v from gpt where n = 'c')), test.id('gpt_cy')) ->> 'error') || ' '
  || (public.server_game_claim_points(jsonb_build_object('token', (select v from gpt where n = 'd')), test.id('gpt_cy')) ->> 'error'), 'not_found no_points');
select test.eq('only the site''s server may call it', has_function_privilege('anon', 'public.server_game_claim_points(jsonb, uuid)', 'execute')::text
  || has_function_privilege('authenticated', 'public.server_game_claim_points(jsonb, uuid)', 'execute')::text || has_function_privilege('service_role', 'public.server_game_claim_points(jsonb, uuid)', 'execute')::text, 'falsefalsetrue');
