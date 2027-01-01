-- 99: R50 hotfix 2, comms (5090). Texts recover by themselves once Quo has credits again: the "Sign-in codes by text"
-- check clears when any text goes through Quo after the failures; a sign-in code refused for credits pauses the texts
-- and one that goes ends the pause; while paused a due text waits for the probe (up to text_retry_paused_minutes) and
-- goes once the probe went. Fixtures start with "zrh2"; every number is a 555 number.
select test.suite('99 r50 hotfix 2: texts recover after Quo credits return (5090)');

select test.mk_renter('zrh2_rita');
create temp table zrh2_t as select (app.phone_thread_for('+16475550188')).id as thread_id;
update phone_threads set renter_id = test.id('renter:zrh2_rita') where id = (select thread_id from zrh2_t);
-- the earlier suites' texts out of the way, the provider state clean
create temp table zrh2_others as select id, send_after from phone_outbox where status = 'queued';
update phone_outbox o set send_after = timestamptz '2035-01-01' from zrh2_others x where x.id = o.id;
update phone_provider_state set quo_failed_at = null, quo_ok_at = null, quo_probe_at = null, quo_error = null where id;
update program_settings set text_stale_minutes = 120, text_retry_paused_minutes = 30 where true;

create or replace function test.zrh2_text(p_label text, p_age interval default '0 minutes') returns uuid language plpgsql as $$
declare v uuid := test.id('zrh2-text:' || p_label);
begin
  insert into phone_outbox (id, thread_id, to_number, body, kind, renter_id, dedupe_key)
  values (v, (select thread_id from zrh2_t), '+16475550188', 'ZRH2 text ' || p_label, 'booking', test.id('renter:zrh2_rita'), 'zrh2:' || p_label);
  update phone_outbox set status = 'queued', send_after = now() - p_age, created_at = now() - p_age, locked_at = null where id = v;
  return v;
end $$;
create or replace function test.zrh2_status(p_label text) returns text language sql as $$
  select status || '|' || coalesce(status_reason, '') from phone_outbox where id = test.id('zrh2-text:' || p_label) $$;
create or replace function test.zrh2_claimed(p jsonb) returns text language sql as $$
  select coalesce(string_agg(replace(x ->> 'body', 'ZRH2 text ', ''), ',' order by x ->> 'body'), '') from jsonb_array_elements(coalesce(p -> 'texts', '[]'::jsonb)) x
   where x ->> 'body' like 'ZRH2 text %' $$;
-- a sign-in code the site asked for (status sending), then Quo's answer for it
create or replace function test.zrh2_code(p_label text, p_ok boolean, p_error text default null) returns jsonb language plpgsql as $$
begin
  insert into app.auth_sms_log (id, phone, status) values (test.id('zrh2-code:' || p_label), '+16475550189', 'sending');
  return app.server_auth_sms_result(jsonb_build_object('log_id', test.id('zrh2-code:' || p_label), 'ok', p_ok, 'error', p_error, 'quo_id', case when p_ok then 'zrh2-' || p_label end));
end $$;

-- ================================================================ 1. the sign-in check follows any text that went
delete from app.auth_sms_log where true;
insert into app.auth_sms_log (phone, status, reason, created_at)
select '+16475550' || (190 + g), 'failed', 'Quo 402: The organization does not have enough prepaid credits to send the message', now() - make_interval(secs => g / 1000.0)
  from generate_series(1, 3) g;
select test.eq('3 sign-in codes refused for credits: failing, the sign-in page puts the password first',
  (app.sms_signin_failing() ->> 'failing') || '/' || (public.server_email_capped() ->> 'sms_ok'), 'true/false');
select app.uptime_internal(now());
select test.eq('...and the site check says so', (select status <> 'ok' from uptime_checks where key = 'sms_signin'), true);

-- the credits are back: a booking text goes through Quo (no new sign-in code was asked for)
select test.zrh2_text('booking');
select test.eq('a due text is claimed', test.zrh2_claimed(app.server_phone_due(20)), 'booking');
select app.server_phone_sent(jsonb_build_object('id', test.id('zrh2-text:booking'), 'ok', true, 'quo_id', 'zrh2-quo-booking'));
select test.eq('a text that went after the failures: sign-in texts work again, the page offers codes again',
  (app.sms_signin_failing() ->> 'failing') || '/' || (public.server_email_capped() ->> 'sms_ok'), 'false/true');
