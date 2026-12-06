-- 99: REQ-669 (migration 5823): the promo calendar. A promo for every holiday, GTA event and sale; the discount, reward and
-- end date are the Admin's and block the promo until filled; a live promo makes its code, credits the reward to every
-- renter account (never a test one), drafts the social post, emails every contact except anyone unsubscribed, and shows
-- on /deals.
-- Fixtures start with "rq669"; test data only.
select test.suite('99 req669 promo calendar: holiday sale email, rewards and pages');
update app_events set processed_at = now() where processed_at is null;
create function pg_temp.at(p text) returns timestamptz language sql as $$ select (p::timestamp) at time zone 'America/Toronto' $$;

select test.mk_user('rq669_admin', 'admin');
select test.mk_user('rq669_sales', 'va', 'sales');
select test.mk_renter('rq669_r');
select test.mk_renter('rq669_out');
select test.mk_renter('rq669_test');
update renters set email = 'verify-rq669@carmacars.ca' where id = test.id('renter:rq669_test');
update program_settings set marketing_everyone_enabled = true;
select app.marketing_audience_refresh(now());
select public.renter_set_marketing(test.id('rq669_out'), false);

-- ---------------------------------------------------------------- the calendar
-- (a holiday another file added reaches the calendar when the job runs)
select app.job_promo_calendar(now());
select test.eq('every holiday has a promo', (select count(*) from reward_holidays h where not exists (select 1 from promo_calendar p where p.holiday_code = h.code)), 0::bigint);
select test.eq('every active GTA event has a promo', (select count(*) from seo_events e where e.is_active and not exists (select 1 from promo_calendar p where p.event_slug = e.slug)), 0::bigint);
select test.eq('the holiday sale is on it', (select kind from promo_calendar where slug = 'holiday-sale'), 'sale');
insert into seo_events (slug, name, category, venue, city, lat, lng, usual_months, summary, source_name, source_url)
values ('rq669-fest', 'Rq669 Festival', 'festival', 'Rq669 Park', 'Toronto', 43.65, -79.38, 'July', 'A test festival used by the promo calendar test only.', 'Rq669', 'https://example.test/');
select app.job_promo_calendar(pg_temp.at('2031-11-01 09:00'));
select test.eq('a future event gets its promo by itself', (select count(*) from promo_calendar where event_slug = 'rq669-fest'), 1::bigint);
select test.eq('the amounts and the end date start empty: the promo waits',
  (select (st ->> 'status') || ':' || (st -> 'missing')::text from promo_calendar c, app.promo_state(c, date '2031-11-01') st where c.slug = 'holiday-sale'),
  'needs_settings:["the start date", "the discount", "the reward (0 for none)", "the end date"]');
select test.ok('an event waits for the organiser''s dates',
  (select (st -> 'missing')::text like '%event dates%' from promo_calendar c, app.promo_state(c, date '2031-11-01') st where c.event_slug = 'rq669-fest'));
select test.ok('the Admin has a To do naming what is missing',
  (select detail like '%Holiday sale%the discount%' from tasks where dedupe_key = 'promo_calendar_settings' and status = 'open'));
select test.eq('nothing went: no campaign, no code', (select count(*) from marketing_campaigns where kind = 'promo'), 0::bigint);

-- ---------------------------------------------------------------- the Admin fills in the holiday sale
select test.throws('Sales may not set a promo', format($$select app.promo_calendar_save(%L, '{"name": "Rq sale"}'::jsonb)$$, test.id('rq669_sales')), '%Only an Admin%');
select test.throws('a percent or an amount, not both', format($$select app.promo_calendar_save(%L, jsonb_build_object('id', %L, 'discount_bps', 1500, 'discount_cents', 2000))$$,
  test.id('rq669_admin'), (select id from promo_calendar where slug = 'holiday-sale')), '%not both%');
