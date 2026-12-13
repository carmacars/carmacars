-- 7160 (REQ-102). The discount game comes back after a close on the 2nd page view or after 60 seconds on the site,
-- whichever comes first (the owner's rule in docs/owner/requirements.md REQ-102: "Re-show after 60 s on site or the 2nd
-- page view"). 0100 set 3 page views and 120 seconds. Both stay Admin settings (Settings > Discount games); a settings
-- row an Admin already moved away from 0100's values keeps its own values. No applied migration is edited.
alter table program_settings
  alter column game_reshow_car_pages set default 2,
  alter column game_reshow_seconds set default 60;

update program_settings set game_reshow_car_pages = 2 where game_reshow_car_pages = 3;
update program_settings set game_reshow_seconds = 60 where game_reshow_seconds = 120;

comment on column program_settings.game_reshow_car_pages is 'Discount games (0100, 7160 REQ-102): after the visitor closes a game, the next one shows on this page view after the close, any page (2 by default; 0: not by pages).';
comment on column program_settings.game_reshow_seconds is 'Discount games (0100, 7160 REQ-102): or this many seconds after the close, whichever first (60 by default; 0: not by time).';

select set_config('app.settings_gen', gen_random_uuid()::text, true);