select app.uptime_internal(now());
select test.eq('...and the site check is green on its next round (it no longer repeats the old failures)', (select status from uptime_checks where key = 'sms_signin'), 'ok');
select test.ok('the newest failure is still named for the record', app.sms_signin_failing() ->> 'last_failed_at' is not null and app.sms_signin_failing() ->> 'last_sent_at' is not null);

-- ================================================================ 2. sign-in codes pause and resume the texts
select test.zrh2_code('refused', false, 'Quo 402: The organization does not have enough prepaid credits to send the message');
select test.ok('a sign-in code refused for credits pauses the texts', app.quo_paused());
select test.eq('the refusal is kept with the pause', (select quo_error from phone_provider_state where id) like 'Quo 402:%', true);
select test.zrh2_code('bad_number', false, 'Quo 400: invalid number');
select test.ok('a refusal that is not the account''s changes nothing (still paused, no new error)', app.quo_paused() and (select quo_error from phone_provider_state where id) like 'Quo 402:%');
select test.zrh2_code('went', true);
select test.ok('a sign-in code that goes ends the pause', not app.quo_paused());

-- ================================================================ 3. while paused a due text waits, then goes once the probe went
select test.zrh2_text('refused');
select test.eq('not paused: the text is claimed', test.zrh2_claimed(app.server_phone_due(20)), 'refused');
select app.server_phone_sent(jsonb_build_object('id', test.id('zrh2-text:refused'), 'ok', false, 'error', 'Quo 402: insufficient prepaid credits', 'permanent', true));
select test.ok('a booking text refused for credits pauses the texts and falls back itself', app.quo_paused() and test.zrh2_status('refused') like 'failed|not sent: fell back to email%');
update phone_provider_state set quo_probe_at = now() where id;
select test.zrh2_text('young');
select test.zrh2_text('old', '31 minutes');
create temp table zrh2_due1 as select app.server_phone_due(20) as r;
select test.eq('paused, no probe due: nothing is claimed', (select test.zrh2_claimed(r) || '|' || (r ->> 'paused') from zrh2_due1), '|true');
select test.eq('the young text waits for the credits (not emailed)', test.zrh2_status('young'), 'queued|');
select test.ok('the text that waited 30 minutes fell back to email', test.zrh2_status('old') like 'skipped|not sent: fell back to email%');

-- the probe is due: the oldest waiting text is tried, it goes, the pause ends, the rest go on the next run
select test.zrh2_text('second');
update phone_outbox set send_after = now() - interval '5 minutes', created_at = now() - interval '5 minutes' where id = test.id('zrh2-text:young');
update phone_provider_state set quo_probe_at = now() - interval '31 minutes' where id;
create temp table zrh2_due2 as select app.server_phone_due(20) as r;
select test.eq('the probe takes the oldest waiting text only', (select test.zrh2_claimed(r) || '|' || (r ->> 'probe') from zrh2_due2), 'young|true');
select app.server_phone_sent(jsonb_build_object('id', test.id('zrh2-text:young'), 'ok', true, 'quo_id', 'zrh2-quo-young'));
select test.ok('the probe went: the pause ends', not app.quo_paused());
select test.eq('the text that waited goes on the next run', test.zrh2_claimed(app.server_phone_due(20)), 'second');
select test.eq('the probe was sent as a text, not emailed', test.zrh2_status('young'), 'sent|');

-- ================================================================ 4. access
select test.ok('the new functions are not open to browsers',
  not has_function_privilege('anon', 'app.quo_last_sent(timestamptz)', 'execute') and not has_function_privilege('authenticated', 'app.quo_last_sent(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app.server_auth_sms_result(jsonb)', 'execute') and has_function_privilege('service_role', 'app.server_auth_sms_result(jsonb)', 'execute'));

