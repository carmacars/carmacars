-- 99_req829_busy_errors: the promo job and the "busy" errors of Dec 6 (6210).
select test.suite('99 REQ-829 busy errors and the promo post');

-- ================================================================ 1. a promo's post sits beside the daily seasonal post
delete from social_drafts where slot_date = app.local_date(now());
insert into social_drafts (slot_date, kind, caption, status, source) values (app.local_date(now()), 'seasonal', 'The daily post', 'draft', 'auto');
insert into promo_calendar (slug, name, kind, starts_on, ends_on, discount_bps, reward_cents)
values ('test-829-sale', 'Test 829 sale', 'sale', app.local_date(now()), app.local_date(now()) + 3, 1000, 0);
select test.eq('1 a promo goes live although the daily seasonal post already holds the day',
  (select app.promo_go(p, now()) is not null from promo_calendar p where p.slug = 'test-829-sale'), true);
select test.eq('1 its post is a custom draft by staff, beside the daily post',
  (select count(*)::int from social_drafts where slot_date = app.local_date(now()) and kind = 'custom' and source = 'staff' and caption like 'Test 829 sale at CarmaCars%'), 1);
select test.eq('1 the daily post is untouched', (select count(*)::int from social_drafts where slot_date = app.local_date(now()) and kind = 'seasonal' and source = 'auto'), 1);

-- a promo whose email day passed weeks ago is not sent late
insert into promo_calendar (slug, name, kind, starts_on, ends_on, discount_bps, reward_cents)
values ('test-829-late', 'Test 829 late', 'sale', app.local_date(now()) - 30, app.local_date(now()) + 30, 1000, 0);
select test.eq('1 a live promo whose email day was 30 days ago does not go',
  (select app.promo_go(p, now()) is null from promo_calendar p where p.slug = 'test-829-late'), true);

-- ================================================================ 2. the known fixes
select test.eq('2 the database-busy fix matches the friendly busy text of a page',
  (select 'The system was busy and nothing was changed. Try again in a moment. If it happens again, tell the office: reference E-PROEYL.' ~* match_pattern
     from heal_playbooks where key = 'site-error.db-busy'), true);
select test.eq('2 it matches a pool timeout and a gave-up call too',
  (select 'Timed out acquiring connection from connection pool.' ~* match_pattern and 'Database call fleet gave up: the database is busy' ~* match_pattern
     from heal_playbooks where key = 'site-error.db-busy'), true);
select test.eq('2 it does not match an ordinary error',
  (select 'Cannot read properties of undefined (reading ''kind'')' ~* match_pattern from heal_playbooks where key = 'site-error.db-busy'), false);
select test.eq('2 both fixes use a whitelisted action',
  (select count(*)::int from heal_playbooks p join heal_actions a on a.key = p.action
    where p.key in ('site-error.db-busy', 'server.db-pool') and a.key = 'reset_db_connections' and p.builtin and p.enabled), 2);
select test.eq('2 the pool alerts of the heal agent match the server fix',
  (select 'db_pool_busy' ~ match_key and 'db_pool_timeouts' ~ match_key and 'db_connections' !~ match_key from heal_playbooks where key = 'server.db-pool'), true);