select app.door(test.id('rq669_admin'), 'aal2', 'admin_do', 'promo_calendar_save', jsonb_build_object('id', (select id from promo_calendar where slug = 'holiday-sale'),
  'starts_on', '2031-11-28', 'ends_on', '2031-12-01', 'discount_bps', 1500, 'reward_cents', 2500));
select test.eq('filled in: scheduled before its start',
  (select st ->> 'status' from promo_calendar c, app.promo_state(c, date '2031-11-20') st where c.slug = 'holiday-sale'), 'scheduled');
select test.eq('the save is in the audit log', (select count(*) from audit_log where action = 'promo_calendar_save' and actor_user_id = test.id('rq669_admin')), 1::bigint);
select test.eq('Sales reads the calendar, may not edit', (app.door(test.id('rq669_sales'), 'aal1', 'va_read', 'promo_calendar', '{}'::jsonb) ->> 'can_edit')::boolean, false);
select test.eq('a scheduled promo is on /deals without its code yet',
  (select (x ->> 'status') || ':' || coalesce(x ->> 'code', 'none') from jsonb_array_elements(public.promo_deals()) x where x ->> 'slug' = 'holiday-sale'),
  case when app.today() < date '2031-11-28' then 'scheduled:none' else 'ended:none' end);

-- ---------------------------------------------------------------- it goes live on its start date
-- the other campaigns' people are set aside (this file's own go next)
update marketing_campaign_sends set status = 'skipped', reason = 'test' where status = 'waiting';
select app.job_promo_calendar(pg_temp.at('2031-11-28 08:00'));
select test.eq('the public code: the percent until the end date',
  (select pc.code || ':' || pc.percent_bps || ':' || (pc.valid_until = app.local_midnight(date '2031-12-02')) || ':' || coalesce(pc.renter_id::text, 'anyone')
     from promo_calendar c join promo_codes pc on pc.id = c.promo_code_id where c.slug = 'holiday-sale'), 'HOLIDAYSALE31:1500:true:anyone');
select test.eq('the reward is in the renter''s account, once, until the end date',
  (select count(*) || ':' || min(amount_cents) || ':' || min(max_uses) from promo_codes where renter_id = test.id('renter:rq669_r') and source = 'promo_reward'), '1:2500:1');
select test.eq('the renter sees it with their saved discounts',
  (select count(*) from jsonb_array_elements(app.my_discounts(test.id('rq669_r'))) d where (d ->> 'what') is not null and d ->> 'code' like 'RW31%'), 1::bigint);
select test.eq('never a test account', (select count(*) from promo_codes where renter_id = test.id('renter:rq669_test') and source = 'promo_reward'), 0::bigint);
select test.eq('a social post waits for approval on the content calendar',
  (select d.status || ':' || d.source || ':' || (d.caption like '%HOLIDAYSALE31%') || ':' || d.link from promo_calendar c join social_drafts d on d.id = c.social_draft_id where c.slug = 'holiday-sale'),
  'draft:auto:true:https://carmacars.ca/deals/holiday-sale');
select test.eq('one email campaign to every contact',
  (select count(*) from marketing_campaigns m join promo_calendar c on c.id = m.promo_id where c.slug = 'holiday-sale' and m.promo_on = date '2031-11-28'), 1::bigint);
select test.eq('the renter is on it', (select count(*) from marketing_campaign_sends s join marketing_campaigns m on m.id = s.campaign_id
    where m.kind = 'promo' and s.email = 'rq669_r@example.test'), 1::bigint);
select test.eq('someone who unsubscribed is not', (select count(*) from marketing_campaign_sends s join marketing_campaigns m on m.id = s.campaign_id
    where m.kind = 'promo' and s.email = 'rq669_out@example.test'), 0::bigint);
select app.job_promo_calendar(pg_temp.at('2031-11-28 09:00'));
select test.eq('running again: no second email, code or reward',
  (select count(*) from marketing_campaigns where kind = 'promo')::text || ':' || (select count(*) from promo_codes where renter_id = test.id('renter:rq669_r') and source = 'promo_reward'), '1:1');