-- ================================================================ 5. phone alerts never switch themselves off (REQ-295, 3113, 5640)
-- A device stays on through a save again, a refused delivery and the push service dropping it (the browser subscribes again
-- by itself); only the person's own Turn off keeps it off.
create or replace function test.zrh2_uid() returns uuid language sql as $$ select user_id from renters where id = test.id('renter:zrh2_rita') $$;
create or replace function test.zrh2_push(p_ep text, p_auto boolean default false) returns jsonb language sql as $$
  select app.push_subscribe(test.zrh2_uid(), jsonb_build_object('endpoint', 'https://push.example.test/zrh2-' || p_ep,
    'p256dh', repeat('B', 87), 'auth', repeat('a', 22), 'portal', 'renter', 'device', 'Phone', 'auto', p_auto)) $$;
create or replace function test.zrh2_push_answer(p_ep text, p_outcome text) returns jsonb language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into push_outbox (id, subscription_id, user_id, code, title, status, attempts, locked_at)
  select v, s.id, s.user_id, 'zrh2_push', 'ZRH2', 'sending', 1, now() from push_subscriptions s where s.endpoint = 'https://push.example.test/zrh2-' || p_ep;
  return app.server_push_result(jsonb_build_object('results', jsonb_build_array(jsonb_build_object('id', v, 'outcome', p_outcome, 'error', 'zrh2 ' || p_outcome))));
end $$;
create or replace function test.zrh2_push_on(p_ep text) returns boolean language sql as $$
  select exists (select 1 from push_subscriptions where endpoint = 'https://push.example.test/zrh2-' || p_ep and user_id = test.zrh2_uid()) $$;

select test.zrh2_push('one');
select test.zrh2_push('one');
select test.eq('alerts: turning them on again on the same phone keeps one device, still on',
  (select count(*)::int from push_subscriptions where endpoint = 'https://push.example.test/zrh2-one'), 1);
select test.zrh2_push_answer('one', 'refused');
select test.ok('alerts: a refused delivery is logged and the device stays on',
  test.zrh2_push_on('one') and (select last_error from push_subscriptions where endpoint = 'https://push.example.test/zrh2-one') = 'zrh2 refused');
select test.zrh2_push_answer('one', 'sent');
select test.eq('alerts: a delivery that goes clears the refusals', (select refusals from push_subscriptions where endpoint = 'https://push.example.test/zrh2-one'), 0);
select test.zrh2_push_answer('one', 'gone');
select test.eq('alerts: a device the push service dropped is recorded as expired, not turned off',
  (select reason from push_lost where endpoint = 'https://push.example.test/zrh2-one' order by at desc, id desc limit 1), 'expired');
select test.zrh2_push('one', true);
select test.ok('alerts: the browser turns them back on by itself after the push service dropped it', test.zrh2_push_on('one'));
select app.push_unsubscribe(test.zrh2_uid(), jsonb_build_object('endpoint', 'https://push.example.test/zrh2-one'));
select test.ok('alerts: after the person''s own Turn off the browser does not turn them back on',
  coalesce((test.zrh2_push('one', true) ->> 'auto_refused')::boolean, false) and not test.zrh2_push_on('one'));
select test.zrh2_push('one');
select test.ok('alerts: the person turns them on again themselves', test.zrh2_push_on('one'));
select app.push_unsubscribe(test.zrh2_uid(), jsonb_build_object('endpoint', 'https://push.example.test/zrh2-one', 'signout', true));
select test.zrh2_push('one', true);
select test.ok('alerts: signing out and in again on the same phone turns them back on by itself (5103)', test.zrh2_push_on('one'));

-- REQ-1392 (7718): alerts on a shared phone
select test.mk_renter('zrh2_sam');
create or replace function test.zrh2_wait(p_title text, p_after timestamptz, p_made timestamptz default now()) returns void language sql as $$
  insert into push_outbox (subscription_id, user_id, code, title, send_after, created_at)
  select id, user_id, 'zrh2_push', p_title, p_after, p_made from push_subscriptions where endpoint = 'https://push.example.test/zrh2-one' $$;
select test.zrh2_wait('ZRH2 snoozed long', now() + interval '1 hour', now() - interval '4 days');
select test.zrh2_wait('ZRH2 long due', now() - interval '4 days', now() - interval '5 days');
select app.server_push_due(1, array['none']);
select test.eq('alerts: one held for later waits for its time; one due 4 days ago is stale',
  (select string_agg(title || ' ' || status, ', ' order by title) from push_outbox where title like 'ZRH2 %long%'), 'ZRH2 long due failed, ZRH2 snoozed long queued');
