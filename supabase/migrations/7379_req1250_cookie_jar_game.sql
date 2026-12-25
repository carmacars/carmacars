-- 7358 (REQ-1250, Dec 16 2026, the owner): "Add in a game about guessing how many cookies are in the cookie jar, and add it to all
-- Almash businesses as well." The 13th discount game. Like the coin and the dice it is for show: the player picks one of
-- three guesses, the jar is counted, and whatever the guess the prize is the one the database drew (the same claim form,
-- code, consent and reward rules as every other game). So the database only needs to know the new kind and give it an
-- equal weight; an Admin changes the weight in Settings > Discount games (0 turns it off).
create or replace function app.game_kinds() returns text[]
language sql immutable as $$ select array['wheel', 'scratch', 'blackjack', 'cups', 'plinko', 'pack', 'coin', 'dice', 'slots', 'drop', 'mystery', 'pump', 'jar'] $$;
alter table program_settings alter column game_weights set default
  '{"wheel": 1, "scratch": 1, "blackjack": 1, "cups": 1, "plinko": 1, "pack": 1, "coin": 1, "dice": 1, "slots": 1, "drop": 1, "mystery": 1, "pump": 1, "jar": 1}'::jsonb;
update program_settings set game_weights = game_weights || '{"jar": 1}'::jsonb where not game_weights ? 'jar';
comment on column program_settings.game_weights is 'Discount games: how often each game is chosen (wheel, scratch, blackjack, cups, plinko, pack, coin, dice, slots, drop, mystery, pump, jar). 0 turns a game off. Equal by default. 5600: pump is the gas pump, a game of skill that wins only on exactly $100.00. 7358: jar is the cookie jar, a guess for show (every guess wins the drawn prize).';
