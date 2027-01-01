-- 99: staff extensions (migrations 5521, 5961, 7050, 7905; REQ-543, REQ-544, REQ-545, REQ-547, REQ-729, REQ-1499). Every active staff member holds an
-- extension at once; a leaver frees it for the next hire; a call for an extension rings only that person, else the blanket
-- greeting and a voicemail, never another leg; staff are told how callers reach them once the Quo option is set.
-- Fixtures "se43". No number is bought and nothing is sent to Twilio.
select test.suite('99 req543 staff extensions: given at once, reused, one greeting, voicemail, no fallback');

select test.mk_user('se43_admin', 'admin');
select test.mk_user('se43_sales', 'va', 'sales');
select test.mk_user('se43_cs', 'va', 'cs');
create function pg_temp.dr(p_user text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb language sql as
$$ select public.door(test.id(p_user), 'aal2', p_call, p_name, p) $$;
create function pg_temp.ext(p_user text) returns text language sql as $$ select extension from staff_phone_lines where user_id = test.id(p_user) $$;
update program_settings set phone_browser_calls = true, phone_ext_key = null where id = (app.settings()).id;

-- ================================================================ 1. given at once, reused when someone leaves (REQ-545)
select test.ok('a new staff member holds an extension at once, from 10', pg_temp.ext('se43_sales')::int >= 10);
select test.ok('each one is their own', pg_temp.ext('se43_sales') <> pg_temp.ext('se43_cs'));
select test.eq('the person sees it on their profile', pg_temp.dr('se43_sales', 'va_read', 'my_line') ->> 'extension', pg_temp.ext('se43_sales'));
select test.eq('no Quo option yet: nobody is told a menu that does not exist', (select count(*) from app_events where payload ->> 'rule' = 'staff_line_ready' and entity_id = test.id('se43_sales')), 0::bigint);
create temp table se43_freed as select pg_temp.ext('se43_cs') as ext;
update users set status = 'suspended' where id = test.id('se43_cs');
select test.eq('a leaver frees their extension', (select count(*) from staff_phone_lines where user_id = test.id('se43_cs')), 0::bigint);
select test.mk_user('se43_hire', 'va', 'sales');
select test.ok('the next hire gets a freed extension (the lowest free)', pg_temp.ext('se43_hire')::int <= (select ext::int from se43_freed));
select test.mk_user('se43_renter', 'renter');
select test.eq('a renter holds none', pg_temp.ext('se43_renter'), null::text);

-- ================================================================ 2. staff are told once the Quo option is set
update program_settings set phone_ext_key = '9' where id = (app.settings()).id;
select test.ok('setting the Quo option tells each holder how callers reach them',
  exists (select 1 from app_events where payload ->> 'rule' = 'staff_line_ready' and entity_id = test.id('se43_sales')
           and payload::text like '%press 9, then enter ' || pg_temp.ext('se43_sales') || '%'));
select test.ok('the profile says how callers reach it', pg_temp.dr('se43_sales', 'va_read', 'my_line') ->> 'how' like '%press 9, then enter ' || pg_temp.ext('se43_sales') || '%');
select test.ok('the voicemail script names the extension (REQ-547)', public.server_ext_script(test.id('se43_sales')) like '%press 9, then enter my extension, ' || pg_temp.ext('se43_sales') || '%');
select test.eq('the business number asks for an extension', public.server_ext_menu() ->> 'on', 'true');

-- ================================================================ 3. a call for an extension (REQ-543, REQ-544)
select test.eq('an extension nobody holds', public.server_ext_ring('{"ext": "9999"}') ->> 'found', 'false');
select test.eq('the leaver''s old extension reaches the hire or nobody, never the leaver',
  (select count(*) from staff_phone_lines where extension = (select ext from se43_freed) and user_id = test.id('se43_cs')), 0::bigint);
select test.eq('REQ-1499: not online: the portal and the app still ring, only that person''s', (select string_agg(x ->> 'identity', ',') from jsonb_array_elements(public.server_ext_ring(jsonb_build_object('ext', pg_temp.ext('se43_sales'))) -> 'ring') x),
  'staff_' || replace(test.id('se43_sales')::text, '-', ''));
update users set phone = '+447700900123' where id = test.id('se43_sales');
select test.eq('a phone abroad is not rung, and the profile says what to do', (public.server_ext_ring(jsonb_build_object('ext', pg_temp.ext('se43_sales'))) ->> 'phone' is null)
  || ' ' || (pg_temp.dr('se43_sales', 'va_read', 'my_line') ->> 'how' like '%Add a Canada or US phone number%'), 'true true');
update users set phone = '+14165550188' where id = test.id('se43_sales');
select test.eq('their own Canadian phone rings next, and the profile says so', (public.server_ext_ring(jsonb_build_object('ext', pg_temp.ext('se43_sales'), 'from', '+16475550143')) ->> 'phone')
  || ' ' || (pg_temp.dr('se43_sales', 'va_read', 'my_line') ->> 'how' like '%your phone ending 0188%'), '+14165550188 true');
select test.eq('never the phone that is calling', public.server_ext_ring(jsonb_build_object('ext', pg_temp.ext('se43_sales'), 'from', '+14165550188')) ->> 'phone', null::text);
select test.ok('the blanket greeting says their name and position',
  (select x ->> 'greeting' like '%' || app.staff_display_name(test.id('se43_sales')) || ', Sales at CarmaCars%' from (select public.server_ext_ring(jsonb_build_object('ext', pg_temp.ext('se43_sales'))) x) q));
select test.ok('no forward number anywhere: no second leg (REQ-544)', not (public.server_ext_ring(jsonb_build_object('ext', pg_temp.ext('se43_sales'))) ? 'forward_to'));
select test.eq('a person with an extension takes incoming calls whatever their role', (public.server_voice_presence(test.id('se43_sales'), '{"online": true}') ->> 'ring')::boolean, true);
select public.server_voice_presence(test.id('se43_hire'), '{"online": true}');
select test.eq('online: it rings only that person',
  (select string_agg(x ->> 'identity', ',') from jsonb_array_elements(public.server_ext_ring(jsonb_build_object('ext', pg_temp.ext('se43_sales'), 'from', '+16475550143')) -> 'ring') x),
  'staff_' || replace(test.id('se43_sales')::text, '-', ''));

-- ================================================================ 4. voicemail
select test.eq('the voicemail opens', public.server_ext_voicemail_start(jsonb_build_object('ext', pg_temp.ext('se43_sales'), 'from', '+16475550143', 'call_sid', 'CA' || repeat('4', 32))) ->> 'ok', 'true');
select test.eq('once a call', public.server_ext_voicemail_start(jsonb_build_object('ext', pg_temp.ext('se43_sales'), 'call_sid', 'CA' || repeat('4', 32))) ->> 'again', 'true');
select test.ok('the person gets the missed call alert', exists (select 1 from app_events where payload ->> 'rule' = 'staff_line_missed' and entity_id = test.id('se43_sales')
  and payload ->> 'alert_title' = 'Missed call on your extension ' || pg_temp.ext('se43_sales')));
select test.eq('the recording is kept', public.server_ext_voicemail_saved(jsonb_build_object('call_sid', 'CA' || repeat('4', 32), 'recording_sid', 'RE1', 'seconds', 12,
  'key', 'calls/voicemail/' || public.server_ext_voicemail_id('CA' || repeat('4', 32)) || '.mp3')) ->> 'ok', 'true');
select test.eq('the person lists it with its audio', pg_temp.dr('se43_sales', 'va_read', 'my_line') -> 'voicemails' -> 0 ->> 'has_audio', 'true');
select test.ok('they play it', public.server_voicemail_key(test.id('se43_sales'), public.server_ext_voicemail_id('CA' || repeat('4', 32))) like 'calls/voicemail/%');
select test.ok('an Admin plays it', public.server_voicemail_key(test.id('se43_admin'), public.server_ext_voicemail_id('CA' || repeat('4', 32))) like 'calls/voicemail/%');
select test.throws('a renter does not', $$select public.server_voicemail_key(test.id('se43_renter'), public.server_ext_voicemail_id('CA' || repeat('4', 32)))$$, '%Not your voicemail%');
select test.throws('another staff member does not', $$select public.server_voicemail_key(test.id('se43_hire'), public.server_ext_voicemail_id('CA' || repeat('4', 32)))$$, '%Not your voicemail%');

-- ================================================================ 4b. REQ-1499: a call that reaches voicemail with no phone ringing raises the site check
create function pg_temp.ev(p_sid text, p_kind text, p jsonb default '{}'::jsonb) returns jsonb language sql as
$$ select public.server_ext_event(jsonb_build_object('call_sid', 'CA' || repeat(p_sid, 32), 'kind', p_kind, 'ext', pg_temp.ext('se43_sales')) || p) $$;
create function pg_temp.check_now() returns text language plpgsql as
$$ begin perform app.uptime_internal(now()); return (select status from uptime_checks where key = 'staff_extensions'); end $$;
select test.eq('a call of an extension nobody holds is not kept', public.server_ext_event(jsonb_build_object('call_sid', 'CA' || repeat('a', 32), 'kind', 'start', 'ext', '9999')) ->> 'ok', 'false');
select pg_temp.ev('a', 'start'); select pg_temp.ev('a', 'ringing', '{"leg": "portal"}'); select pg_temp.ev('a', 'ring_end', '{"leg": "portal"}'); select pg_temp.ev('a', 'hung_up');
select test.eq('the caller hung up before any ring: no alarm', pg_temp.check_now(), 'ok');
update app.ext_calls set started_at = now() - interval '3 minutes' where call_sid = 'CA' || repeat('a', 32);
select pg_temp.ev('b', 'start'); select pg_temp.ev('b', 'ringing', '{"leg": "portal"}'); select pg_temp.ev('b', 'ring_end', '{"leg": "portal"}'); select pg_temp.ev('b', 'voicemail');
select test.eq('voicemail, and the ring ended at once (nothing rang): the check fails', pg_temp.check_now(), 'failing');
select test.ok('it names the extension, never the person or the caller', (select last_detail like '%no phone rang: extension ' || pg_temp.ext('se43_sales') || ' (%' and last_detail not like '%' || app.staff_display_name(test.id('se43_sales')) || '%' from uptime_checks where key = 'staff_extensions'));
select test.ok('the alarm waits for no second check, as the app alerts do', pg_get_functiondef('app.uptime_notify(timestamptz)'::regprocedure) like '%''app_alerts'', ''staff_extensions''%');
select test.eq('it stays open until something changes, not for a day', app.ext_calls_silent(now() + interval '20 days') is not null, true);
update app.ext_calls set had_phone = false where call_sid = 'CA' || repeat('b', 32);
select test.eq('a phone number on the account closes it', app.ext_calls_silent(), null::text);
update app.ext_calls set had_phone = true where call_sid = 'CA' || repeat('b', 32);
select test.ok('an open alarm at once, and no restart by the self-heal engine', exists (select 1 from site_alerts where check_key = 'staff_extensions' and resolved_at is null)
  and not exists (select 1 from app.heal_signals() x where x.key = 'staff_extensions'));
update app.ext_calls set started_at = now() - interval '2 minutes' where call_sid = 'CA' || repeat('b', 32);
select pg_temp.ev('c', 'start'); select pg_temp.ev('c', 'ringing', '{"leg": "phone"}');
update app.ext_calls set ringing_at = clock_timestamp() - interval '15 seconds' where call_sid = 'CA' || repeat('c', 32);
select pg_temp.ev('c', 'ring_end', '{"leg": "phone"}'); select pg_temp.ev('c', 'voicemail');
select test.eq('the next call rang their phone for 15 seconds, then voicemail: the check closes', pg_temp.check_now() || ' ' || (select rang_leg from app.ext_calls where call_sid = 'CA' || repeat('c', 32)), 'ok phone');
update app.ext_calls set started_at = now() - interval '1 minute' where call_sid = 'CA' || repeat('c', 32);
create temp table se43_ps as select phone_enabled, phone_record_calls from program_settings where id = (app.settings()).id;
update program_settings set phone_enabled = true, phone_record_calls = true where id = (app.settings()).id;
select public.server_phone_event(jsonb_build_object('event_id', 'se43-d', 'type', 'call.ringing', 'call_id', 'CA' || repeat('d', 32), 'quo_id', 'CA' || repeat('d', 32), 'direction', 'in', 'their_number', '+16475550143', 'status', 'ringing', 'at', now()));
select pg_temp.ev('d', 'start');
select pg_temp.ev('d', 'answered', '{"leg": "phone"}');
select test.eq('they press 1: the call is answered by that person, and the check stays closed', (pg_temp.ev('d', 'state') ->> 'answered') || ' ' || pg_temp.check_now()
  || ' ' || (select (sent_by = test.id('se43_sales'))::text from phone_activity where quo_id = 'CA' || repeat('d', 32)), 'true ok true');
delete from app.ext_calls where user_id = test.id('se43_sales');
update program_settings set phone_enabled = (select phone_enabled from se43_ps), phone_record_calls = (select phone_record_calls from se43_ps) where id = (app.settings()).id;

-- ================================================================ 5. Admin and privileges
select test.throws('Admin: an extension is 2 to 4 digits', $$select pg_temp.dr('se43_admin', 'admin_do', 'staff_line_set', jsonb_build_object('user_id', test.id('se43_sales'), 'extension', '7'))$$, '%2 to 4 digits%');
select test.eq('the browser roles cannot call the server functions',
  has_function_privilege('authenticated', 'public.server_ext_ring(jsonb)', 'execute') or has_function_privilege('anon', 'public.server_ext_voicemail_start(jsonb)', 'execute')
  or has_function_privilege('authenticated', 'public.server_voicemail_key(uuid, uuid)', 'execute') or has_function_privilege('authenticated', 'public.server_ext_event(jsonb)', 'execute')
  or has_table_privilege('authenticated', 'app.ext_calls', 'select'), false);
select test.eq('row-level security is on for voicemails', (select relrowsecurity from pg_class where oid = 'staff_voicemails'::regclass), true);

-- ================================================================ 6. a leaver who holds a bought number (5961)
select test.mk_user('se43_gone', 'va', 'sales');
select test.ok('they hold an extension', pg_temp.ext('se43_gone') is not null);
create temp table se43_gone_ext as select pg_temp.ext('se43_gone') as ext;
select public.server_staff_line_bought(jsonb_build_object('by', test.id('se43_admin'), 'user_id', test.id('se43_gone'), 'number', '+16475550143', 'sid', 'PN' || repeat('b', 32), 'monthly_cents', 115, 'currency', 'USD'));
update users set status = 'suspended' where id = test.id('se43_gone');
select test.eq('the leaver''s extension is freed at once', (select extension from staff_phone_lines where user_id = test.id('se43_gone')), null::text);
select test.eq('the number stays on their row until an Admin releases it', (select status from staff_phone_lines where user_id = test.id('se43_gone')), 'active');
select test.mk_user('se43_next', 'va', 'sales');
select test.eq('the next hire gets the leaver''s extension', pg_temp.ext('se43_next'), (select ext from se43_gone_ext));
select test.eq('Admin sees the number still paid for', (pg_temp.dr('se43_admin', 'admin_read', 'staff_voicemails') -> 'leavers' -> 0 -> 'line' ->> 'words'), 'Left: own number ending 0143 still paid for');
select test.eq('and the full number is not in the answer', (pg_temp.dr('se43_admin', 'admin_read', 'staff_voicemails')::text like '%6475550143%'), false);
-- REQ-545 (7050): no number is bought while the leaver's is free; the hire gets it
select test.throws('no number is bought while a leaver''s is free', $$select public.server_staff_line_check(test.id('se43_admin'), test.id('se43_next'))$$, '%ending 0143) is free%');
select test.throws('only an Admin gives it', $$select pg_temp.dr('se43_sales', 'admin_do', 'staff_line_reuse', jsonb_build_object('user_id', test.id('se43_next')))$$);
select test.eq('the Admin gives it to the hire', pg_temp.dr('se43_admin', 'admin_do', 'staff_line_reuse', jsonb_build_object('user_id', test.id('se43_next'))) ->> 'ok', 'true');
select test.eq('the hire holds the leaver''s extension and number', (select extension || ' ' || last4 || ' ' || status || ' ' || monthly_cents from staff_phone_lines where user_id = test.id('se43_next')),
  (select ext from se43_gone_ext) || ' 0143 active 115');
select test.eq('calls to the number find the hire', (select user_id from staff_phone_line_secrets where twilio_number = '+16475550143'), test.id('se43_next'));
select test.eq('the hire is told the line is ready', (select count(*) from app_events where payload ->> 'rule' = 'staff_line_ready' and entity_id = test.id('se43_next') and payload::text like '%phone line is ready%'), 1::bigint);
select test.throws('a second hire cannot take it again', $$select pg_temp.dr('se43_admin', 'admin_do', 'staff_line_reuse', jsonb_build_object('user_id', test.id('se43_hire')))$$, '%No number of someone who left is free%');
select test.eq('the leaver''s row is gone from the list', jsonb_array_length(pg_temp.dr('se43_admin', 'admin_read', 'staff_voicemails') -> 'leavers'), 0);
select public.server_staff_line_released(jsonb_build_object('by', test.id('se43_admin'), 'user_id', test.id('se43_next')));
select test.eq('after the release the hire''s row has no number', (select status from staff_phone_lines where user_id = test.id('se43_next')), 'released');
update users set status = 'active' where id = test.id('se43_gone');
select test.ok('a person who comes back gets an extension again', pg_temp.ext('se43_gone') is not null and pg_temp.ext('se43_gone') <> pg_temp.ext('se43_next'));

-- ================================================================ 7. Admin lists every voicemail
select test.eq('Admin lists the voicemail of an extension', (pg_temp.dr('se43_admin', 'admin_read', 'staff_voicemails') -> 'voicemails' -> 0 ->> 'extension'), pg_temp.ext('se43_sales'));
select test.eq('with its caller''s number and Play', (pg_temp.dr('se43_admin', 'admin_read', 'staff_voicemails') -> 'voicemails' -> 0 ->> 'has_audio'), 'true');
select test.throws('a staff member cannot list them', $$select pg_temp.dr('se43_sales', 'va_read', 'staff_voicemails')$$);
select test.throws('nor read the Admin list', $$select pg_temp.dr('se43_sales', 'admin_read', 'staff_voicemails')$$);

-- this file leaves no setting or browser behind
update program_settings set phone_ext_key = null where id = (app.settings()).id;
delete from voice_presence where user_id in (test.id('se43_sales'), test.id('se43_hire'), test.id('se43_gone'), test.id('se43_next'));