select app.push_subscribe((select user_id from renters where id = test.id('renter:zrh2_sam')), jsonb_build_object('endpoint', 'https://push.example.test/zrh2-one',
  'p256dh', repeat('B', 87), 'auth', repeat('a', 22), 'portal', 'renter', 'device', 'Phone'));
select test.ok('alerts: a shared phone',
  not test.zrh2_push_on('one') and not exists (select 1 from push_outbox where title like 'ZRH2 %' and status in ('queued', 'sending')));
delete from push_subscriptions where endpoint like 'https://push.example.test/zrh2-%';
-- ================================================================ REQ-1228 (7336): staff texts are never sent late; the pause is named
select test.mk_user('zrh2_rep', 'admin');
create or replace function test.zrh2_staff(p_label text, p_age interval, p_by boolean) returns uuid language plpgsql as $$
declare v uuid := test.zrh2_text(p_label, p_age);
begin
  update phone_outbox set kind = 'staff', sent_by = case when p_by then test.id('zrh2_rep') end where id = v;
  return v;
end $$;
update phone_outbox set status = 'skipped', locked_at = null where dedupe_key like 'zrh2:%' and status in ('queued', 'sending');
-- not paused: an automatic staff text past text_stale_minutes is skipped, one a person wrote falls back to email, a fresh one goes
select test.zrh2_staff('alert_old', '3 hours', false);
select test.zrh2_staff('rep_old', '3 hours', true);
select test.zrh2_staff('alert_new', '10 minutes', false);
create temp table zrh2_due3 as select app.server_phone_due(20) as r;
select test.eq('not paused: only the fresh staff text is claimed', (select test.zrh2_claimed(r) from zrh2_due3), 'alert_new');
select test.ok('an automatic staff text that waited past text_stale_minutes is skipped, never sent late', test.zrh2_status('alert_old') like 'skipped|not sent: stale%');
select test.ok('a staff text a person wrote that waited too long goes by email instead', test.zrh2_status('rep_old') like 'skipped|not sent: fell back to email%');
-- paused: after text_retry_paused_minutes a person's text falls back to email, an agent's or an automatic one is skipped
-- (live Dec 20: agents had queued up to 12 texts to one customer; none may go late, by text or by email); a young one waits
update phone_provider_state set quo_failed_at = now(), quo_error = 'Quo 402: insufficient prepaid credits', quo_probe_at = now() where id;
select test.mk_user('zrh2_agent', 'renter');
update users set email = 'zrh2-agent@agents.invalid' where id = test.id('zrh2_agent');
select test.zrh2_staff('rep_wait', '45 minutes', true);
select test.zrh2_staff('alert_wait', '45 minutes', false);
select test.zrh2_staff('agent_wait', '45 minutes', false);
update phone_outbox set sent_by = test.id('zrh2_agent') where id = test.id('zrh2-text:agent_wait');
select test.zrh2_staff('alert_young', '10 minutes', false);
select app.server_phone_due(20);
select test.ok('paused: a person''s staff text falls back to email after text_retry_paused_minutes', test.zrh2_status('rep_wait') like 'skipped|not sent: fell back to email%');
select test.ok('paused: an agent''s text that waited is skipped, not emailed', test.zrh2_status('agent_wait') like 'skipped|not sent: stale%');
select test.ok('paused: an automatic staff text that waited is skipped', test.zrh2_status('alert_wait') like 'skipped|not sent: stale%');
select test.eq('paused: a young staff text waits for the credits', test.zrh2_status('alert_young'), 'queued|');
-- five texts an hour and a half past due: the backlog signal the self-heal engine would restart the website for
select test.zrh2_text('bl' || g, '90 minutes') from generate_series(1, 5) g;
select app.uptime_internal();
select test.ok('paused: the site check "Texts: Quo account" fails with the reason',
  (select status = 'failing' and last_detail like 'Quo refuses every text since%Quo 402%' from uptime_checks where key = 'quo_credits'));
-- 7337: "since" is the start of the outage, not the latest refused probe
update uptime_checks set failing_since = timestamptz '2026-12-01 10:00 America/Toronto' where key = 'quo_credits';
select app.uptime_internal();
select test.ok('paused: the check says when the outage started',
  (select last_detail like 'Quo refuses every text since Dec 01 10:00:%' from uptime_checks where key = 'quo_credits'));
