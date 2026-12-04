-- 5800 (REQ-102). The discount game has no per-visit limit (the owner, Nov 29 13:41: "I thought we removed the per visit
-- rule and we kept the play again as a prize"). The browser's settings no longer carry per_visit. The day's cap is the
-- owner's rule, at most 6 a day: the new Admin setting game_site_max_per_day (6 by default, 0 for no cap). It is separate
-- from game_max_per_day, which the members' rewards game (5151) also reads for its plays a day. The column
-- game_max_per_visit stays in the table, unused and no longer on the Admin screen. No applied migration is edited.
alter table program_settings add column if not exists game_site_max_per_day integer not null default 6 check (game_site_max_per_day between 0 and 50);
comment on column program_settings.game_site_max_per_day is 'Discount game on the site (5800, REQ-102): the most games one browser is shown in a day (6 by default, 0 for no cap). No limit per visit.';
comment on column program_settings.game_max_per_visit is 'Unused since 5800 (REQ-102: no per-visit limit on the discount game).';

create or replace function app.game_cfg() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('on', s.game_enabled, 'car_pages', s.game_trigger_car_pages, 'seconds', s.game_trigger_seconds,
    'exit', s.game_exit_intent, 'reshow_pages', s.game_reshow_car_pages, 'reshow_seconds', s.game_reshow_seconds,
    'per_day', s.game_site_max_per_day, 'booking', s.game_booking_offer,
    'visit_gap', s.game_visit_gap_minutes)
    from (select (app.settings()).*) s
$$;

select set_config('app.settings_gen', gen_random_uuid()::text, true);