-- the email goes through the paced marketing queue, with everything it needs
update marketing_campaign_sends set status = 'skipped', reason = 'test' where status = 'waiting' and email not like 'rq669%';
update program_settings set marketing_new_vehicle_enabled = false, marketing_weekly_enabled = false;
select app.job_marketing(pg_temp.at('2031-11-28 13:00'));
select app.process_events(null, pg_temp.at('2031-11-28 13:01'));
select test.eq('the email: marketing, with the code, the unsubscribe link and nothing missing',
  (select category || ':' || (payload ->> 'promo_code') || ':' || (payload ->> 'unsubscribe_url' like 'https://carmacars.ca/%unsubscribe?token=%') || ':' || cardinality(missing_variables)
     from notification_outbox where code = 'marketing_promo' and to_address = 'rq669_r@example.test'), 'marketing:HOLIDAYSALE31:true:0');
select test.eq('no email to the unsubscribed person', (select count(*) from notification_outbox where code = 'marketing_promo' and to_address = 'rq669_out@example.test'), 0::bigint);

-- ---------------------------------------------------------------- a holiday with no reward
update promo_calendar set discount_cents = 2000, reward_cents = 0, ends_on = date '2031-12-28' where holiday_code = 'christmas';
select test.eq('a holiday promo goes the reward notice days before the holiday weekend',
  (select (st ->> 'email_on')::date = (st ->> 'starts_on')::date - (select holiday_notice_days from rewards_settings limit 1) from promo_calendar c, app.promo_state(c, date '2031-12-01') st
    where c.holiday_code = 'christmas'), true);
-- a code an Admin switched off by hand stays off, and the promo does not go with it
insert into promo_codes (code, description, amount_cents, valid_from, valid_until, source, once_per_renter, is_active)
values ('CHRISTMAS31', 'Switched off by an Admin', 2000, now(), now() + interval '10 years', 'promo_calendar', true, false);
select app.job_promo_calendar(pg_temp.at('2031-12-20 07:00'));
select test.eq('a code switched off by hand is not switched back on, and no email goes with it',
  (select is_active::text from promo_codes where code = 'CHRISTMAS31') || ':' || (select description from promo_codes where code = 'CHRISTMAS31') || ':'
  || (select count(*) from marketing_campaigns m join promo_calendar c on c.id = m.promo_id where c.holiday_code = 'christmas'), 'false:Switched off by an Admin:0');
update promo_codes set is_active = true where code = 'CHRISTMAS31';
select app.job_promo_calendar(pg_temp.at('2031-12-20 08:00'));
select test.eq('live: an amount off and no reward in the email',
  (select (m.payload ->> 'discount_text') || ':' || (m.payload ->> 'has_reward') from marketing_campaigns m join promo_calendar c on c.id = m.promo_id where c.holiday_code = 'christmas'),
  '$20 off the rental charge:false');

-- ---------------------------------------------------------------- the public pages
select test.eq('/deals lists live promos with their code',
  (select x ->> 'code' from jsonb_array_elements(public.promo_deals()) x where x ->> 'slug' = 'christmas'),
  case when app.today() between date '2031-12-15' and date '2031-12-28' then 'CHRISTMAS31' else null end);
select test.eq('a promo still missing a setting is not on /deals', (select count(*) from jsonb_array_elements(public.promo_deals()) x where x ->> 'slug' = 'rq669-fest'), 0::bigint);
select test.eq('the visitor door may read the deals, nothing else of the calendar',
  has_function_privilege('anon', 'public.promo_deals()', 'execute') and not has_function_privilege('anon', 'app.promo_calendar_save(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'app.job_promo_calendar(timestamptz)', 'execute'), true);
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', test.id('rq669_r'), 'role', 'authenticated')::text, false);
select test.ok('a renter''s session reads nothing of the calendar table', test.visible($q$select 1 from promo_calendar$q$) <= 0);
reset role;
select set_config('request.jwt.claims', '', false);