select test.ok('paused: the self-heal engine has no texts backlog signal (it cannot add credits)',
  not exists (select 1 from app.heal_signals() x where x.key in ('phone_outbox_backlog', 'quo_credits')));
update phone_provider_state set quo_ok_at = now() where id;
select test.ok('not paused: the backlog signal is back (the test above is not empty)', exists (select 1 from app.heal_signals() x where x.key = 'phone_outbox_backlog'));
select app.uptime_internal();
select test.eq('credits back: the check is ok again', (select status from uptime_checks where key = 'quo_credits'), 'ok');
select test.ok('the new functions are not open to browsers', not has_function_privilege('authenticated', 'app.texts_settle_staff(timestamptz)', 'execute')
  and not has_function_privilege('anon', 'app.quo_credits_detail(timestamptz)', 'execute'));
update phone_outbox set status = 'skipped', locked_at = null where dedupe_key like 'zrh2:%' and status in ('queued', 'sending');

-- ================================================================ REQ-1133 (6745): App alerts instead of texts and emails
-- a renter with the store app on a phone switches it on: a notice the app alerts is not emailed; a locked one is; a notice
-- with no push topic is; without the app nothing changes
select test.mk_renter('zrh2_appy');
create temp table zrh2_appy as select test.id('zrh2_appy') as uid;
insert into push_subscriptions (user_id, kind, platform, endpoint, portal, device)
values ((select uid from zrh2_appy), 'fcm', 'ios', 'fcm:zrh2-appy-token-0123456789', 'renter', 'iPhone');
create or replace function test.zrh2_mail(p_code text) returns text language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into notification_outbox (id, code, category, priority, audience, recipient_user_id, to_address, payload, dedupe_key, channel)
  select v, c.code, c.category, c.priority, 'renter', (select uid from zrh2_appy), 'zrh2_appy@example.test', '{}'::jsonb, 'zrh2-appy:' || p_code || ':' || v, 'email'
    from notification_catalogue c where c.code = p_code;
  return (select status from notification_outbox where id = v);
end $$;
select test.eq('the switch starts off: the page says so and sees the phone app',
  (select (s -> 'profile' ->> 'app_instead') || '/' || (s -> 'channels' -> 'push' ->> 'app') from public.server_notify_prefs((select uid from zrh2_appy)) s), 'false/1');
select test.eq('switch off: a rewards notice is emailed as before', test.zrh2_mail('renter_rewards_points'), 'queued');
select test.eq('switched on from the page', (public.server_notify_prefs_save((select uid from zrh2_appy), '{"app_instead": true}'::jsonb) -> 'profile' ->> 'app_instead'), 'true');
select test.eq('on: the app alert carries a rewards notice, no email', test.zrh2_mail('renter_rewards_points'), 'suppressed');
select test.eq('on: a sign-in link (locked) is still emailed', test.zrh2_mail('account_sign_in_link'), 'queued');
select test.eq('on: an Admin''s own message is still emailed, the app alert comes with it (7676, REQ-1379)', test.zrh2_mail('staff_admin_message'), 'queued');
select test.ok('on: a notice with no push topic is never covered (summaries, codes)', not app.notify_app_covers((select uid from zrh2_appy), 'notify_summary'));
-- REQ-1364 (7768): Apple refusing the app's alerts fails the site check, and the first alert that goes closes it
delete from push_outbox;
insert into push_outbox (subscription_id, user_id, code, title, status, attempts, send_after, last_error, created_at)
select id, user_id, 'test', 'Test', 'failed', 5, now() - interval '20 minutes', '401 THIRD_PARTY_AUTH_ERROR: Request is missing', now() - interval '1 hour' from push_subscriptions where endpoint = 'fcm:zrh2-appy-token-0123456789';
select app.uptime_internal();
select test.ok('refused app alerts: the check fails with the answer', (select status = 'failing' and last_detail like '%401 THIRD_PARTY_AUTH_ERROR' from uptime_checks where key = 'app_alerts'));
select test.ok('refused app alerts: an open alarm, and no restart by the self-heal engine', exists (select 1 from site_alerts where check_key = 'app_alerts' and resolved_at is null)
  and not exists (select 1 from app.heal_signals() x where x.key = 'app_alerts'));
