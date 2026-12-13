-- 99: REQ-707 (5950). The site reports Quo's webhook state (server_quo_webhook_state): a problem opens the site check
-- "Quo calls and texts webhook" with a To do and the Admin alert email at once (held only by the quiet hours), a good report
-- closes both by itself, and the self-healing engine leaves the check to its own alert. Fixtures: the check key quo_webhook.
select test.suite('99 REQ-707: the Quo webhook alert (5950)');

select test.eq('the check exists, internal, nothing reported yet', (select kind || ' ' || status from uptime_checks where key = 'quo_webhook'), 'internal unknown');
select test.ok('only the site (service role) reports it',
  not has_function_privilege('anon', 'public.server_quo_webhook_state(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_quo_webhook_state(jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.server_quo_webhook_state(jsonb)', 'execute'));

-- Quo says its webhook is disabled
select public.server_quo_webhook_state(jsonb_build_object('ok', false, 'detail', 'Quo shows the webhook as disabled: calls and texts are not recorded.'));
select test.eq('a bad report fails the check at once and opens one alert with the reason',
  (select status || ' ' || (select count(*) from site_alerts where check_key = 'quo_webhook' and resolved_at is null) || ' '
          || (select detail like 'Quo shows the webhook as disabled%' from site_alerts where check_key = 'quo_webhook' and resolved_at is null)
     from uptime_checks where key = 'quo_webhook'), 'failing 1 true');
select app.uptime_notify(now());
select test.eq('the To do "Site problem" is on Admin > To do right away',
  (select count(*) from tasks where task_type = 'site_alert' and title = 'Site problem: Quo calls and texts webhook' and status = 'open'), 1::bigint);
select test.ok('...and the alert email is sent, or held for the quiet hours with the reason',
  (select emailed or held_reason like 'Quiet hours%' or held_reason like 'Daily limit%' from site_alerts where check_key = 'quo_webhook' and resolved_at is null));
select test.ok('...the To do says where to look in Quo',
  (select detail like '%Quo > Settings > Webhooks%' from tasks where task_type = 'site_alert' and title = 'Site problem: Quo calls and texts webhook' and status = 'open'));

-- the same report again: still one alert, one To do
select public.server_quo_webhook_state(jsonb_build_object('ok', false, 'detail', '3 of Quo''s deliveries in the last 60 minutes failed and none went through.'));
select app.uptime_notify(now());
select test.eq('still failing: still one alert and one To do',
  (select count(*) from site_alerts where check_key = 'quo_webhook' and resolved_at is null) || ' '
  || (select count(*) from tasks where task_type = 'site_alert' and title = 'Site problem: Quo calls and texts webhook' and status = 'open'), '1 1');
select test.eq('the self-healing engine leaves it to this alert (no second To do and bug report)',
  (select count(*) from app.heal_signals(now()) where key = 'quo_webhook'), 0::bigint);

-- delivered again
select public.server_quo_webhook_state(jsonb_build_object('ok', true));
select test.eq('a good report closes the alert and its To do by itself',
  (select status from uptime_checks where key = 'quo_webhook') || ' ' || (select count(*) from site_alerts where check_key = 'quo_webhook' and resolved_at is null) || ' '
  || (select status || ': ' || completion_note from tasks where task_type = 'site_alert' and title = 'Site problem: Quo calls and texts webhook' order by created_at desc limit 1),
  'ok 0 done: Closed by itself: the site check passed again');
select test.eq('a report with no reason still says something', (select (public.server_quo_webhook_state('{"ok": false}'::jsonb) ->> 'result') is not null), true);

-- the site's own clock does not hold back the database's round of the other internal checks (app.job_uptime)
update uptime_checks set last_checked_at = now() - interval '1 hour' where kind = 'internal' and key <> 'quo_webhook';
select public.server_quo_webhook_state(jsonb_build_object('ok', true));
select app.job_uptime(now());
select test.ok('a fresh report of this check still lets the round of the others run',
  (select last_checked_at > now() - interval '1 minute' from uptime_checks where key = 'email'));

-- put it back as the other suites expect it
select public.server_quo_webhook_state(jsonb_build_object('ok', true));
select app.uptime_notify(now());

-- REQ-402: the alert rule table routes each alert by role. A hot visitor reaches the Admins and the customer service and
-- Sales staff on duty, not Fleet; a test account never gets one; the same alert raised twice is sent once.
select test.mk_user('r402_admin', 'admin');
select test.mk_user('r402_sales', 'va', 'sales');
select test.mk_user('r402_fleet', 'va', 'fleet');
select test.mk_user('r402_test_sales', 'va', 'sales');
update users set email = 'delivered+verify-r402-sales@resend.dev' where id = test.id('r402_test_sales');
insert into chat_staff_prefs (user_id, last_seen_at) values (test.id('r402_sales'), now()), (test.id('r402_fleet'), now()), (test.id('r402_test_sales'), now())
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at;
select test.eq('REQ-402: a hot visitor goes to the Admin and the Sales person on duty, never Fleet or a test account',
  (select string_agg(w, ' ' order by w) from (
     select case u.user_id when test.id('r402_admin') then 'admin' when test.id('r402_sales') then 'sales'
                           when test.id('r402_fleet') then 'fleet' when test.id('r402_test_sales') then 'test' end w
       from app.staff_alert_users('staff_hot_visitor', '{}'::jsonb) u
      where u.user_id in (test.id('r402_admin'), test.id('r402_sales'), test.id('r402_fleet'), test.id('r402_test_sales'))) x),
  'admin sales');
select app.staff_alert('staff_hot_visitor', 'visitor', test.id('r402_visit'), 'r402', 'Hot visitor', 'Viewed 6 cars');
select app.staff_alert('staff_hot_visitor', 'visitor', test.id('r402_visit'), 'r402', 'Hot visitor', 'Viewed 6 cars');
select test.eq('REQ-402: the same alert raised twice is one event',
  (select count(*)::int from app_events e where e.code like 'staff_alert_%' and e.payload ->> 'kind' = 'staff_hot_visitor:r402'), 1);