update push_outbox set status = 'skipped';
select test.ok('a refused alert that was read since does not close it', app.app_alerts_refused() is not null);
update push_outbox set status = 'failed', last_error = '503 UNAVAILABLE: later';
select test.ok('an outage at Firebase is not a refusal', app.app_alerts_refused() is null);
update push_outbox set last_error = 'Firebase sign-in refused (400 invalid_grant)';
select test.ok('a refused service account is', app.app_alerts_refused() like '%Firebase sign-in refused (400)');
insert into push_outbox (subscription_id, user_id, code, title, status, attempts, sent_at) select id, user_id, 'test', 'Test', 'sent', 1, now() from push_subscriptions where endpoint = 'fcm:zrh2-appy-token-0123456789';
select app.uptime_internal();
select test.eq('an alert that went closes it', (select status from uptime_checks where key = 'app_alerts'), 'ok');
delete from push_subscriptions where endpoint = 'fcm:zrh2-appy-token-0123456789';
select test.eq('no app on a phone: the email goes even with the switch on', test.zrh2_mail('renter_rewards_points'), 'queued');
select test.eq('turning one email back on ends "instead"',
  (public.server_notify_prefs_save((select uid from zrh2_appy), '{"type": "rewards", "channel": "email", "on": true}'::jsonb) -> 'profile' ->> 'app_instead'), 'false');
select test.eq('every renter and staff notice a person acts on has a push topic (codes, confirm and invite links, summaries, marketing, insurer and applicant mail aside)',
  (select count(*) from notification_catalogue where in_catalogue and push_topic is null and category = 'transactional'
     and audience in ('renter', 'owner', 'partner', 'staff_field', 'staff_va_cs', 'staff_va_finance', 'staff_va_fleet', 'staff_va_sales', 'staff_admin')
     and code !~ '(code|sign_in_link|password_reset|digest|summary|_weekly|staff_alert_|transcript|auto_reply|account_created|lead_welcome|text_fell_back|game_code|contact_confirm|email_confirm|partner_invite)'), 0::bigint);
select test.ok('an alert may open the pages REQ-1339 and REQ-1340 added (7570, REQ-1088)',
  position('^/admin/send-to-sign$' in pg_get_functiondef('app.alert_routes()'::regprocedure)) > 0 and position('^/admin/supplier-quotes$' in pg_get_functiondef('app.alert_routes()'::regprocedure)) > 0);
delete from notification_outbox where dedupe_key like 'zrh2-appy:%';
delete from notify_prefs where subject_id = (select uid from zrh2_appy);
delete from notify_profiles where subject_id = (select uid from zrh2_appy);

delete from push_lost where endpoint like 'https://push.example.test/zrh2-%';

-- ================================================================ REQ-1471 (7884): texts to a staff member that never arrive
select test.mk_user('zrh2_field', 'field');
update users set phone = '+16475550177' where id = test.id('zrh2_field');
create function test.zrh2_fate(p_number text, p_status text) returns void language sql as $$
  insert into phone_activity (thread_id, kind, direction, status, started_at) values ((app.phone_thread_for(p_number)).id, 'text', 'out', p_status, clock_timestamp()) $$;
create function test.zrh2_dead() returns text language sql volatile as $$
  select coalesce(string_agg(status::text, ',' order by created_at), 'none') from tasks where task_type = 'staff_phone_dead' and related_id = test.id('zrh2_field') $$;
delete from phone_activity where status = 'delivered' and started_at > now() - interval '1 minute';
select test.zrh2_fate('+16475550177', 'undelivered') from generate_series(1, 3);
select test.eq('REQ-1471: nothing arrives anywhere: the number is not at fault', test.zrh2_dead(), 'none');
select test.zrh2_fate('+16475550188', 'delivered');
select test.zrh2_fate('+16475550177', 'undelivered') from generate_series(1, 3);
select test.zrh2_fate('+16475550188', 'delivered');
select test.zrh2_fate('+16475550177', 'undelivered') from generate_series(1, 2);
select test.eq('REQ-1471: three in a row lost while others arrive: one Admin To do, however many follow', test.zrh2_dead(), 'open');
update users set phone = '+16475550176' where id = test.id('zrh2_field');
select test.eq('REQ-1471: a new number closes it', test.zrh2_dead(), 'done');
update users set phone = '+16475550177' where id = test.id('zrh2_field');
select app.staff_phone_check(test.id('zrh2_field'));
select test.eq('REQ-1471: back on the old number it is raised again', test.zrh2_dead(), 'done,open');
select test.zrh2_fate('+16475550177', 'delivered');
select test.eq('REQ-1471: a text that arrives closes it', test.zrh2_dead(), 'done,done');
select public.server_phone_event(jsonb_build_object('type', 'message.undelivered', 'direction', 'out', 'quo_id', 'zrh2-dead', 'their_number', '+16475550177', 'status', 'undelivered', 'error_code', '30005', 'text', 'x'));
select test.eq('REQ-1471: a number that does not exist: one text is enough, as no other is sent', test.zrh2_dead(), 'done,done,open');
update phone_threads set opted_out_at = null, opt_out_source = null where number = '+16475550177';
select test.ok('REQ-1471: the check is the server''s only', not has_function_privilege('authenticated', 'app.staff_phone_check(uuid)', 'execute'));
-- REQ-1498 (7904): an Admin corrects the number, which closes the alert; the old number signs in no more
select test.mk_user('zrh2_boss', 'admin'); select test.mk_user('zrh2_boss2', 'admin'); select test.mk_user('zrh2_va', 'va', 'cs');
create function test.zrh2_set(p_by text, p_who text, p_phone text, p_reason text default 'The old number is dead') returns text language plpgsql as $$
begin
  perform app.door(test.id(p_by), 'aal2', 'admin_do', 'staff_phone_set', jsonb_build_object('user_id', test.id(p_who), 'phone', p_phone, 'reason', p_reason));
  return 'ok';
exception when others then return sqlstate; end $$;
update users set phone_verified_at = now() where id = test.id('zrh2_field');
select test.eq('REQ-1498: staff who are no Admin change nobody''s number', test.zrh2_set('zrh2_va', 'zrh2_field', '6475550174'), '42501');
select test.eq('REQ-1498: an Admin''s number is changed by that Admin alone', test.zrh2_set('zrh2_boss', 'zrh2_boss2', '6475550174'), '42501');
select test.eq('REQ-1498: a renter is not on the staff list', test.zrh2_set('zrh2_boss', 'zrh2_rita', '6475550174'), 'P0002');
select test.eq('REQ-1498: the reason is needed', test.zrh2_set('zrh2_boss', 'zrh2_field', '6475550174', ''), '22023');
update users set phone = '+16475550173' where id = test.id('zrh2_va');
select test.eq('REQ-1498: not another staff member''s number', test.zrh2_set('zrh2_boss', 'zrh2_field', '6475550173'), '23505');
select test.ok('REQ-1498: a refusal changes nothing', (select phone = '+16475550177' and phone_verified_at is not null from users where id = test.id('zrh2_field')));
select test.eq('REQ-1498: an Admin corrects it', test.zrh2_set('zrh2_boss', 'zrh2_field', '(647) 555-0174'), 'ok');
select test.ok('REQ-1498: the new number is on the account, not marked verified', (select phone = '+16475550174' and phone_verified_at is null from users where id = test.id('zrh2_field')));
select test.eq('REQ-1498: the alert closes by itself', test.zrh2_dead(), 'done,done,done');
select test.ok('REQ-1498: the log has who, before, after and why', exists (select 1 from audit_log where action = 'staff_phone_set' and entity_id = test.id('zrh2_field')::text
  and actor_user_id = test.id('zrh2_boss') and before ->> 'phone' = '+16475550177' and after ->> 'phone' = '+16475550174' and after ->> 'reason' = 'The old number is dead'));
select test.ok('REQ-1498: the person is emailed, with the last four digits only', exists (select 1 from app_events where code = 'staff_admin_message' and entity_id = test.id('zrh2_field')
  and payload ->> 'message_text' like '%ending 0177 to the one ending 0174%'));
select test.ok('REQ-1498: an agent''s key is refused', pg_get_functiondef('app.agent_guard_pre7313(text,text,boolean)'::regprocedure) like '%''set_staff_phone''%');
-- the sign-in service's own copy, on the account and on one merged into it (a stand-in for Supabase Auth's tables)
create table auth.users (id uuid primary key, phone text, phone_confirmed_at timestamptz, phone_change text default '', phone_change_token text default '');
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid);
select test.mk_user('zrh2_twin', 'renter');
update users set merged_into = test.id('zrh2_field') where id = test.id('zrh2_twin');
insert into auth.users (id) select test.id(x) from unnest(array['zrh2_field', 'zrh2_twin']) x;
update auth.users set phone = '16475550174', phone_confirmed_at = now() where id = test.id('zrh2_twin');
insert into auth.sessions (user_id) values (test.id('zrh2_field')), (test.id('zrh2_boss'));
select test.eq('REQ-1498: changed again', test.zrh2_set('zrh2_boss', 'zrh2_field', '6475550172'), 'ok');
select test.ok('REQ-1498: the old number opens the account no more, and its open sessions end; nobody else''s do',
  not exists (select 1 from auth.users where id in (test.id('zrh2_field'), test.id('zrh2_twin')) and phone is not null)
  and (select array_agg(user_id) = array[test.id('zrh2_boss')] from auth.sessions where user_id in (test.id('zrh2_field'), test.id('zrh2_boss'))));
drop table auth.users, auth.sessions;
update users set phone = '+16475550177' where id = test.id('zrh2_field');
delete from tasks where task_type = 'staff_phone_dead' and related_id = test.id('zrh2_field');

-- REQ-1459 follow-up (7884): the pauses between texts are for renters and leads, never for an active staff member's number
create function test.zrh2_staff(p_number text) returns text language sql volatile as $$
  select app.staff_number(p_number)::text || '/' || (public.server_message_facts(jsonb_build_object('to', p_number)) ->> 'staff') $$;
select test.eq('REQ-1459: the phone of an active staff account is staff', test.zrh2_staff('+16475550177'), 'true/true');
update renters set mobile = '+16475550186' where id = test.id('renter:zrh2_rita');
select test.eq('REQ-1459: a renter is not', test.zrh2_staff('+16475550186'), 'false/false');
select test.eq('REQ-1459: an unknown number is not', test.zrh2_staff('+16475550175'), 'false/false');
update renters set mobile = '+16475550177' where id = test.id('renter:zrh2_rita');
select test.eq('REQ-1459: a number that a renter has too is a renter''s', test.zrh2_staff('+16475550177'), 'false/false');
update renters set mobile = '+16475550186' where id = test.id('renter:zrh2_rita');
update users set phone = '+16475550177' where id = (select user_id from renters where id = test.id('renter:zrh2_rita'));
select test.eq('REQ-1459: nor one that a renter''s account has', test.zrh2_staff('+16475550177'), 'false/false');
update users set phone = null where id = (select user_id from renters where id = test.id('renter:zrh2_rita'));
insert into drivers (renter_id, full_name, mobile) values (test.id('renter:zrh2_rita'), 'Zrh Driver', '+16475550177');
select test.eq('REQ-1459: nor one of a driver', test.zrh2_staff('+16475550177'), 'false/false');
delete from drivers where full_name = 'Zrh Driver';
insert into leads (kind, name, phone) values ('contact', 'Zrh Lead', '+16475550177');
select test.eq('REQ-1459: nor one of a lead', test.zrh2_staff('+16475550177'), 'false/false');
delete from leads where name = 'Zrh Lead';
select test.eq('REQ-1459: without them it is staff again', test.zrh2_staff('+16475550177'), 'true/true');
select test.eq('REQ-1459: a message about a booking is a customer''s, whoever rents',
  public.server_message_facts('{"to": "+16475550177", "booking": "CC-1"}') ->> 'staff', 'false');
update staff_profiles set is_active = false where user_id = test.id('zrh2_field');
select test.eq('REQ-1459: somebody who left is not staff', test.zrh2_staff('+16475550177'), 'false/false');
select test.ok('REQ-1459: the check is the server''s only', not has_function_privilege('authenticated', 'app.staff_number(text)', 'execute'));

update phone_provider_state set quo_failed_at = null, quo_ok_at = null, quo_probe_at = null, quo_error = null where id;
update phone_outbox o set send_after = x.send_after from zrh2_others x where x.id = o.id and o.status = 'queued';
delete from app.auth_sms_log where phone like '+1647555019%' or phone = '+16475550189';
